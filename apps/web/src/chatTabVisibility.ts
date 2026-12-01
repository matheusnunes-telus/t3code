import type { ChatTab } from "./chatTabsStore";

/** How many settled chats the strip's settled list keeps, newest first. */
export const MAX_SETTLED_TABS = 25;

export interface ChatTabState {
  readonly settledAt: string | null;
  readonly snoozed: boolean;
  /** The agent is running and needs nothing from you. */
  readonly working: boolean;
  /**
   * False for a chat the sidebar doesn't list as its own row (a subagent, side chat or workflow
   * step), which gets a tab only while it is open.
   */
  readonly listed?: boolean;
}

export interface ChatTabVisibility {
  readonly shownTabs: ChatTab[];
  /** Settled chats kept out of the strip, newest first. */
  readonly settledKeys: string[];
  /** Hidden settled tabs past the list's limit. */
  readonly overflowKeys: string[];
}

/**
 * Which chats the tab strip shows. The open chat always has a tab. A settled or unlisted chat
 * you open without a tab of its own gets one only while it is open.
 */
export function resolveChatTabVisibility(input: {
  tabs: ReadonlyArray<ChatTab>;
  closedThreadKeys: ReadonlyArray<string>;
  activeThreadKey: string | null;
  hideSettledTabs: boolean;
  hideSnoozedTabs: boolean;
  /** Undefined while the chat isn't loaded, and for files tabs. */
  stateOf: (threadKey: string) => ChatTabState | undefined;
}): ChatTabVisibility {
  const { activeThreadKey, hideSettledTabs, hideSnoozedTabs, stateOf } = input;
  const settledAtOf = (threadKey: string) => stateOf(threadKey)?.settledAt ?? null;
  const shownTabs = input.tabs.filter((tab) => {
    if (tab.threadKey === activeThreadKey) return true;
    const state = stateOf(tab.threadKey);
    if (tab.returnWhenDone && state?.working !== false) return false;
    if (!state) return true;
    if (state.listed === false) return false;
    if (hideSettledTabs && state.settledAt !== null) return false;
    return !(hideSnoozedTabs && state.snoozed);
  });
  const activeState = activeThreadKey === null ? undefined : stateOf(activeThreadKey);
  if (
    activeThreadKey !== null &&
    activeState !== undefined &&
    (activeState.listed === false || (hideSettledTabs && activeState.settledAt !== null)) &&
    !shownTabs.some((tab) => tab.threadKey === activeThreadKey)
  ) {
    shownTabs.push({ threadKey: activeThreadKey, preview: false });
  }
  if (!hideSettledTabs) return { shownTabs, settledKeys: [], overflowKeys: [] };

  const settledKeys = [
    ...new Set([...input.tabs.map((tab) => tab.threadKey), ...input.closedThreadKeys]),
  ]
    .filter((threadKey) => threadKey !== activeThreadKey && settledAtOf(threadKey) !== null)
    .toSorted((a, b) => settledAtOf(b)!.localeCompare(settledAtOf(a)!));
  return {
    shownTabs,
    settledKeys: settledKeys.slice(0, MAX_SETTLED_TABS),
    overflowKeys: settledKeys.slice(MAX_SETTLED_TABS),
  };
}

export interface SidebarTabThread {
  readonly threadKey: string;
  /** The sidebar lists it as its own row: not a subagent, side chat or workflow step. */
  readonly listed: boolean;
  readonly settled: boolean;
  readonly archived: boolean;
}

/**
 * Keeps the stored tabs in step with the sidebar, whoever started or settled the chat (you, an
 * agent, a workflow, another device): every unsettled chat the sidebar lists as its own row gets
 * a tab, and a chat it doesn't list keeps no stored tab.
 */
export function sidebarTabChanges(input: {
  tabs: ReadonlyArray<ChatTab>;
  threads: ReadonlyArray<SidebarTabThread>;
  activeThreadKey: string | null;
  /** Tabs you just closed whose chat is still settling on the server. */
  settlingKeys: ReadonlySet<string>;
}): { add: string[]; remove: string[] } {
  const tabKeys = new Set(input.tabs.map((tab) => tab.threadKey));
  const threadByKey = new Map(input.threads.map((thread) => [thread.threadKey, thread]));
  const add = input.threads
    .filter(
      (thread) =>
        thread.listed &&
        !thread.settled &&
        !thread.archived &&
        !tabKeys.has(thread.threadKey) &&
        !input.settlingKeys.has(thread.threadKey),
    )
    .map((thread) => thread.threadKey);
  const remove = input.tabs
    .filter(
      (tab) =>
        tab.threadKey !== input.activeThreadKey && threadByKey.get(tab.threadKey)?.listed === false,
    )
    .map((tab) => tab.threadKey);
  return { add, remove };
}
