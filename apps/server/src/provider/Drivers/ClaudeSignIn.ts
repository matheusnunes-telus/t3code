import type { ClaudeSettings, ProviderInstanceId } from "@t3tools/contracts";
import { ProviderDriverKind } from "@t3tools/contracts";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Path from "effect/Path";
import { ChildProcessSpawner } from "effect/process";

import { runClaudeCommand } from "../ClaudeProvider.ts";

const SIGN_IN_TIMEOUT = Duration.minutes(10);

/**
 * `claude auth login` opens the browser itself and needs no terminal. It runs in the instance's
 * scope, so reloading the window doesn't stop a login the user is finishing in the browser.
 */
export const makeClaudeSignIn = Effect.fn("makeClaudeSignIn")(function* (input: {
  readonly instanceId: ProviderInstanceId;
  readonly settings: ClaudeSettings;
  readonly environment: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly onSignedIn: Effect.Effect<void>;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const running = yield* FiberHandle.make<void, ProviderDriverError>();
  const failure = (detail: string, cause?: unknown) =>
    new ProviderDriverError({
      driver: ProviderDriverKind.make("claudeAgent"),
      instanceId: input.instanceId,
      detail,
      ...(cause === undefined ? {} : { cause }),
    });

  const login = runClaudeCommand(
    input.settings,
    ["auth", "login"],
    input.environment,
    input.cwd,
  ).pipe(
    Effect.mapError((cause) => failure("Could not start the Claude sign-in.", cause)),
    Effect.timeoutOrElse({
      duration: SIGN_IN_TIMEOUT,
      orElse: () => Effect.fail(failure("The Claude sign-in timed out.")),
    }),
    Effect.filterOrFail(
      (result) => result.code === 0,
      () => failure("The Claude sign-in did not finish."),
    ),
    Effect.andThen(input.onSignedIn),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.provideService(Path.Path, path),
  );

  return Effect.gen(function* () {
    const exit = yield* Fiber.await(yield* FiberHandle.run(running, login));
    if (Exit.isSuccess(exit)) return true;
    if (Exit.hasInterrupts(exit)) return false;
    return yield* Effect.failCause(exit.cause);
  });
});
