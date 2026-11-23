import { describe, expect, it } from "vite-plus/test";

import { type ChatTabState, MAX_SETTLED_TABS, resolveChatTabVisibility } from "./chatTabVisibility";
import type { ChatTab } from "./chatTabsStore";

const idle: ChatTabState = { settledAt: null, snoozed: false, working: false };
const settled = (settledAt: string): ChatTabState => ({ ...idle, settledAt });
const tab = (threadKey: string, extra?: Partial<ChatTab>): ChatTab => ({
  threadKey,
  preview: false,
  ...extra,
});

const resolve = (
  states: Record<string, ChatTabState>,
  input: Partial<Parameters<typeof resolveChatTabVisibility>[0]>,
) => {
  const result = resolveChatTabVisibility({
    tabs: [],
    closedThreadKeys: [],
    activeThreadKey: null,
    hideSettledTabs: true,
    hideSnoozedTabs: true,
    stateOf: (key) => states[key],
    ...input,
  });
  return { ...result, shown: result.shownTabs.map((shown) => shown.threadKey) };
};

describe("resolveChatTabVisibility", () => {
  const states = {
    open: idle,
    old: settled("2026-01-01T00:00:00.000Z"),
    recent: settled("2026-01-02T00:00:00.000Z"),
  };

  it("lists settled tabs and settled closed chats newest first, out of the strip", () => {
    const result = resolve(states, {
      tabs: [tab("old"), tab("open")],
      closedThreadKeys: ["recent", "open"],
      activeThreadKey: "open",
    });
    expect(result.shown).toEqual(["open"]);
    expect(result.settledKeys).toEqual(["recent", "old"]);
  });

  it("shows a settled chat while it is open, whether or not it has a tab", () => {
    const withTab = resolve(states, { tabs: [tab("old"), tab("open")], activeThreadKey: "old" });
    expect(withTab.shown).toEqual(["old", "open"]);
    const withoutTab = resolve(states, {
      tabs: [tab("open")],
      closedThreadKeys: ["recent"],
      activeThreadKey: "recent",
    });
    expect(withoutTab.shown).toEqual(["open", "recent"]);
    expect(withoutTab.settledKeys).toEqual([]);
  });

  it("leaves settled tabs in the strip when the setting is off", () => {
    const result = resolve(states, {
      tabs: [tab("old"), tab("open")],
      closedThreadKeys: ["recent"],
      hideSettledTabs: false,
    });
    expect(result.shown).toEqual(["old", "open"]);
    expect(result.settledKeys).toEqual([]);
  });

  it("brings a tab closed while working back once its chat is loaded and done", () => {
    const tabs = [tab("chat", { returnWhenDone: true })];
    expect(resolve({ chat: { ...idle, working: true } }, { tabs }).shown).toEqual([]);
    expect(resolve({}, { tabs }).shown).toEqual([]);
    expect(resolve({ chat: idle }, { tabs }).shown).toEqual(["chat"]);
  });

  it("hides snoozed tabs only when asked to", () => {
    const snoozed = { chat: { ...idle, snoozed: true } };
    expect(resolve(snoozed, { tabs: [tab("chat")] }).shown).toEqual([]);
    expect(resolve(snoozed, { tabs: [tab("chat")], hideSnoozedTabs: false }).shown).toEqual([
      "chat",
    ]);
  });

  it("caps the settled list", () => {
    const keys = Array.from({ length: MAX_SETTLED_TABS + 1 }, (_, index) => `chat-${index}`);
    const many = Object.fromEntries(
      keys.map((key, index) => [key, settled(new Date(index * 1000).toISOString())]),
    );
    const result = resolve(many, { tabs: keys.map((key) => tab(key)) });
    expect(result.settledKeys).toHaveLength(MAX_SETTLED_TABS);
    expect(result.overflowKeys).toEqual(["chat-0"]);
  });
});
