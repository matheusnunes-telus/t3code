import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ClaudeSettings, ProviderInstanceId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { makeClaudeSignIn } from "./ClaudeSignIn.ts";

const settings = Schema.decodeSync(ClaudeSettings)({ homePath: "/srv/claude-work" });

const handle = (exitCode: Effect.Effect<number>) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: exitCode.pipe(Effect.map(ChildProcessSpawner.ExitCode)),
    exitStatus: exitCode.pipe(
      Effect.map((code) => ({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(code) }) as const),
    ),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: Stream.empty,
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });

const setup = Effect.fnUntraced(function* (
  exitCodes: ReadonlyArray<Effect.Effect<number>>,
  started?: Deferred.Deferred<void>,
) {
  const commands: Array<ChildProcess.StandardCommand> = [];
  let refreshes = 0;
  const signIn = yield* makeClaudeSignIn({
    instanceId: ProviderInstanceId.make("claudeWork"),
    settings,
    environment: {},
    cwd: "/tmp",
    onSignedIn: Effect.sync(() => {
      refreshes += 1;
    }),
  }).pipe(
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make((command) =>
        Effect.gen(function* () {
          if (!ChildProcess.isStandardCommand(command)) return yield* Effect.die("not standard");
          const exitCode = exitCodes[commands.length] ?? Effect.succeed(1);
          commands.push(command);
          // Spawning a real process is never synchronous.
          yield* Effect.yieldNow;
          if (started) yield* Deferred.succeed(started, undefined);
          return handle(exitCode);
        }),
      ),
    ),
  );
  return { signIn, commands, refreshes: () => refreshes };
});

it.layer(NodeServices.layer)("makeClaudeSignIn", (it) => {
  it.effect("logs in with the instance's config directory, then checks the provider again", () =>
    Effect.gen(function* () {
      const { signIn, commands, refreshes } = yield* setup([Effect.succeed(0)]);
      expect(yield* signIn).toBe(true);
      expect(commands[0]?.args.slice(-2)).toEqual(["auth", "login"]);
      expect(commands[0]?.options.env?.CLAUDE_CONFIG_DIR).toBe("/srv/claude-work");
      expect(refreshes()).toBe(1);
    }),
  );

  it.effect("reports a login that ended without signing in", () =>
    Effect.gen(function* () {
      const { signIn, refreshes } = yield* setup([Effect.succeed(1)]);
      const error = yield* Effect.flip(signIn);
      expect(error.detail).toBe("The Claude sign-in did not finish.");
      expect(refreshes()).toBe(0);
    }),
  );

  it.effect("replaces a login still waiting for the browser", () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const { signIn, refreshes } = yield* setup([Effect.never, Effect.succeed(0)], started);
      const first = yield* Effect.forkChild(signIn);
      yield* Deferred.await(started);
      expect(yield* signIn).toBe(true);
      expect(yield* Fiber.join(first)).toBe(false);
      expect(refreshes()).toBe(1);
    }),
  );
});
