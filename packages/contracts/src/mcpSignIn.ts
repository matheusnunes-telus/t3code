import * as Schema from "effect/Schema";

import { ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const McpSignInStatusInput = Schema.Struct({ threadId: ThreadId });
export type McpSignInStatusInput = typeof McpSignInStatusInput.Type;

/** MCP servers in the thread's live provider session that wait for an OAuth sign-in. */
export const McpSignInStatus = Schema.Struct({ servers: Schema.Array(Schema.String) });
export type McpSignInStatus = typeof McpSignInStatus.Type;

export const McpSignInStartInput = Schema.Struct({
  threadId: ThreadId,
  server: TrimmedNonEmptyString,
});
export type McpSignInStartInput = typeof McpSignInStartInput.Type;

/** Null when the server signed in without a browser step. */
export const McpSignInStartResult = Schema.Struct({ authUrl: Schema.NullOr(Schema.String) });
export type McpSignInStartResult = typeof McpSignInStartResult.Type;

export const McpSignInErrorReason = Schema.Literals(["session-stopped", "request-failed"]);
export type McpSignInErrorReason = typeof McpSignInErrorReason.Type;

export class McpSignInError extends Schema.TaggedError<McpSignInError>()("McpSignInError", {
  threadId: ThreadId,
  reason: McpSignInErrorReason,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason === "session-stopped"
      ? "This chat's agent session has stopped. Send a message, then try signing in again."
      : "Could not start the sign-in.";
  }
}
