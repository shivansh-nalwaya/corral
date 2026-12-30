# Corral — Requirements

**Status:** Draft v1.1 · 2026-11-12 (switched from SwiftUI to Electron)
**Owner:** Shivansh
**Working name:** Corral (rename freely; used for folder, app ID `dev.corral.app`, menu bar label)
**Repo:** `~/Projects/corral`
**Stack:** Electron + TypeScript + React, `node-pty` + `xterm.js`, Node helper daemon

Corral is a macOS desktop app (built with Electron) that keeps all of your AI coding agents and local servers in one place. It lists every Claude Code and Codex session with a live status, lets you chat with any of them (in a real terminal or a native chat view), runs and monitors your servers and Docker Compose projects, and shows usage limits for each account in the menu bar.

Design reference: Mizu (usemizu.com), three screenshots in the WhatsApp self-chat dated 2026-11-12. Corral borrows the layout (sidebar + card grid + logs) but uses a translucent, Liquid Glass–inspired style, and adds agent chat and multi-account support that Mizu lacks.

---

## 1. Goals and non-goals

### Goals
1. One window to see and control every agent and server on this Mac.
2. Chat with any agent exactly as in Claude Code / Codex, including answer pickers, permission prompts and slash commands.
3. Real usage limits for three accounts side by side: `claudeo`, `claudep`, `codex`.
4. Agents and servers survive the UI quitting, crashing or updating.
5. Code clean enough to open-source later.

### Non-goals (v1)
- Cursor support.
- Remote machines (EC2 over SSH).
- `.localhost` named URLs / local proxy.
- Keychain-backed environment variables.
- Energy / power stats.
- Launch at login.
- Signing, notarization, auto-update, licensing, onboarding flows.
- Windows / Linux / macOS versions before 26.

---

## 2. Environment and accounts

| Item | Value |
|---|---|
| macOS | 26.x only (dev machine on 26.5.1) |
| Toolchain | Node (dev machine: v26.3.0 via nvm), npm/pnpm, Electron, TypeScript. Command Line Tools (already installed) are enough to compile native modules such as `node-pty`. Xcode is **not** required. |
| Claude Code binary | `~/.local/bin/claude` |
| Codex binary | `codex` on `PATH` (currently nvm: `~/.nvm/versions/node/v26.3.0/bin/codex`) |
| Docker | `/usr/local/bin/docker` |
| Terminal of record | iTerm |

### Accounts

| Account ID | Tool | Config dir | Launch equivalent | Credentials |
|---|---|---|---|---|
| `claudeo` | Claude Code | `~/.claudeo` | `CLAUDE_CONFIG_DIR=~/.claudeo claude --dangerously-skip-permissions` | Keychain item `Claude Code-credentials-<hash>` |
| `claudep` | Claude Code | `~/.claudep` | `CLAUDE_CONFIG_DIR=~/.claudep claude --dangerously-skip-permissions` | Keychain item `Claude Code-credentials-<hash>` |
| `codex` | Codex CLI | `~/.codex` | `codex` | `~/.codex/auth.json` |

- The account list must be data-driven (add/remove accounts in Settings), with these three as defaults.
- Keychain service names are suffixed by a hash of the config dir. Corral must work out which suffix belongs to which account, not hard-code it.
- Corral must reproduce the shell launcher's behaviour: if no `--name`, `--resume`, `--continue` or `--print` is given, pass `--name <folder>-<2 hex chars>`.

---

## 3. Architecture

### 3.1 Tech stack

| Layer | Choice |
|---|---|
| App shell | Electron (main process in TypeScript) |
| UI | React + TypeScript in the renderer, bundled with Vite |
| Terminal | `xterm.js` in the renderer (with fit, web-links, search and unicode addons); PTYs created with `node-pty` in the helper |
| Helper | Node/TypeScript daemon, run with Electron's bundled Node (`ELECTRON_RUN_AS_NODE=1`) so it does not depend on nvm or a system Node |
| Packaging | `electron-builder` (or Electron Forge), producing an unsigned `.app` / `.dmg` for personal use |
| Native modules | `node-pty` rebuilt against Electron's ABI (`electron-rebuild`) |
| Styling | CSS with design tokens; Electron `vibrancy` / `visualEffectState` for translucent window areas |

