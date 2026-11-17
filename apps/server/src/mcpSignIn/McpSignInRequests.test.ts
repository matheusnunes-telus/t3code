import {
  ProviderSessionId,
  ProviderThreadId,
  ThreadId,
  type OrchestrationV2ProviderThread,
} from "@t3tools/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as McpSignInRequests from "./McpSignInRequests.ts";

const threadId = ThreadId.make("thread-sign-in");
const stoppedThread = {
  id: ProviderThreadId.make("provider-thread-old"),
  providerSessionId: null,
} as OrchestrationV2ProviderThread;
const liveThread = {
  id: ProviderThreadId.make("provider-thread-live"),
  providerSessionId: ProviderSessionId.make("provider-session-live"),
} as OrchestrationV2ProviderThread;

function makeLayer(input: {
  readonly mcpSignIn?: ProviderAdapter.ProviderAdapterV2McpSignIn;
  readonly live: boolean;
}) {
  return McpSignInRequests.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(ThreadManagementService.ThreadManagementService)({
          getThreadRecords: () =>
            Effect.succeed({ providerThreads: [liveThread, stoppedThread] } as never),
        }),
        Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
          get: () =>
            Effect.succeed(
              input.live
                ? Option.some({
                    mcpSignIn: input.mcpSignIn,
                  } as ProviderAdapter.ProviderAdapterV2SessionRuntime)
                : Option.none(),
            ),
        }),
      ),
    ),
  );
}

describe("McpSignInRequests", () => {
  const started: Array<{ providerThread: string; server: string }> = [];
  const mcpSignIn: ProviderAdapter.ProviderAdapterV2McpSignIn = {
    serversNeedingSignIn: () => Effect.succeed(["translations"]),
    startSignIn: (input) =>
      Effect.sync(() => {
        started.push({ providerThread: input.providerThread.id, server: input.server });
        return { authUrl: "https://auth.example.com/authorize" };
      }),
  };

  it.effect("signs in through the thread's live session", () =>
    Effect.gen(function* () {
      const requests = yield* McpSignInRequests.McpSignInRequests;
      assert.deepEqual(yield* requests.status({ threadId }), { servers: ["translations"] });
      assert.deepEqual(yield* requests.start({ threadId, server: "translations" }), {
        authUrl: "https://auth.example.com/authorize",
      });
      assert.deepEqual(started, [{ providerThread: liveThread.id, server: "translations" }]);
    }).pipe(Effect.provide(makeLayer({ mcpSignIn, live: true }))),
  );

  it.effect("reports nothing to sign in, and refuses to start, without a live session", () =>
    Effect.gen(function* () {
      const requests = yield* McpSignInRequests.McpSignInRequests;
      assert.deepEqual(yield* requests.status({ threadId }), { servers: [] });
      const error = yield* Effect.flip(requests.start({ threadId, server: "translations" }));
      assert.equal(error.reason, "session-stopped");
    }).pipe(Effect.provide(makeLayer({ live: false }))),
  );
});
