import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isListedThreadLineage, type ScopedThreadRef } from "@t3tools/contracts";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragStartEvent,
  type Modifier,
  PointerSensor,
  type SensorDescriptor,
  type SensorOptions,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import { useMessages } from "gt-react";
import { ClockIcon, FolderIcon, MessageSquareIcon, PlusIcon, XIcon } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  moveToFront,
  type RecentTabCycle,
  startRecentTabCycle,
  stepRecentTabCycle,
} from "../chatTabCycle";
import { moveGroupId } from "../chatTabGroups";
import { sidebarTabChanges } from "../chatTabVisibility";
import { useChatTabsStore } from "../chatTabsStore";
import { deriveProjectIdentity } from "../projectIdentity";
import { projectIconColorClassName } from "../projectIconColors";
import { useClientSettings } from "../hooks/useSettings";
import { useThreadActions } from "../hooks/useThreadActions";
import type { DraftId } from "../composerDraftStore";
import { useFileAutoSaveStore } from "../fileAutoSaveStore";
import { closeFileInFilesTab, closeFilesTab, filesDraftIdForThreadKey } from "../filesTabs";
import { isScratchPath, useFilesTabsStore } from "../filesTabsStore";
import { useTheme } from "../hooks/useTheme";
import { PierreEntryIcon } from "./chat/PierreEntryIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isElectron } from "../env";
import { resolveShortcutCommand } from "../keybindings";
import { isEditableFocused } from "../lib/editableFocus";
import { isPreviewFocused } from "../lib/previewFocus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { cn } from "../lib/utils";
import { useStableCallback } from "../hooks/useStableCallback";
import { serverEnvironment } from "../state/server";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useJiraSnapshot } from "../state/jira";
import { cardsResolved } from "./gcp/gcpDelivery.logic";
import { useGcpFinishingStore } from "./gcp/gcpFinishingStore";
import { useNowMinute } from "../hooks/useNowMinute";
import {
  formatPromptCacheRemaining,
  PROMPT_CACHE_WARNING_MS,
  resolvePromptCacheRemainingMs,
} from "./chat/promptCache";
import type { ThreadShell } from "../types";
import { useUiStateStore } from "../uiStateStore";
import { ChatTabsSettledList } from "./ChatTabsSettledList";
import { isThreadSettled } from "./LegacySidebar.custom";
import {
  isThreadWorking,
  resolveThreadLastVisitedAt,
  resolveThreadStatusPill,
  threadStatusNeedsYou,
} from "./Sidebar.logic";
import { ProjectFavicon } from "./ProjectFavicon";
import { SettledTabIcon } from "./SettledTabIcon";
import { primaryServerKeybindingsAtom } from "../state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { useDraftTabsStore } from "../draftTabsStore";
import { useChatTabStrip } from "./useChatTabStrip";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";

/**
 * Keeps a dragged group on the x axis and inside the tab strip. Unlike dnd-kit's
 * restrictToFirstScrollableAncestor, a group that is partly scrolled out doesn't jump to the edge.
 */
const restrictTabGroupToStrip: Modifier = ({
  transform,
  draggingNodeRect,
  scrollableAncestorRects,
}) => {
  const strip = scrollableAncestorRects[0];
  if (!draggingNodeRect || !strip) return { ...transform, y: 0 };
  const minX = Math.min(0, strip.left - draggingNodeRect.left);
  const maxX = Math.max(0, strip.right - draggingNodeRect.right);
  return { ...transform, x: Math.min(Math.max(transform.x, minX), maxX), y: 0 };
};
const TAB_GROUP_DRAG_MODIFIERS = [restrictTabGroupToStrip];

/** Keeps a dragged tab on the x axis and inside its own group. */
const restrictTabToGroup: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return { ...transform, y: 0 };
  const minX = Math.min(0, containerNodeRect.left - draggingNodeRect.left);
  const maxX = Math.max(0, containerNodeRect.right - draggingNodeRect.right);
  return { ...transform, x: Math.min(Math.max(transform.x, minX), maxX), y: 0 };
};
const TAB_DRAG_MODIFIERS = [restrictTabToGroup];

/**
 * Lets a plain (vertical) wheel or trackpad swipe scroll overflowing tabs sideways,
 * without holding Shift. Used as a ref callback; React 19 runs the returned cleanup.
 */
function scrollTabsWithWheel(element: HTMLDivElement | null) {
  if (!element) return;
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (element.scrollWidth <= element.clientWidth) return;
    event.preventDefault();
    element.scrollLeft += event.deltaY;
  };
  // Not passive, so the wheel doesn't also scroll anything behind the strip.
  element.addEventListener("wheel", onWheel, { passive: false });
  return () => element.removeEventListener("wheel", onWheel);
}

