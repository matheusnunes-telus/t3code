import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createMcpSignInEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    status: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:mcp-sign-in:status",
      tag: WS_METHODS.mcpSignInStatus,
    }),
    start: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mcp-sign-in:start",
      tag: WS_METHODS.mcpSignInStart,
    }),
  };
}