### 3.2 Processes

Two processes:

1. **`corrald` — background helper** (launchd user agent, started by the app on first launch; a Node process launched with the app's Electron binary).
   - Owns every PTY for agents launched or taken over by Corral, and every server process Corral starts.
   - Keeps a scrollback buffer per PTY and a log buffer per server so the UI can reattach.
   - Receives hook events from Claude Code and Codex (local Unix socket).
   - Polls processes, ports, Docker and usage endpoints, and pushes state to the UI.
   - Keeps running when the UI quits. Stopping it is an explicit action ("Quit Corral and stop all agents and servers", with confirmation).
2. **`Corral.app` — UI.** Electron app: main window + permanent menu bar item (`Tray`) + menu bar dropdown (frameless window). Stateless apart from preferences; everything live comes from `corrald` over a Unix domain socket (JSON-RPC style messages plus a stream channel for PTY output and logs).

Because launchd does not load your shell profile, the helper must resolve tool paths itself: `~/.local/bin/claude`, the `codex` binary (currently under nvm), and `/usr/local/bin/docker`. Paths are detected once (via a login shell) and editable in Settings.

Persistent data (workspaces, server definitions, renames, archived IDs, settings) lives in `~/Library/Application Support/Corral/`.

---

## 4. App shell

| ID | Requirement |
|---|---|
| A1 | Regular Dock app with a main window. |
| A2 | Permanent menu bar item (Electron `Tray`, template image + title text for counts), present whenever the app runs. |
| A3 | Setting: "Hide Dock icon" (menu-bar-only mode, via `app.dock.hide()`). Window still opens from the menu bar. |
| A4 | Closing the window does not stop agents or servers. Quitting the UI does not stop the helper. |
| A5 | Global hotkey ⌥Space opens a command palette (see §10) via `globalShortcut`. Hotkey is configurable. |
| A6 | Liquid Glass–inspired look: translucent sidebar and menu dropdown using Electron `vibrancy`, frosted cards with blur and soft borders in CSS, rounded tiles, following system light/dark (`nativeTheme`). It will look close to native macOS 26 but not identical. An optional native glass addon (e.g. `electron-liquid-glass`) may be evaluated but is not required. |
| A7 | Resource budget: UI idle memory target under 300 MB total; helper under 80 MB. The menu bar dropdown window is created lazily and reused. |

---

## 5. Sidebar

The sidebar has a toggle between two views. The selected view is remembered.

### 5.1 "By type" view
1. **Agents** — every live agent across all accounts. Each row shows: status dot, display name, account badge (`claudeo` / `claudep` / `codex`), and elapsed time in the current state.
2. **Shells** — every server: user-defined commands, auto-detected listening processes, and Docker Compose projects. Each row shows: status dot, display name, primary port.
3. **Settings** pinned at the bottom. Always opens over the whole window, never in a pane; Esc or the close button returns to the panes as they were.

### 5.2 "By workspace" view
- Each workspace is an expandable node containing its agents and its shells.
- Items whose working directory is outside every workspace go under **Other**.
- A **+** button adds a workspace.

### 5.3 Agent status colours

| Colour | State | Source |
|---|---|---|
| Green | Idle (turn ended, waiting for your next prompt) | `Stop` hook / Codex turn-complete |
| Yellow | Running (working on a turn) | `UserPromptSubmit`, `PreToolUse` |
| Red | Waiting for input (question, permission prompt, idle-prompt notification) | `Notification` hook, AskUserQuestion |

- Exited sessions are removed from the live list. They stay reachable through "Resume past session" (§6.5).
- The menu bar and sidebar should sort red agents first.

---

## 6. Agents

### 6.1 Discovery
| ID | Requirement |
|---|---|
| AG1 | Show **every** running `claude` and `codex` session on the Mac, including ones started in iTerm. |
| AG2 | Map each session to its account (by `CLAUDE_CONFIG_DIR` / process environment, or config dir of the transcript), working directory, session ID and name. |
| AG3 | Sessions launched by Corral are chattable directly. |
| AG4 | Sessions started elsewhere show status and details. A **Take over** action resumes the session inside Corral (`claude --resume <id>` / `codex resume <id>`). Corral asks before terminating the external process, since two processes cannot share one live session. |

### 6.2 Status detection (hooks)
| ID | Requirement |
|---|---|
| ST1 | Corral installs hooks into `~/.claudeo/settings.json` and `~/.claudep/settings.json` for `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Notification` and `Stop`. Each hook calls a tiny `corral-hook` binary that forwards the event JSON to `corrald`. |
| ST2 | Hook installation merges with the hooks you already have (never overwrites), backs the file up first, and can be removed cleanly from Settings. |
| ST3 | Codex: use its `notify` program setting (and hooks, if the installed Codex supports them). `~/.codex/config.toml` already sets `notify` to the Codex Computer Use client. Only one `notify` command is allowed, so Corral must install a wrapper that forwards to Corral **and** still calls the existing command. |
| ST4 | If hooks are missing or the helper is down, fall back to inferring state from transcripts and process activity, and mark the status as "estimated". |

### 6.3 Agent detail view
Header: name (editable), account, workspace/folder, git branch, actions.

Cards:
- **Context** — % of the context window used.
- **Tokens / cost** — for this session (input, output, cache; cost estimate).
- **Ports** — servers and ports started by this agent's process tree, linking to their shell entries.

Main area: the chat (§6.4).

### 6.4 Chat
| ID | Requirement |
|---|---|
| CH1 | Two modes, switchable per agent with a toggle: **Terminal** and **Chat**. |
| CH2 | **Terminal mode:** the real `claude` / `codex` CLI running in an embedded `xterm.js` terminal attached to a `node-pty` PTY owned by the helper. Must look and behave exactly like Claude Code in iTerm: colours, TUI, arrow-key answer pickers, permission prompts, slash commands, Esc to interrupt, paste, images by drag-and-drop if the CLI supports it. |
| CH3 | **Chat mode:** a React view with message bubbles, tool-call cards (collapsible), diffs, and clickable buttons for multiple-choice questions and permission prompts. |
| CH4 | Both modes show the **same session**: switching modes keeps the history and the current turn. The implementation approach (rendering from transcripts + sending keystrokes to the PTY, or running headless stream-json) is an open technical decision (§13). The constraint: switching must never fork or restart the session. |
| CH5 | Scrollback survives the UI quitting (kept by the helper). |
| CH6 | Multiple agents can be open at once (tabs or split view, to be decided in design). |

### 6.5 Agent actions
| Action | Behaviour |
|---|---|
| New agent | Choose **account**, **folder** (defaults to the selected workspace), **name** (defaults to `<folder>-<hex>`), **model**, **permission mode** (defaults to `--dangerously-skip-permissions`, matching your launcher). |
| Rename | Display-name override stored by Corral; also passed as `--name` when resuming. |
| Interrupt | Sends Esc to the current turn. |
| Kill | Ends the session (with confirmation). |
| Resume past session | Browse past sessions by account and folder (from `projects/` and `sessions/` transcripts) and resume one in Corral. |
| Archive / hide | Hide a session from lists without deleting its transcript. |
| Open in… | Open the agent's folder in the configured editor or in iTerm. |

---

## 7. Shells (servers)

### 7.1 Sources
1. **Defined commands** — you register a name, command, working directory and optional env vars. Corral starts and owns the process. Examples: WhatsApp MCP bridge, Groww MCP, ROS backend, ROS frontend.
2. **Auto-detected** — any process listening on a TCP port that Corral did not start. Shown with its process name until you rename it.
3. **Docker Compose** — one item per Compose project, expandable to its containers.

### 7.2 Details per shell
- Display name (editable for all three sources; stored by Corral, keyed by command+cwd, container name or compose project).
- Port(s), PID, uptime (and start time).
- CPU % and memory, each with a short sparkline history (Mizu style) and peak.
- Working directory and command line.
- Owning workspace.

### 7.3 Controls

| Control | Defined | Auto-detected | Docker Compose |
|---|---|---|---|
| Start | yes | — | yes (`compose up -d`) |
| Stop | yes | yes (SIGTERM then SIGKILL, with confirmation) | yes |
| Restart | yes | — | yes |
| Live logs | yes (stdout/stderr captured by the helper) | no (process not owned by Corral) | yes (`compose logs -f`) |
| Auto-start on app open | per-item toggle | — | per-item toggle |
| Crash alert | yes, with optional auto-restart | notify when it disappears | notify when a container exits non-zero |

- Log view: timestamped, colour per service, filter chips (All / per-service / Errors), search — as in the Mizu reference.

---

## 8. Workspaces

| ID | Requirement |
|---|---|
| W1 | A workspace is a folder you add manually (name, icon, folder). |
| W2 | Agents and shells whose working directory is inside the folder belong to it. |
| W3 | Workspace page (like Mizu): uptime, CPU, memory cards, services list with ports, agents list with progress, combined logs, and a settings panel (name, icon, folder, auto-start). |
| W4 | "Open in editor" (configurable: VS Code, Cursor, Zed, …) and "Open in iTerm" buttons. |
| W5 | Remove workspace (does not touch files). |

---

## 9. Menu bar

### 9.1 Icon
Logo plus counts, with SVG icons: bolt = running, speech bubble = waiting for input. Drawn as one template `Tray` image, so spacing is exact and macOS colours it for light and dark menu bars. Template images have no colour of their own, so yellow and red stay in the dropdown.

### 9.2 Dropdown
A frameless, translucent window anchored under the tray icon (not a native `NSMenu`), closing when it loses focus.

1. **Agents** — each with status dot, name, account and state time. Click opens it in the main window.
2. **Servers** — name, port, up/down, with quick stop and restart.
3. **Usage limits** — per account:
   - `claudeo`: 5-hour % + reset time, weekly % + reset time (plus per-model weekly limit if the API returns one).
   - `claudep`: same.
   - `codex`: 5-hour % + reset, weekly % + reset (free ChatGPT plan: one 30-day % + reset).
4. Footer: Open Corral, Settings, Quit (UI only) / Quit and stop everything.

---

## 10. Command palette (⌥Space)
- Fuzzy search across agents, shells, workspaces and past sessions.
- Actions: open, start, stop, restart, new agent here, take over, open in editor/iTerm.

### 10.1 Keyboard shortcuts
| Keys | Action |
|---|---|
| ⌘N | New agent |
| ⌘ + arrows | Focus the pane in that direction (in a text field they move the caret; ⌥⌘ + arrows always switch) |
| ⇧⌘M | Minimize or expand the focused pane |
| ⇧⌘↩ | Maximize or restore the focused pane |
| ⌘D / ⇧⌘D | Split right / down |
| ⌘\ | Show or hide the sidebar |
| ⌘K | Search |

---

## 11. Clean up
- After a session ends, and on demand, find leftovers: stale git worktrees, build caches, old agent transcripts, orphan processes.
- Show the total size, list each item, and move the selected ones to the Trash (never delete permanently).
- Never touch a worktree with uncommitted changes. Only offer items the session created.
- Sidebar row shows reclaimable size (like Mizu's "Clean up 128 MB").

---

## 12. Notifications (macOS)

| Event | Default |
|---|---|
| Agent needs input (turns red) | on |
| Agent finished (running → idle) | on |
| Usage near limit (80% and 95%, 5-hour and weekly, per account) | on |
| Server crashed / container exited | on |

Each can be toggled in Settings. Clicking a notification opens the relevant item.

---

## 13. Usage limits — data and privacy
| ID | Requirement |
|---|---|
| U1 | Read each account's OAuth token locally (Claude: its Keychain item; Codex: `~/.codex/auth.json`). |
| U2 | Call the providers' usage endpoints with those tokens. Tokens are sent only to Anthropic / OpenAI, never logged or stored by Corral. |
| U3 | These endpoints are unofficial. If one fails, show "unavailable" with the last good value and its time, and do not crash. |
| U4 | Refresh every few minutes and when the menu opens. Never refresh tokens in a way that logs the CLI out. |
| U5 | Token counts and cost per session come from local transcripts. |
| U6 | No analytics, crash reporting or other network traffic. |

---

## 14. Security notes
- Corral launches agents with `--dangerously-skip-permissions` by default (your current setup). This stays configurable per agent.
- Kill and stop actions on processes Corral did not start require confirmation.
- Corral edits Claude and Codex config files (hooks, `notify`). Every edit is backed up, merged rather than overwritten, and reversible.
- The helper's socket must be owner-only (`0600`) and must not listen on the network.
- Electron hardening: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` in renderers; only a narrow preload API is exposed. Renderers never load remote URLs. Tokens never reach the renderer, only computed usage numbers.

---

## 15. Open technical decisions (to settle during design/prototyping)
1. **Chat mode transport:** render the chat view from the session transcript + hooks while input goes to the PTY, or run a second headless stream. Must satisfy CH4 (one session, no forks).
2. **Agent detection for external sessions:** process scan (`ps` + environment) vs `~/.claude*/sessions` state files. Possibly both.
3. **Matching a Keychain item to an account** (suffix hash rule).
4. **Context %** source: transcript token counts vs a hook / statusline payload.
5. **Multiple open agents:** tabs vs split panes.
6. **Package manager and build tool:** npm vs pnpm; electron-builder vs Electron Forge.
7. **Reading Keychain items:** `security find-generic-password` CLI vs a native module. The CLI is simpler but may show a macOS access prompt the first time.

---

## 16. Decisions log (from Q&A, 2026-11-12)

| Topic | Decision |
|---|---|
| Chat pane | Both terminal and native chat, switchable |
| Agent discovery | Show all sessions; take over external ones via resume |
| Status detection | Claude Code hooks (+ Codex notify) |
| Doc location | Markdown in new repo |
| Name / location | Picked: Corral, `~/Projects/corral` |
| Shell sources | Defined commands + auto-detect |
| Shell controls | Start/stop/restart, live logs, auto-start, crash alerts |
| Shell stats | Port, PID, uptime, CPU, memory |
| Workspace | Folder you add |
| Sidebar | Toggle: by type / by workspace |
| New agent fields | Account, folder, name, model/permission mode |
| Mizu extras | Clean up, ⌥Space palette |
| Menu bar icon | Glyph + counts |
| Menu dropdown | Agents, servers, usage limits per account |
| Notifications | Needs input, finished, near limit, server crashed |
| Usage data | Real limits via local OAuth tokens |
| Persistence | Background helper owns PTYs and servers |
| Build | ~~Install Xcode~~ → Electron + TypeScript + React, no Xcode (changed 2026-11-12) |
| Style | ~~macOS 26 Liquid Glass~~ → Liquid Glass–inspired translucency in Electron (changed 2026-11-12) |
| Terminal | `xterm.js` + `node-pty` |
| Helper ↔ UI IPC | Unix domain socket |
| Docker | Grouped by Compose project |
| Agent detail | Context %, tokens/cost, ports started |
| Agent actions | Rename, interrupt/kill, resume past, archive |
| App behaviour | Hide-Dock option, open in editor/iTerm |
| Audience | Personal now, keep open-sourceable |
| Exited agents | Hidden from live list |
| Editor | Configurable |
| Server seed list | Examples only |
| Phasing | Everything in v1 |

---

## 17. Acceptance checklist (v1)
- [ ] Start an agent on each of `claudeo`, `claudep`, `codex` from Corral and chat with it in terminal mode.
- [ ] Switch the same agent to chat mode, answer a multiple-choice question by clicking, and switch back without losing state.
- [ ] A `claudeo` session started in iTerm appears with the right account and status, and can be taken over.
- [ ] Status dots change green → yellow → red → green correctly through a turn with a question.
- [ ] Quit the UI, reopen it: agents are still running and scrollback is intact.
- [ ] Register a server command, start it, see logs, port, PID, CPU and memory; rename it; kill it from outside and get a crash alert.
- [ ] An unregistered `python -m http.server 9000` shows up as an auto-detected shell.
- [ ] A Compose project shows as one item with its containers; start/stop/restart and logs work.
- [ ] Menu bar shows counts and real 5-hour/weekly limits for all three accounts.
- [ ] ⌥Space palette finds and opens an agent.
- [ ] Clean up lists a stale worktree and moves it to the Trash; a dirty worktree is never offered.
- [ ] Removing Corral's hooks from Settings restores the original config files.
