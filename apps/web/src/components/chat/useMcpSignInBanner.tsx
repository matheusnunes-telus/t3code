import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { ExternalLinkIcon, KeyRoundIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { readLocalApi } from "../../localApi";
import type { SessionPhase } from "../../types";
import { mcpSignInEnvironment } from "../../state/mcpSignIn";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

const WAIT_POLL_MS = 3_000;
const WAIT_LIMIT_MS = 5 * 60_000;

/** Plugin servers are named `plugin:<plugin>:<server>`; the last part is the readable one. */
function mcpServerDisplayName(name: string): string {
  return name.split(":").at(-1) || name;
}

/** One composer notice per MCP server of this thread's live session that waits for a sign-in. */
export function useMcpSignInBanner(input: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly phase: SessionPhase;
}): ReadonlyArray<ComposerBannerStackItem> {
  const { environmentId, threadId, phase } = input;
  const enabled = useClientSettings((settings) => settings.mcpSignInPromptEnabled);
  const status = useEnvironmentQuery(
    enabled && environmentId !== null && threadId !== null
      ? mcpSignInEnvironment.status({ environmentId, input: { threadId } })
      : null,
  );
  const start = useAtomCommand(mcpSignInEnvironment.start, { reportFailure: false });
  const [waiting, setWaiting] = useState<{
    readonly key: string;
    readonly authUrl: string;
  } | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const servers = status.data?.servers ?? [];
  const keyFor = (server: string) => `${threadId}:${server}`;
  const waitingKey =
    waiting !== null && servers.some((s) => keyFor(s) === waiting.key) ? waiting.key : null;
  const { refresh } = status;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Claude reports its MCP servers once a turn starts, so re-read the live session when the phase changes
  useEffect(() => {
    if (phase !== "disconnected") refresh();
  }, [phase, refresh]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the live session while the user finishes the OAuth page in another app
  useEffect(() => {
    if (waitingKey === null) return;
    const poll = setInterval(refresh, WAIT_POLL_MS);
    const giveUp = setTimeout(() => setWaiting(null), WAIT_LIMIT_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [waitingKey, refresh]);

  if (environmentId === null || threadId === null) return [];

  const openPage = (authUrl: string) => {
    void readLocalApi()?.shell.openExternal(authUrl);
  };

  const signIn = async (server: string) => {
    const result = await start({ environmentId, input: { threadId, server } });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: `Could not sign in to ${mcpServerDisplayName(server)}`,
          description: error instanceof Error ? error.message : "An error occurred.",
        }),
      );
      return;
    }
    const { authUrl } = result.value;
    if (authUrl === null) {
      refresh();
      return;
    }
    setWaiting({ key: keyFor(server), authUrl });
    openPage(authUrl);
  };

  return servers
    .filter((server) => !dismissed.has(keyFor(server)))
    .map((server): ComposerBannerStackItem => {
      const key = keyFor(server);
      const name = mcpServerDisplayName(server);
      const onDismiss = () => setDismissed((previous) => new Set(previous).add(key));
      if (waiting !== null && waitingKey === key) {
        const { authUrl } = waiting;
        return {
          id: `mcp-sign-in:${key}`,
          variant: "info",
          icon: <Spinner />,
          title: `Finish signing in to ${name} in your browser`,
          actions: (
            <Button size="xs" variant="ghost" onClick={() => openPage(authUrl)}>
              Open page again
            </Button>
          ),
          dismissLabel: `Hide the ${name} sign-in`,
          onDismiss,
        };
      }
      return {
        id: `mcp-sign-in:${key}`,
        variant: "warning",
        icon: <KeyRoundIcon />,
        title: `${name} needs sign-in`,
        description: "Its tools work in this chat right after, no restart.",
        actions: (
          <Button size="xs" onClick={() => void signIn(server)}>
            <ExternalLinkIcon />
            Sign in
          </Button>
        ),
        dismissLabel: `Hide the ${name} sign-in`,
        onDismiss,
      };
    });
}
