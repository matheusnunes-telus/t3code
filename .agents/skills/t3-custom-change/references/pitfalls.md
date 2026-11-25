# Common pitfalls

Mistakes that cost Matheus a round trip, from a sweep of the chats between 2026-10-19 and 2026-11-05. One entry per mistake: what he saw, why it happened, the rule.

**Add a line here when Matheus corrects you, or when a tool fails twice for the same reason.** Keep each entry to 2-3 lines with a date. If a rule fits an existing entry, update that entry. Tell Matheus in one line what you added.

## Before you report "done"

- **Feature hidden in his real chats** (2026-10-19, Edit button). It only showed in git repos. His chats mostly run in `~/.t3/scratch`, which is not a git repo ("No project"). *Rule:* say which kinds of chat the feature works in, and check a No project chat. The dev server has none, so see the last bullet in `dev-testing.md`.
- **Same bug, another chat type** (2026-11-04, Jira card in No project chats). *Rule:* any feature that attaches something to a chat (Jira, PR, cloud) must be off for No project chats unless Matheus says otherwise.
- **Installed build crashed** (2026-10-19, React #301). The cause was `try`/`catch` in `ChatView.tsx` (see `SKILL.md`). Only dev mode had been checked. *Rule:* if you touch `ChatView.tsx`, say the installed build was not tried.
- **"Was that in the last rebuild?"** (2026-11-03 and 2026-11-04, twice). *Rule:* always end with the un-rebuilt list from `SKILL.md`, and say when a fix still needs a rebuild to show.

- **T3 worktree based on official `main`** (2026-11-16, sign-in prompt). T3 made the chat's worktree from `origin/main`, which has none of the fork skills, so the change was built without reading them and had to be cherry-picked onto `custom`. *Rule:* in a T3 worktree, run `git merge-base --is-ancestor custom HEAD` before the first edit. If it fails, read this skill with `cat` and work in a `../t3code-wt-<name>` worktree from `custom`.

## Defaults Matheus wants (ask about these before building)

- **Opt-in, not automatic** (2026-10-30). About half his chats need no Jira ticket. Anything that spends tokens or notifies him starts only when he clicks.
- **Generic, not his setup** (2026-10-30). No project ids, repos or workflow names in code. Other people should be able to use it.
- **Every change is a setting** (2026-11-04), in the right section of the menu. Already in `SKILL.md`; it's here because it was missed once.
- **Deploy and cloud notifications** are noisy on shared projects like Pegasus (2026-11-03). Default to following only what he picked.

## UI

- **Overlaps, overflow, edges** (2026-10-20, 2026-10-21). He found a header touching the macOS buttons, a button covering another, tabs covering the sidebar icon. *Rule:* for each UI change, look at screenshots of collapsed, hover, overflowing (many tabs) and narrow states. Check the top-left corner (traffic lights x=16, y=19).
- **Two screen sizes.** He moves between a laptop and a 2160x1080 ultrawide. Check sizes that are not the one you tested.
- **Three sidebar views** (2026-11-06, updated 2026-11-08). Plain and Legacy (project folders) are upstream's `Sidebar.tsx`; Projects, the one he uses, is the fork's `LegacySidebar.tsx` (upstream deleted that file in #21039, so it gets no upstream fixes). The dev app starts on Plain. *Rule:* add sidebar UI to both files, and pick each view with the switcher at the top of the sidebar before you check it.
- **Screenshots he sends may show as "unavailable".** They are in `~/.t3/custom/userdata/attachments/`. Look there first.

- **Dev server uses this chat's Claude config** (2026-11-17, MCP sign-in). A dev server started from a Personal Claude chat inherits `CLAUDE_CONFIG_DIR=~/.claude-personal`, so MCP servers and plugins from `~/.claude` never load. *Rule:* to test anything that depends on the default Claude config, start the dev server with `env -u CLAUDE_CONFIG_DIR`.

- **Settling a running chat fails quietly** (2026-11-23, tabs). The server refuses to settle a chat that is running, has a queued message or waits for an answer. *Rule:* don't assume closing a tab or calling `settleThread` settled it; check the thread.
- **A badge over a project icon hides the logo** (2026-11-23, settled tabs). At 14px it covered the monogram. *Rule:* put it off the corner, and gray the icon with `grayscale` instead of fading it.

## Parallel chats

- **Two chats on one feature** (2026-11-04, both reworking tab reordering). *Rule:* before you start, run `git worktree list` and `git branch -a`, and read the names. If another branch looks like the same area, tell Matheus before building.
- **Provider switch mid-chat** crashed a turn (2026-10-23). Don't switch providers yourself. Jira work runs on the company provider, the build work on Personal Claude.

## Preview tools

- `preview_snapshot` timed out 10 times, always after 15 s (2026-10-19 to 2026-10-27). *Rule:* after one timeout, don't retry the same call. Use `preview_evaluate`, or CDP screenshots (see `dev-testing.md`).
- `preview_evaluate`: wrap code in `(async () => { ... })()`, because top-level `await` is a SyntaxError (twice). Never navigate inside the script, because that destroys the page context. If an element lookup can return nothing, check it before `.click()`.

## Round trips

- **"Upstream hasn't fixed it" was wrong** (2026-11-25, ACP tool rows titled "Tool"). A `git log --grep` limited to the wrong folder missed upstream's #38989. *Rule:* before saying upstream lacks a fix, run `git log -S '<exact line>' origin/main -- <file>` on the code that has the bug.

- **Batch reads.** 90% of turns in the sweep made a single tool call, and 1,972 Bash calls were small `sed -n`/`head` reads. When you know where something is, read it whole in one call, or send independent calls in the same turn.
- **When you don't know where something is, find it once and write it down.** Add the location to the right skill reference, or to the "where things live" memory.
