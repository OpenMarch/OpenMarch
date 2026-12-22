<!-- cspell:words Evals evals ESRCH -->

# OpenMarch Real-Model Agent Evals

Local evaluation harness that drives a real LLM CLI (currently `claude -p`, with a pluggable driver interface for `cursor-agent` and future CLIs) against a real running OpenMarch desktop app over its MCP relay, and grades each task purely by inspecting the persisted `.dots` SQLite database and app settings — never the model's transcript.

Not run in CI.

## Prerequisites

1. Build workspace packages and the desktop app:
   ```bash
   pnpm turbo run build --filter="./packages/*"
   pnpm --dir apps/desktop run build
   ```
2. Ensure your model CLI is installed and authenticated (e.g., `claude` on `PATH`).
3. On headless Linux, ensure `xvfb-run` is available (the runner wraps Electron with `xvfb-run -a` automatically when `DISPLAY` is unset).

## Running

Run all tasks with `claude -p`:

```bash
pnpm --dir apps/desktop run eval:agents
```

Useful flags:

- `--list` — list available task IDs.
- `--task <id[,id...]>` — run a subset of tasks (e.g. `--task trumpet-circle-4-to-5,flags-down-page2-count5`).
- `--driver claude|cursor` — select the CLI driver (`claude` by default; `cursor` is experimental and untested, and does not yet isolate built-in tools or global `~/.cursor/mcp.json`).
- `--model <name>` — forward a model override to the driver (e.g. `--model sonnet`, `--model haiku`).
- `--out <dir>` — directory where `report.md` and `report.json` are written (defaults to a timestamped folder under `/tmp`).
- `--socket <path> --show <path> --task <id>` — connect to an already-running OpenMarch instance for a single task instead of launching a fresh isolated app (no baseline reseed is applied, so multi-task runs are rejected in `--socket` mode).

## How isolation works

By default, each task launches a fresh Electron instance with its own seeded `.dots` file (`OPENMARCH_WORKING_COPY=0`, so each edit commits directly in SQLite) and short temp `--user-data-dir` (with `agentsEnabled: true` pre-seeded in `config.json`), captures the starting show state before the model runs, and connects the model through OpenMarch's bundled Node relay (`dist-electron/relay/relayNode.js`).

The `claude` driver runs in an empty temp working directory with:

- `--setting-sources project` (skips `~/.claude/CLAUDE.md`, user settings, and user hooks),
- `--strict-mcp-config` and `--tools ""` (exposes only OpenMarch's MCP server; no built-in file/shell tools or other MCP servers),
- `--disable-slash-commands`,
- `--no-session-persistence`, `--settings '{"autoMemoryEnabled":false}'`, and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` (prevents session logs and `~/.claude/projects/<slug>` auto-memory directories from being created).

After the model finishes, the runner terminates the app's process group (`SIGTERM`, then `SIGKILL` after 5 s) and polls `process.kill(-groupId, 0)` until `ESRCH` so all Electron/Chromium/Xvfb processes have exited before reading SQLite and removing temp directories. On `SIGINT`/`SIGTERM`, signal handlers stop only the process groups started by the runner and remove its temp directories.

Each task's checker verifies both the requested outcome and a shared baseline diff (`diffShowState`) so any edit outside the task's declared scope fails the task. Every task also requires at least one `mcp__openmarch__*` tool call; a run that never connected to the MCP server is recorded as an `ERROR`.

## Adding tasks or model drivers

- **Tasks:** Add an entry to `EVAL_TASKS` in `tasks.ts` with a plain-words `prompt`, starting `seedSql`, an `allowedChanges` scope, and a `check` function reading `readShowState(...)`.
- **Drivers:** Implement `AgentDriver` in `drivers.ts` and register it in `DRIVERS`.