export function useNavigateToThreadKey() {
  const router = useRouter();
  return (threadKey: string | null) => {
    const ref = threadKey ? parseScopedThreadKey(threadKey) : null;
    if (!ref) return router.navigate({ to: "/" });
    // A files tab lives on its draft's route.
    const filesDraftId = filesDraftIdForThreadKey(threadKey!);
    if (filesDraftId)
      return router.navigate({ to: "/draft/$draftId", params: { draftId: filesDraftId } });
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
    });
  };
}

/** Opens a sidebar thread as a permanent tab (double-click in the sidebar). */
export function openThreadInPermanentTab(threadRef: ScopedThreadRef) {
  useChatTabsStore.getState().openTab(scopedThreadKey(threadRef), { permanent: true });
}

/**
 * dnd-kit drops an item into its slot at once, so this slides it there from where it was let go.
 * Returns true until the slide ends.
 */
function useSlideIntoSlot(node: RefObject<HTMLElement | null>, isDragging: boolean) {
  const [isSettling, setIsSettling] = useState(false);
  const lastDragLeft = useRef<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the DOM node in step with the drag; it must measure before the drop paints
  useLayoutEffect(() => {
    const element = node.current;
    if (!element || (!isDragging && lastDragLeft.current === null)) return;
    const left = element.getBoundingClientRect().left;
    if (isDragging) {
      lastDragLeft.current = left;
      return;
    }
    const distance = (lastDragLeft.current ?? left) - left;
    lastDragLeft.current = null;
    if (distance === 0) return;
    setIsSettling(true);
    const slide = element.animate(
      [{ transform: `translateX(${distance}px)` }, { transform: "translateX(0)" }],
      { duration: 200, easing: "ease" },
    );
    const settle = () => setIsSettling(false);
    slide.onfinish = settle;
    slide.oncancel = settle;
  });
  return isSettling;
}

/** One tab in a group. Dragging it slides it along the group while its neighbours make room. */
function SortableChatTab(props: { threadKey: string; children: ReactNode }) {
  const { listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.threadKey,
  });
  const isSettling = useSlideIntoSlot(node, isDragging);
  return (
    <div
      ref={setNodeRef}
      role="presentation"
      className={cn(
        "relative shrink-0 rounded-t-md",
        // Tabs are see-through, so the moving tab needs a solid back to pass over the others.
        (isDragging || isSettling) && "z-10 bg-sidebar",
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
    >
      {props.children}
    </div>
  );
}

/**
 * A project's tabs, and the colored line under them that slides the whole group sideways.
 * Each group has its own drag context, so a tab can only land among its own group's tabs.
 */
function SortableTabGroup(props: {
  groupId: string;
  title: string;
  lineColor: string;
  tabKeys: string[];
  sensors: SensorDescriptor<SensorOptions>[];
  onTabDragStart: (event: DragStartEvent) => void;
  onTabDragEnd: (event: DragEndEvent) => void;
  onTabDragCancel: () => void;
  children: ReactNode;
}) {
  const { listeners, node, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.groupId });
  const isSettling = useSlideIntoSlot(node, isDragging);
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "relative flex shrink-0 flex-col rounded-t-md",
        // Tabs are see-through, so the moving group needs a solid back to pass over the others.
        (isDragging || isSettling) && "z-10 bg-sidebar",
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <DndContext
        sensors={props.sensors}
        collisionDetection={closestCenter}
        modifiers={TAB_DRAG_MODIFIERS}
        onDragStart={props.onTabDragStart}
        onDragEnd={props.onTabDragEnd}
        onDragCancel={props.onTabDragCancel}
      >
        <SortableContext items={props.tabKeys} strategy={horizontalListSortingStrategy}>
          <div className="flex items-end gap-0.5">{props.children}</div>
        </SortableContext>
      </DndContext>
      <div
        ref={setActivatorNodeRef}
        role="presentation"
        aria-label={`Move the ${props.title} tabs`}
        className="group/tab-group-line flex h-1.5 cursor-grab items-center active:cursor-grabbing [-webkit-app-region:no-drag]"
        {...listeners}
      >
        <span
          aria-hidden
          className={cn(
            "h-0.5 w-full rounded-full bg-current transition-[height] duration-150 group-hover/tab-group-line:h-1",
            props.lineColor,
            isDragging && "h-1",
          )}
        />
      </div>
    </div>
  );
}

