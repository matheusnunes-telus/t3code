import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useChatTabsStore } from "./chatTabsStore";

beforeEach(() => {
  useChatTabsStore.setState({ tabs: [], closedThreadKeys: [] });
});

const keys = () => useChatTabsStore.getState().tabs.map((tab) => `${tab.threadKey}:${tab.preview}`);

describe("chatTabsStore", () => {
  it("reuses the preview tab in place and keeps permanent tabs", () => {
    const store = useChatTabsStore.getState();
    store.openTab("a", { permanent: true });
    store.openTab("b");
    store.openTab("c");
    expect(keys()).toEqual(["a:false", "c:true"]);
    store.makePermanent("c");
    store.openTab("d");
    expect(keys()).toEqual(["a:false", "c:false", "d:true"]);
  });

  it("closes to the neighbor and reopens closed tabs newest first", () => {
    const store = useChatTabsStore.getState();
    store.openTab("a", { permanent: true });
    store.openTab("b", { permanent: true });
    store.openTab("c", { permanent: true });
    expect(store.closeTab("b")).toBe("c");
    expect(store.closeTab("c")).toBe("a");
    expect(store.popClosedTab()).toBe("c");
    expect(store.popClosedTab()).toBe("b");
    expect(store.popClosedTab()).toBeNull();
    expect(keys()).toEqual(["a:false", "c:false", "b:false"]);
  });

  it("removes an archived thread's tab without offering it to reopen", () => {
    const store = useChatTabsStore.getState();
    store.openTab("a", { permanent: true });
    store.openTab("b", { permanent: true });
    expect(store.removeTab("b")).toBe("a");
    expect(store.removeTab("missing")).toBeNull();
    expect(keys()).toEqual(["a:false"]);
    expect(store.popClosedTab()).toBeNull();
  });

  it("hides a tab closed while working, and shows it again when it returns or is reopened", () => {
    const store = useChatTabsStore.getState();
    const hidden = () =>
      useChatTabsStore
        .getState()
        .tabs.filter((tab) => tab.returnWhenDone)
        .map((tab) => tab.threadKey);
    store.openTab("a", { permanent: true });
    store.openTab("b", { permanent: true });
    store.closeTabUntilDone("a");
    expect(keys()).toEqual(["a:false", "b:false"]);
    expect(hidden()).toEqual(["a"]);
    store.returnTabs(new Set(["a"]));
    expect(hidden()).toEqual([]);
    store.closeTabUntilDone("a");
    expect(store.popClosedTab()).toBe("a");
    expect(hidden()).toEqual([]);
    store.closeTabUntilDone("a");
    store.openTab("a");
    expect(hidden()).toEqual([]);
  });

  it("forgets a tab and the memory of closing it", () => {
    const store = useChatTabsStore.getState();
    store.openTab("a", { permanent: true });
    store.openTab("b", { permanent: true });
    store.closeTab("a");
    store.forgetTab("a");
    store.forgetTab("b");
    expect(keys()).toEqual([]);
    expect(store.popClosedTab()).toBeNull();
  });
});
