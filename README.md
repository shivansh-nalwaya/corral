# Corral

One place for your AI coding agents and local servers on macOS.

- Every Claude Code and Codex session, with live status (green idle, yellow running, red needs input)
- Chat with any agent in an embedded terminal (native chat view planned)
- Servers: defined commands, anything listening on a port, Docker Compose projects
- Menu bar: agent and server counts, usage limits per account
- Multiple accounts: `claudeo` (`~/.claudeo`), `claudep` (`~/.claudep`), `codex` (`~/.codex`)

Requirements: [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md).

## Develop

```bash
npm install          # also rebuilds node-pty for Electron
npm run dev          # Electron + Vite with hot reload
npm run typecheck
npm run build        # compile to out/
npm run dist         # unsigned Corral.app in dist/
```

Needs Node 22+ and Xcode Command Line Tools (to compile `node-pty`). Full Xcode is not needed.

## Architecture

```
src/
├── main/       Electron main: window, tray, ⌥Space, notifications, bridge to corrald
├── preload/    window.corral API (narrow, no Node in the renderer)
├── renderer/   React UI: sidebar, agent terminal, shells, workspaces, menu bar dropdown
├── helper/     corrald: owns PTYs and servers, scans ports/processes/Docker, hooks, usage
└── shared/     types + socket protocol
resources/
└── corral-hook.sh   Claude Code hook -> corrald
```

`corrald` runs detached with `ELECTRON_RUN_AS_NODE=1` and listens on
`~/Library/Application Support/Corral/corrald.sock` (mode 0600). Agents and servers it
owns keep running when the UI quits. Quit everything from Settings or the menu bar.
Logs: `~/Library/Application Support/Corral/corrald.log`.

Status hooks are **not** installed automatically. Install them per Claude account in
Settings; Corral backs up `settings.json` first and removes only its own entries.