export function ChatTabsBar() {
  const tabs = useChatTabsStore((state) => state.tabs);
  const openTab = useChatTabsStore((state) => state.openTab);
  const makePermanent = useChatTabsStore((state) => state.makePermanent);
  const closeTab = useChatTabsStore((state) => state.closeTab);
  const closeTabUntilDone = useChatTabsStore((state) => state.closeTabUntilDone);
  const returnTabs = useChatTabsStore((state) => state.returnTabs);
  const forgetTab = useChatTabsStore((state) => state.forgetTab);
  const temporaryTabs = useClientSettings((settings) => settings.temporaryTabs);
  const returnFinishedTabs = useClientSettings((settings) => settings.returnFinishedTabs);
  const hideSettledTabs = useClientSettings((settings) => settings.hideSettledTabs);
  const syncTabsWithSidebar = useClientSettings((settings) => settings.syncTabsWithSidebar);
  const shrinkWorkingTabs = useClientSettings((settings) => settings.shrinkWorkingTabs);
  const messages = useMessages();
  const highlightTabsNeedingYou = useClientSettings((settings) => settings.highlightTabsNeedingYou);
  const popClosedTab = useChatTabsStore((state) => state.popClosedTab);
  const removeTabs = useChatTabsStore((state) => state.removeTabs);
  const { settleThread, unsettleThread } = useThreadActions();
  const jiraSnapshot = useJiraSnapshot(usePrimaryEnvironmentId());
  const finishing = useGcpFinishingStore((state) => state.finishing);
  const cancelFinishing = useGcpFinishingStore((state) => state.cancel);
  const moveTab = useChatTabsStore((state) => state.moveTab);
  // Drag a tab sideways to reorder it inside its group.
  const [draggingTabKey, setDraggingTabKey] = useState<string | null>(null);
  const setGroupOrder = useChatTabsStore((state) => state.setGroupOrder);
  // Drag a group's colored line to slide the project groups into a new order.
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const dragSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const threadLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const navigateToThreadKey = useNavigateToThreadKey();
  const router = useRouter();
  const filesDirtyByDraftId = useFilesTabsStore((state) => state.dirtyByDraftId);
  const autoSave = useFileAutoSaveStore((state) => state.autoSave);
  const { resolvedTheme } = useTheme();
  const {
    wokeAtOf,
    tabGroups,
    visibleTabs,
    settledTabs,
    settledOverflowKeys,
    draftTabs,
    activeThreadKey,
    routeDraftId,
    routeDraftThreadKey,
    showDraftTab,
    threadByKey,
    projectByKey,
    filesTabByThreadKey,
  } = useChatTabStrip();

  useEffect(() => {
    if (showDraftTab && routeDraftId !== null) useDraftTabsStore.getState().add(routeDraftId);
  }, [showDraftTab, routeDraftId]);
  const filesTabCwd = (files: NonNullable<ReturnType<typeof filesTabByThreadKey.get>>) =>
    files.session.worktreePath ??
    projectByKey.get(`${files.session.environmentId}:${files.session.projectId}`)?.workspaceRoot ??
    null;
  // Whatever the route shows gets a tab. With temporary tabs on, a draft that just became a
  // real thread (a new chat) opens permanent and anything else reuses the preview tab.
  // A settled chat without a tab gets one only while it is open, so it isn't added here.
  const activeThread = activeThreadKey ? threadByKey.get(activeThreadKey) : undefined;
  const isReadingSettled =
    hideSettledTabs &&
    activeThread !== undefined &&
    isThreadSettled(activeThread) &&
    !tabs.some((tab) => tab.threadKey === activeThreadKey);
  const lastDraftThreadKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (routeDraftThreadKey) lastDraftThreadKeyRef.current = routeDraftThreadKey;
  }, [routeDraftThreadKey]);
  // A subagent, side chat or workflow step has no sidebar row, so it keeps a tab only while open.
  const isReadingUnlisted =
    syncTabsWithSidebar &&
    activeThread !== undefined &&
    !isListedThreadLineage(activeThread.lineage);
  useEffect(() => {
    if (!activeThreadKey || isReadingSettled || isReadingUnlisted) return;
    const promotedFromDraft = lastDraftThreadKeyRef.current === activeThreadKey;
    if (promotedFromDraft) lastDraftThreadKeyRef.current = null;
    openTab(activeThreadKey, { permanent: promotedFromDraft || !temporaryTabs });
  }, [activeThreadKey, isReadingSettled, isReadingUnlisted, temporaryTabs, openTab]);

  // A closed tab's chat settles on the server a moment later; until its settle times change
  // (settled, or settled and undone), the sync must not bring the tab back.
  const [closedSettleTimes, setClosedSettleTimes] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const settleTimesOf = (thread: ThreadShell) => `${thread.settledAt}|${thread.unsettledAt}`;
  const settlingKeys = new Set(
    [...closedSettleTimes].flatMap(([threadKey, times]) => {
      const thread = threadByKey.get(threadKey);
      return thread && !isThreadSettled(thread) && settleTimesOf(thread) === times
        ? [threadKey]
        : [];
    }),
  );
  const sidebarSync = syncTabsWithSidebar
    ? sidebarTabChanges({
        tabs,
        threads: [...threadByKey].map(([threadKey, thread]) => ({
          threadKey,
          listed: isListedThreadLineage(thread.lineage),
          settled: isThreadSettled(thread),
          archived: thread.archivedAt !== null,
        })),
        activeThreadKey,
        settlingKeys,
      })
    : { add: [], remove: [] };
  const sidebarAddSignature = sidebarSync.add.join("|");
  const sidebarRemoveSignature = sidebarSync.remove.join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- chats start and wake on the server, so the stored tabs follow the thread list
  useEffect(() => {
    if (sidebarAddSignature.length === 0) return;
    for (const threadKey of sidebarAddSignature.split("|")) openTab(threadKey, { permanent: true });
  }, [sidebarAddSignature, openTab]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tabs stored before the sync rule may name chats the sidebar doesn't list
  useEffect(() => {
    if (sidebarRemoveSignature.length === 0) return;
    removeTabs(new Set(sidebarRemoveSignature.split("|")));
  }, [sidebarRemoveSignature, removeTabs]);
  const forgetClosedSettle = (threadKey: string) =>
    setClosedSettleTimes((previous) => {
      if (!previous.has(threadKey)) return previous;
      const next = new Map(previous);
      next.delete(threadKey);
      return next;
    });
  const settleClosedTab = (
    threadKey: string,
    thread: ThreadShell,
    ref: ScopedThreadRef,
    options?: { readonly suggestJiraDone?: boolean },
  ) => {
    if (syncTabsWithSidebar) {
      setClosedSettleTimes((previous) => new Map(previous).set(threadKey, settleTimesOf(thread)));
    }
    void settleThread(ref, options).then((result) => {
      // Not settled, so the chat is still active and the sync brings its tab back.
      if (result._tag !== "Success") forgetClosedSettle(threadKey);
    });
  };

  // A tab closed while its agent worked is a normal tab again once the agent is done, so a
  // later run doesn't hide it.
  const returnedTabKeysSignature = tabs
    .filter((tab) => {
      const thread = tab.returnWhenDone ? threadByKey.get(tab.threadKey) : undefined;
      return thread !== undefined && !isThreadWorking(thread);
    })
    .map((tab) => tab.threadKey)
    .join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the agent finishes on the server, so the stored tab follows its thread, not a handler
  useEffect(() => {
    if (returnedTabKeysSignature.length === 0) return;
    returnTabs(new Set(returnedTabKeysSignature.split("|")));
  }, [returnedTabKeysSignature, returnTabs]);

  const settledOverflowSignature = settledOverflowKeys.join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- chats settle on the server too, so old settled tabs are dropped from storage as the list grows
  useEffect(() => {
    if (settledOverflowSignature.length === 0) return;
    removeTabs(new Set(settledOverflowSignature.split("|")));
  }, [settledOverflowSignature, removeTabs]);

  // Archived threads leave the tab strip.
  const archivedTabKeys = tabs
    .filter((tab) => threadByKey.get(tab.threadKey)?.archivedAt != null)
    .map((tab) => tab.threadKey);
  const archivedTabKeysSignature = archivedTabKeys.join("|");
  useEffect(() => {
    if (archivedTabKeysSignature.length === 0) return;
    removeTabs(new Set(archivedTabKeysSignature.split("|")));
  }, [archivedTabKeysSignature, removeTabs]);

  // Most recently used tab first. Ctrl+Tab walks back through it while Ctrl stays down,
  // and the tab you stop on becomes the most recent one when Ctrl is released.
  const recentTabKeysRef = useRef<string[]>([]);
  const recentCycleRef = useRef<RecentTabCycle | null>(null);
  useEffect(() => {
    if (!activeThreadKey || recentCycleRef.current) return;
    recentTabKeysRef.current = moveToFront(recentTabKeysRef.current, activeThreadKey);
  }, [activeThreadKey]);
  const cycleRecentTab = (direction: 1 | -1) => {
    const started =
      recentCycleRef.current ??
      startRecentTabCycle(
        recentTabKeysRef.current,
        visibleTabs.map((tab) => tab.threadKey),
        activeThreadKey,
      );
    const cycle = stepRecentTabCycle(started, direction);
    recentCycleRef.current = cycle;
    if (cycle !== started) void navigateToThreadKey(cycle.keys[cycle.index] ?? null);
  };
  const finishRecentCycle = useStableCallback(() => {
    const cycle = recentCycleRef.current;
    if (!cycle) return;
    recentCycleRef.current = null;
    const key = cycle.keys[cycle.index];
    if (key) recentTabKeysRef.current = moveToFront(recentTabKeysRef.current, key);
  });
  useEffect(() => {
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Control") finishRecentCycle();
    };
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", finishRecentCycle);
    return () => {
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", finishRecentCycle);
    };
  }, [finishRecentCycle]);

  // Closing a tab lands on its visible neighbor, never on a hidden snoozed chat.
  const visibleNeighbor = (threadKey: string) => {
    const index = visibleTabs.findIndex((tab) => tab.threadKey === threadKey);
    const remaining = visibleTabs.filter((tab) => tab.threadKey !== threadKey);
    return (remaining[index] ?? remaining[index - 1])?.threadKey ?? null;
  };
  // Closing a chat's tab settles it, and reopening it undoes that. A chat whose agent is still
  // working isn't settled: its tab comes back when the agent is done.
  const closeChatTab = (threadKey: string) => {
    const ref = parseScopedThreadKey(threadKey);
    const thread = threadByKey.get(threadKey);
    if (!ref || !thread) {
      closeTab(threadKey);
      return;
    }
    if (isThreadSettled(thread)) {
      closeTab(threadKey);
    } else if ((returnFinishedTabs || syncTabsWithSidebar) && isThreadWorking(thread)) {
      // The server won't settle a working chat, so with the sync on its tab must come back.
      closeTabUntilDone(threadKey);
    } else {
      closeTab(threadKey);
      settleClosedTab(threadKey, thread, ref);
    }
  };

  // Finish chat ends here, because an open tab means an unsettled chat. Its Jira cards may have
  // suggested Done already, so settling doesn't offer it again.
  const finishChat = useStableCallback((threadKey: string) => {
    const ref = parseScopedThreadKey(threadKey);
    cancelFinishing(threadKey);
    if (!ref) return;
    const next = visibleNeighbor(threadKey);
    closeTab(threadKey);
    const thread = threadByKey.get(threadKey);
    if (thread) settleClosedTab(threadKey, thread, ref, { suggestJiraDone: false });
    else void settleThread(ref, { suggestJiraDone: false });
    if (threadKey === activeThreadKey) void navigateToThreadKey(next);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Jira applies cards on the server after the click, so settling follows its snapshot, not a handler.
  useEffect(() => {
    for (const [threadKey, chat] of Object.entries(finishing)) {
      if (chat.phase !== "reviewing") continue;
      const threadId = parseScopedThreadKey(threadKey)?.threadId;
      if (cardsResolved(chat, jiraSnapshot?.changeSets ?? [], threadId)) finishChat(threadKey);
    }
  }, [finishing, jiraSnapshot, finishChat]);

  const handleCloseTab = (threadKey: string) => {
    const files = filesTabByThreadKey.get(threadKey);
    if (files) {
      const next = visibleNeighbor(threadKey);
      void closeFilesTab(files.draftId, filesTabCwd(files)).then((closed) => {
        if (closed && threadKey === activeThreadKey) void navigateToThreadKey(next);
      });
      return;
    }
    const next = visibleNeighbor(threadKey);
    closeChatTab(threadKey);
    if (threadKey === activeThreadKey) void navigateToThreadKey(next);
  };
  // Leaves the unsent chat in place (it stays in the sidebar as a draft).
  const handleCloseDraftTab = (draftId: DraftId) => {
    useDraftTabsStore.getState().remove(draftId);
    if (draftId !== routeDraftId) return;
    const lastTab = visibleTabs.at(-1);
    if (lastTab) {
      void navigateToThreadKey(lastTab.threadKey);
      return;
    }
    const otherDraft = draftTabs.find((draft) => draft.draftId !== draftId);
    if (otherDraft) {
      void router.navigate({ to: "/draft/$draftId", params: { draftId: otherDraft.draftId } });
    }
  };

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || isCommandPaletteOpen()) return;
    if (event.target instanceof HTMLElement && event.target.closest("[data-keybinding-capture]")) {
      return;
    }
    const command = resolveShortcutCommand(event, keybindings, {
      context: {
        terminalFocus: isTerminalFocused(),
        previewFocus: isPreviewFocused(),
        editableFocus: isEditableFocused(event.target),
      },
    });
    if (command === "chatTab.close") {
      if (
        showDraftTab &&
        routeDraftId !== null &&
        (visibleTabs.length > 0 || draftTabs.length > 1)
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) handleCloseDraftTab(routeDraftId);
        return;
      }
      const current = activeThreadKey;
      // Nothing to close: let the key through (the window menu closes the window).
      if (!current || !visibleTabs.some((tab) => tab.threadKey === current)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      // In a files tab, mod+W closes the open file first, like an editor tab in VS Code.
      const files = filesTabByThreadKey.get(current);
      const activePath = files?.filesTab.relativePath ?? null;
      if (files && activePath !== null) {
        void closeFileInFilesTab(files.draftId, activePath, filesTabCwd(files));
        return;
      }
      handleCloseTab(current);
      return;
    }
    if (command === "chatTab.reopenClosed") {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const reopened = popClosedTab();
      const reopenedRef = reopened ? parseScopedThreadKey(reopened) : null;
      const reopenedThread = reopened ? threadByKey.get(reopened) : undefined;
      if (reopenedRef && reopenedThread && isThreadSettled(reopenedThread)) {
        void unsettleThread(reopenedRef);
      }
      if (reopened) void navigateToThreadKey(reopened);
      return;
    }
    if (command === "chatTab.cycleRecent" || command === "chatTab.cycleRecentReverse") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) cycleRecentTab(command === "chatTab.cycleRecent" ? 1 : -1);
      return;
    }
    if (command === "chatTab.new") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) void navigateToThreadKey(null);
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onKeyDown]);

  const tabGroupIds = tabGroups.map((group) => group.groupId);
  const handleGroupDragStart = ({ active }: DragStartEvent) =>
    setDraggingGroupId(String(active.id));
  const handleGroupDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggingGroupId(null);
    if (!over || active.id === over.id) return;
    setGroupOrder(moveGroupId(tabGroupIds, String(active.id), String(over.id)));
  };
  const handleTabDragStart = ({ active }: DragStartEvent) => setDraggingTabKey(String(active.id));
  const handleTabDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggingTabKey(null);
    if (!over || active.id === over.id) return;
    const toIndex = tabs.findIndex((tab) => tab.threadKey === over.id);
    if (toIndex !== -1) moveTab(String(active.id), toIndex);
  };

  if (visibleTabs.length === 0 && draftTabs.length === 0 && settledTabs.length === 0) return null;

  return (
    // The inset that clears the window buttons and sidebar toggle stays on this outer bar,
    // so tabs scrolled to the left end at its edge instead of sliding under them.
    <div
      className={cn(
        "flex h-11 min-h-11 shrink-0 border-b border-border bg-sidebar/40 px-2",
        isElectron && "drag-region",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
      data-chat-tabs-bar
    >
      <div
        ref={scrollTabsWithWheel}
        className={cn(
          "flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none]",
          // Tabs ignore the pointer mid-drag, so they don't light up or open tooltips in passing.
          (draggingGroupId !== null || draggingTabKey !== null) &&
            "cursor-grabbing **:pointer-events-none",
        )}
      >
        <DndContext
          sensors={dragSensors}
          collisionDetection={closestCenter}
          modifiers={TAB_GROUP_DRAG_MODIFIERS}
          onDragStart={handleGroupDragStart}
          onDragEnd={handleGroupDragEnd}
          onDragCancel={() => setDraggingGroupId(null)}
        >
          <SortableContext items={tabGroupIds} strategy={horizontalListSortingStrategy}>
            {tabGroups.map((group) => {
              const groupProject = group.items[0]?.project;
              const lineColor = groupProject
                ? projectIconColorClassName(
                    groupProject.projectIcon && "color" in groupProject.projectIcon
                      ? groupProject.projectIcon.color
                      : deriveProjectIdentity(groupProject.title).color,
                  )
                : "text-muted-foreground/50";
              return (
                <SortableTabGroup
                  key={group.groupId}
                  groupId={group.groupId}
                  title={group.title}
                  lineColor={lineColor}
                  tabKeys={group.items.map(({ tab }) => tab.threadKey)}
                  sensors={dragSensors}
                  onTabDragStart={handleTabDragStart}
                  onTabDragEnd={handleTabDragEnd}
                  onTabDragCancel={() => setDraggingTabKey(null)}
                >
                  {group.items.map(
                    ({ tab, thread, files, title, settled, iconProject: project }) => {
                      const isActive = tab.threadKey === activeThreadKey;
                      const isTemporary = temporaryTabs && tab.preview;
                      // The same status the sidebar row and the collapsed rail show.
                      const pill = thread
                        ? resolveThreadStatusPill({
                            thread: {
                              ...thread,
                              lastVisitedAt: resolveThreadLastVisitedAt(
                                thread.lastVisitedAt,
                                threadLastVisitedAtById[tab.threadKey],
                              ),
                            },
                            wokeAt: wokeAtOf(thread),
                          })
                        : null;
                      const needsYou =
                        highlightTabsNeedingYou && !isActive && threadStatusNeedsYou(pill);
                      // A working chat needs nothing from you, so its tab steps back to the icon
                      // until the agent finishes, needs you or fails.
                      const isCompact =
                        shrinkWorkingTabs &&
                        !isActive &&
                        files === undefined &&
                        thread !== undefined &&
                        isThreadWorking(thread);
                      const activePath = files?.filesTab.relativePath ?? null;
                      const filePath = activePath && !isScratchPath(activePath) ? activePath : null;
                      const unsaved =
                        files !== undefined &&
                        !autoSave &&
                        Object.keys(filesDirtyByDraftId[files.draftId] ?? {}).length > 0;
                      const tabElement = (
                        <div
                          role="tab"
                          tabIndex={0}
                          aria-selected={isActive}
                          aria-label={`${title}${pill ? ` (${messages(pill.label)})` : ""}${isTemporary ? " (preview)" : ""}${settled ? " (settled)" : ""}`}
                          className={cn(
                            "group/chat-tab relative flex h-8 shrink-0 cursor-pointer items-center gap-1.5 overflow-hidden rounded-t-md border border-b-0 text-xs select-none [-webkit-app-region:no-drag] motion-safe:transition-[max-width,min-width,padding] motion-safe:duration-200 motion-safe:ease-out",
                            isCompact ? "max-w-8 min-w-8 px-2" : "max-w-56 min-w-24 px-2.5",
                            isActive
                              ? "border-border bg-background text-foreground"
                              : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                          )}
                          onClick={() => {
                            if (!isActive) void navigateToThreadKey(tab.threadKey);
                          }}
                          onDoubleClick={() => makePermanent(tab.threadKey)}
                          onAuxClick={(event) => {
                            if (event.button !== 1) return;
                            event.preventDefault();
                            handleCloseTab(tab.threadKey);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              void navigateToThreadKey(tab.threadKey);
                            }
                          }}
                        >
                          {isActive ? (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute inset-x-2 -top-px h-0.5 rounded-full bg-primary"
                            />
                          ) : null}
                          {/* One status slot: a dot on the project icon, the same signal the sidebar rail uses. */}
                          <span className={cn("relative flex shrink-0", settled && "me-1")}>
                            {project ? (
                              settled ? (
                                <SettledTabIcon>
                                  <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                                </SettledTabIcon>
                              ) : (
                                <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                              )
                            ) : pill ? (
                              <MessageSquareIcon
                                aria-hidden
                                className="size-3.5 text-muted-foreground"
                              />
                            ) : null}
                            {pill ? (
                              <span
                                role="img"
                                aria-label={messages(pill.label)}
                                className={cn(
                                  "absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-background",
                                  pill.dotClass,
                                  pill.pulse && "motion-safe:animate-status-pulse",
                                )}
                              />
                            ) : null}
                          </span>
                          {files ? (
                            // A folder marks a files tab apart from chats, then the open file's type.
                            <>
                              <FolderIcon className="size-3 shrink-0 text-muted-foreground" />
                              {filePath ? (
                                <PierreEntryIcon
                                  pathValue={filePath}
                                  kind="file"
                                  theme={resolvedTheme}
                                  className="size-3.5 shrink-0"
                                />
                              ) : null}
                            </>
                          ) : null}
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate",
                              needsYou && "font-medium text-foreground",
                              isTemporary && "italic",
                              settled && "opacity-70",
                            )}
                          >
                            {title}
                          </span>
                          {thread ? <ChatTabCacheBadge thread={thread} /> : null}
                          {unsaved ? (
                            <span
                              role="img"
                              aria-label="Unsaved changes"
                              className="size-1.5 shrink-0 rounded-full bg-foreground/80"
                            />
                          ) : null}
                          <button
                            type="button"
                            aria-label={`Close ${title}`}
                            className={cn(
                              "inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                              isActive
                                ? "opacity-100"
                                : "opacity-0 group-hover/chat-tab:opacity-100",
                            )}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleCloseTab(tab.threadKey);
                            }}
                          >
                            <XIcon className="size-3" />
                          </button>
                        </div>
                      );
                      return (
                        <SortableChatTab key={tab.threadKey} threadKey={tab.threadKey}>
                          {thread ? (
                            <Tooltip disabled={draggingTabKey !== null}>
                              <TooltipTrigger delay={600} render={tabElement} />
                              <TooltipPopup side="bottom" align="start" className="max-w-72">
                                <ChatTabHoverCard
                                  thread={thread}
                                  title={title}
                                  projectTitle={project?.title ?? null}
                                  status={
                                    pill?.kind === "done"
                                      ? "Finished, not read yet"
                                      : pill
                                        ? messages(pill.label)
                                        : settled
                                          ? "Settled"
                                          : null
                                  }
                                />
                              </TooltipPopup>
                            </Tooltip>
                          ) : (
                            tabElement
                          )}
                        </SortableChatTab>
                      );
                    },
                  )}
                </SortableTabGroup>
              );
            })}
          </SortableContext>
        </DndContext>
        {draftTabs.map((draft) => {
          const isActive = draft.draftId === routeDraftId;
          return (
            <div
              key={draft.draftId}
              role="tab"
              tabIndex={0}
              aria-selected={isActive}
              aria-label={`${draft.title} (unsent)`}
              className={cn(
                "group/chat-tab relative flex h-8 max-w-56 min-w-24 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-xs select-none [-webkit-app-region:no-drag]",
                isActive
                  ? "border-border bg-background text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
              )}
              onClick={() => {
                if (!isActive) {
                  void router.navigate({
                    to: "/draft/$draftId",
                    params: { draftId: draft.draftId },
                  });
                }
              }}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                handleCloseDraftTab(draft.draftId);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  void router.navigate({
                    to: "/draft/$draftId",
                    params: { draftId: draft.draftId },
                  });
                }
              }}
            >
              {draft.project ? (
                <ProjectFavicon project={draft.project} className="size-3.5 shrink-0" />
              ) : null}
              <span className="min-w-0 flex-1 truncate italic">{draft.title}</span>
              {visibleTabs.length > 0 || draftTabs.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Close ${draft.title}`}
                  className={cn(
                    "inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                    isActive ? "opacity-100" : "opacity-0 group-hover/chat-tab:opacity-100",
                  )}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleCloseDraftTab(draft.draftId);
                  }}
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </div>
          );
        })}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="New tab"
                className="mb-1 ms-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [-webkit-app-region:no-drag]"
                onClick={() => void navigateToThreadKey(null)}
              />
            }
          >
            <PlusIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipPopup>New tab</TooltipPopup>
        </Tooltip>
      </div>
      {settledTabs.length > 0 ? (
        <ChatTabsSettledList
          chats={settledTabs}
          onOpen={(threadKey) => void navigateToThreadKey(threadKey)}
          onUnsettle={(threadKey) => {
            const ref = parseScopedThreadKey(threadKey);
            if (!ref) return;
            openTab(threadKey, { permanent: true });
            void unsettleThread(ref);
          }}
          onRemove={forgetTab}
        />
      ) : null}
    </div>
  );
}

function usePromptCacheWarning(thread: ThreadShell): string | null {
  const nowIso = useNowMinute();
  const driver = useAtomValue(
    serverEnvironment.providersValueAtom(thread.environmentId),
    (providers) =>
      providers?.find((provider) => provider.instanceId === thread.providerInstanceId)?.driver,
  );
  const remainingMs = resolvePromptCacheRemainingMs({ thread, driver, nowIso });
  if (remainingMs === null || remainingMs <= 0 || remainingMs > PROMPT_CACHE_WARNING_MS) {
    return null;
  }
  return formatPromptCacheRemaining(remainingMs);
}

/** A clock on a Claude chat's tab once its prompt cache is close to expiring; the time is in the hover card. */
function ChatTabCacheBadge({ thread }: { thread: ThreadShell }) {
  const label = usePromptCacheWarning(thread);
  if (label === null) return null;
  return (
    <ClockIcon
      role="img"
      aria-label={`Prompt cache expires in ${label}`}
      className="size-3 shrink-0 text-warning"
    />
  );
}

function ChatTabHoverCard({
  thread,
  title,
  projectTitle,
  status,
}: {
  thread: ThreadShell;
  title: string;
  projectTitle: string | null;
  status: string | null;
}) {
  const cacheLabel = usePromptCacheWarning(thread);
  return (
    <span className="flex flex-col gap-0.5 py-0.5">
      <span className="font-medium">{title}</span>
      {projectTitle ? <span className="text-muted-foreground">{projectTitle}</span> : null}
      {status ? <span>{status}</span> : null}
      {cacheLabel ? (
        <span className="text-warning">Prompt cache expires in {cacheLabel}</span>
      ) : null}
    </span>
  );
}
