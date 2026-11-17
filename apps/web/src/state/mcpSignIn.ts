import { createMcpSignInEnvironmentAtoms } from "@t3tools/client-runtime/state/mcp-sign-in";

import { connectionAtomRuntime } from "../connection/runtime";

export const mcpSignInEnvironment = createMcpSignInEnvironmentAtoms(connectionAtomRuntime);
