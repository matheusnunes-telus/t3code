import { CheckCircle2Icon, MessageSquareIcon, Undo2Icon, XIcon } from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { formatRelativeTimeLabel } from "../timestampFormat";
import type { ThreadShell } from "../types";
import { ProjectFavicon } from "./ProjectFavicon";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

interface SettledChat {
  readonly threadKey: string;
  readonly thread: ThreadShell;
  readonly project: Parameters<typeof ProjectFavicon>[0]["project"] | undefined;
}

/** The settled chats kept out of the tab strip, behind a count at its end. */
export function ChatTabsSettledList({
  chats,
  onOpen,
  onUnsettle,
  onRemove,
}: {
  chats: ReadonlyArray<SettledChat>;
  onOpen: (threadKey: string) => void;
  onUnsettle: (threadKey: string) => void;
  onRemove: (threadKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = chats.length === 1 ? "1 settled chat" : `${chats.length} settled chats`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={label}
                  className="mb-1 ms-1 inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 self-end rounded-md px-1.5 text-xs text-muted-foreground tabular-nums outline-hidden hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-accent data-popup-open:text-foreground [-webkit-app-region:no-drag]"
                />
              }
            >
              <CheckCircle2Icon aria-hidden className="size-3.5" />
              {chats.length}
            </PopoverTrigger>
          }
        />
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
      <PopoverPopup align="end" width="md" padding="none">
        <SettledChats
          chats={chats}
          onOpen={(threadKey) => {
            setOpen(false);
            onOpen(threadKey);
          }}
          onUnsettle={onUnsettle}
          onRemove={onRemove}
        />
      </PopoverPopup>
    </Popover>
  );
}

function SettledChats({
  chats,
  onOpen,
  onUnsettle,
  onRemove,
}: {
  chats: ReadonlyArray<SettledChat>;
  onOpen: (threadKey: string) => void;
  onUnsettle: (threadKey: string) => void;
  onRemove: (threadKey: string) => void;
}) {
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  return (
    <div className="flex max-h-96 flex-col overflow-y-auto p-1">
      <span className="px-2 py-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        Settled
      </span>
      {chats.map(({ threadKey, thread, project }) => (
        <div
          key={threadKey}
          className="group/settled-chat flex h-8 shrink-0 items-center gap-1 rounded-md pe-1 hover:bg-accent focus-within:bg-accent"
        >
          <button
            type="button"
            className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md ps-2 text-start text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => onOpen(threadKey)}
          >
            {project ? (
              <ProjectFavicon project={project} className="size-3.5 shrink-0" />
            ) : (
              <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">{thread.title}</span>
            <span className="shrink-0 pe-1 text-muted-foreground group-focus-within/settled-chat:hidden group-hover/settled-chat:hidden">
              {thread.settledAt ? formatRelativeTimeLabel(thread.settledAt, nowMs) : null}
            </span>
          </button>
          <span className="hidden shrink-0 items-center group-focus-within/settled-chat:flex group-hover/settled-chat:flex">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-micro"
                    variant="ghost-muted"
                    aria-label={`Un-settle ${thread.title}`}
                    onClick={() => onUnsettle(threadKey)}
                  />
                }
              >
                <Undo2Icon />
              </TooltipTrigger>
              <TooltipPopup>Un-settle</TooltipPopup>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-micro"
                    variant="ghost-muted"
                    aria-label={`Remove ${thread.title} from the list`}
                    onClick={() => onRemove(threadKey)}
                  />
                }
              >
                <XIcon />
              </TooltipTrigger>
              <TooltipPopup>Remove from the list</TooltipPopup>
            </Tooltip>
          </span>
        </div>
      ))}
    </div>
  );
}
