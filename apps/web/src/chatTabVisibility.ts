import type { ChatTab } from "./chatTabsStore";

/** How many settled chats the strip's settled list keeps, newest first. */
export const MAX_SETTLED_TABS = 25;

export interface ChatTabState {
  readonly settledAt: string | null;
  readonly snoozed: boolean;
  /** The agent is running and needs nothing from you. */
  readonly working: boolean;
}

export interface ChatTabVisibility {
  readonly shownTabs: ChatTab[];
  /** Settled chats kept out of the strip, newest first. */
  readonly settledKeys: string[];
  /** Hidden settled tabs past the list's limit. */
  readonly overflowKeys: string[];
}

/**
 * Which chats the tab strip shows. The open chat always has a tab. A settled chat you open
 * without a tab of its own gets one only while it is open.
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
    if (hideSettledTabs && state.settledAt !== null) return false;
    return !(hideSnoozedTabs && state.snoozed);
  });
  if (!hideSettledTabs) return { shownTabs, settledKeys: [], overflowKeys: [] };

  if (
    activeThreadKey !== null &&
    settledAtOf(activeThreadKey) !== null &&
    !shownTabs.some((tab) => tab.threadKey === activeThreadKey)
  ) {
    shownTabs.push({ threadKey: activeThreadKey, preview: false });
  }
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
