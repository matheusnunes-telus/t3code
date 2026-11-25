import { FolderGit2Icon } from "lucide-react";

import type { SidebarThreadSummary } from "../../types";
import { formatWorktreePathForDisplay } from "../../worktreeCleanup";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function ThreadWorktreeIndicator({
  thread,
}: {
  thread: Pick<SidebarThreadSummary, "id" | "branch" | "worktreePath">;
}) {
  const worktreePath = thread.worktreePath?.trim();
  if (!worktreePath) {
    return null;
  }

  const displayPath = formatWorktreePathForDisplay(worktreePath);
  const tooltip = thread.branch
    ? `Worktree: ${displayPath} (${thread.branch})`
    : `Worktree: ${displayPath}`;

  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={tooltip}
          data-testid={`thread-worktree-${thread.id}`}
          className="inline-flex items-center justify-center"
        />
      }
      label={tooltip}
      side="top"
    >
      <FolderGit2Icon className="size-3.5 shrink-0 text-icon-muted" />
    </SharedTooltipTrigger>
  );
}
