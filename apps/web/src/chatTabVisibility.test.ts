import { describe, expect, it } from "vite-plus/test";

import {
  type ChatTabState,
  MAX_SETTLED_TABS,
  resolveChatTabVisibility,
  sidebarTabChanges,
  type SidebarTabThread,
} from "./chatTabVisibility";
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

describe("unlisted chats in the strip", () => {
  const unlisted: ChatTabState = { ...idle, listed: false };

  it("shows a subagent or workflow step only while it is open", () => {
    expect(resolve({ step: unlisted }, { activeThreadKey: "step" }).shown).toEqual(["step"]);
    expect(
      resolve({ step: unlisted, open: idle }, { tabs: [tab("step"), tab("open")] }).shown,
    ).toEqual(["open"]);
  });

  it("shows the open unlisted chat with settled tabs left in the strip", () => {
    expect(
      resolve({ step: unlisted }, { activeThreadKey: "step", hideSettledTabs: false }).shown,
    ).toEqual(["step"]);
  });
});

describe("sidebarTabChanges", () => {
  const thread = (threadKey: string, extra?: Partial<SidebarTabThread>): SidebarTabThread => ({
    threadKey,
    listed: true,
    settled: false,
    archived: false,
    ...extra,
  });
  const changes = (
    threads: SidebarTabThread[],
    input?: Partial<Parameters<typeof sidebarTabChanges>[0]>,
  ) =>
    sidebarTabChanges({
      tabs: [],
      threads,
      activeThreadKey: null,
      settlingKeys: new Set(),
      ...input,
    });

  it("adds a tab for an active chat an agent or workflow started", () => {
    expect(changes([thread("spawned"), thread("mine")], { tabs: [tab("mine")] }).add).toEqual([
      "spawned",
    ]);
  });

  it("leaves settled, archived and unlisted chats without a tab", () => {
    const result = changes([
      thread("settled", { settled: true }),
      thread("archived", { archived: true }),
      thread("subagent", { listed: false }),
    ]);
    expect(result.add).toEqual([]);
  });

  it("waits while a closed tab's chat is settling", () => {
    expect(changes([thread("closing")], { settlingKeys: new Set(["closing"]) }).add).toEqual([]);
  });

  it("drops stored tabs of unlisted chats unless open", () => {
    const threads = [thread("step", { listed: false }), thread("subagent", { listed: false })];
    const tabs = [tab("step"), tab("subagent"), tab("unloaded")];
    expect(changes(threads, { tabs, activeThreadKey: "subagent" }).remove).toEqual(["step"]);
  });
});
