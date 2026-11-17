import {
  McpSignInError,
  type McpSignInStartInput,
  type McpSignInStartResult,
  type McpSignInStatus,
  type McpSignInStatusInput,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

/** Reads and signs in MCP servers of a thread's live session without starting one. */
export class McpSignInRequests extends Context.Service<
  McpSignInRequests,
  {
    readonly status: (input: McpSignInStatusInput) => Effect.Effect<McpSignInStatus>;
    readonly start: (
      input: McpSignInStartInput,
    ) => Effect.Effect<McpSignInStartResult, McpSignInError>;
  }
>()("t3/mcpSignIn/McpSignInRequests") {}

const make = Effect.gen(function* () {
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const providerSessions = yield* ProviderSessionManager.ProviderSessionManagerV2;

  const fail = (threadId: ThreadId, reason: McpSignInError["reason"], cause?: unknown) =>
    new McpSignInError({ threadId, reason, ...(cause === undefined ? {} : { cause }) });

  /** The newest provider thread whose session is running and can sign in MCP servers. */
  const resolve = Effect.fn("McpSignInRequests.resolve")(function* (threadId: ThreadId) {
    const projection = yield* threadManagement
      .getThreadRecords(threadId, ["providerThreads"])
      .pipe(Effect.mapError((cause) => fail(threadId, "request-failed", cause)));
    for (const providerThread of projection.providerThreads.toReversed()) {
      if (providerThread.providerSessionId == null) continue;
      const runtime = Option.getOrUndefined(
        yield* providerSessions
          .get(providerThread.providerSessionId)
          .pipe(Effect.mapError((cause) => fail(threadId, "request-failed", cause))),
      );
      if (runtime?.mcpSignIn !== undefined) {
        return { providerThread, mcpSignIn: runtime.mcpSignIn };
      }
    }
    return yield* fail(threadId, "session-stopped");
  });

  const status = Effect.fn("McpSignInRequests.status")(
    function* (input: McpSignInStatusInput) {
      const { providerThread, mcpSignIn } = yield* resolve(input.threadId);
      return { servers: yield* mcpSignIn.serversNeedingSignIn({ providerThread }) };
    },
    Effect.orElseSucceed((): McpSignInStatus => ({ servers: [] })),
  );

  const start = Effect.fn("McpSignInRequests.start")(function* (input: McpSignInStartInput) {
    const { providerThread, mcpSignIn } = yield* resolve(input.threadId);
    return yield* mcpSignIn
      .startSignIn({ providerThread, server: input.server })
      .pipe(
        Effect.mapError((cause) =>
          fail(
            input.threadId,
            cause._tag === "ProviderAdapterSessionStoppedError"
              ? "session-stopped"
              : "request-failed",
            cause,
          ),
        ),
      );
  });

  return McpSignInRequests.of({ status, start });
});

export const layer = Layer.effect(McpSignInRequests, make);
