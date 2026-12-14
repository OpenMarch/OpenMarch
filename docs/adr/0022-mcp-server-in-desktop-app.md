# 0022: An MCP server in the desktop app lets agents edit the open show

- Status: accepted (owner, 2026-12-07)
- Date: 2026-12-06
- Scope: fork only (`AlexDumo/OpenMarch-timeline`), desktop app only.
- Spec: fork issue #1501, part of #357. Work it governs: #1502 (history actors and atomic steps),
  #1503 ("for agents" commands), #1504 (server, setting, read tools, preview), #1505 (show setup
  tools). Related: #612 (agent undo and a proposal flow), #376 (state out of React, needed first).
- Replaces the closed draft ADR 0008 (fork PR #373).

## Context

Band directors want an AI agent to do the slow parts of setting up a show: the field, marchers by
section, uniforms and colors, a background image, props. People who already use an agent (Claude,
Cursor, VS Code) want to point it at OpenMarch. A built-in assistant for everyone else comes later
and should use the same tools.

What the app has today:

- **No outside entry point.** ADR 0013 removed plugins because they ran with the editor window's
  full privileges, and asked that any new extension point be a new design with a defined API and a
  sandbox, in its own ADR. This is that ADR.
- **Actions are renderer code.** The action registry (`src/shortcuts/definitions.ts`,
  `registry.ts`) runs in the editor window. `runAction` returns only a "dispatched" boolean,
  `ActionArgs` is a flat string/number/boolean record, and handlers exist only while their React
  component is mounted. Basic mode hides an action by not registering it.
- **Edits and undo live in the renderer too.** `transactionWithHistory`
  (`src/db-functions/history.ts`) wraps each edit in one history group. The lock is not
  re-entrant. History rows are `(sequence, history_group, sql)`, with no actor or label.
- **ADR 0003 set the pattern for main asking the renderer to act:** one IPC channel, and the
  renderer runs only names on an allowlist.
- **The October spike** (branch `proto/command-contract`, findings in
  `apps/desktop/src/commands-proto/FINDINGS.md`) ran five commands from a dummy agent. Results
  with changed ids and refusals with reasons held up. Four things broke: flattening a batch into
  one undo group after the fact swallowed a person's edit made mid-batch, and an agent's undo took
  back the person's drag; a failed step left earlier steps applied; undo results carried `Set`s,
  which JSON turns into `{}`; and a raw SQLite error, SQL and all, reached the agent.

The draft ADR 0008 (#373) tried to settle the whole command system at once: dotted ids and
aliases, effects, a marcher query grammar, an adapter for all 103 actions, a few broad agent tools
including a generic "run these commands" batch, WebMCP and a hosted assistant. The spike showed
the batch and undo parts were wrong, and the owner has since decided the questions it left open.
This record is deliberately narrower: how outside agents reach the running app, what they may
touch, and the contract of a tool call. The registry's own shape is #1503's work.

The owner asked that the build follow current MCP practice. The choices below follow the MCP
specification (revision 2026-07-28), its security guidance for local servers, and how Figma,
JetBrains and Unity connect agents to a running desktop app. Where this record departs from
them, it says why.

## Decision

**In plain words**

- It is off until the person turns it on in Settings.
- It works only on this computer, and only for the person signed in to it. (On Windows that
  needs a private pipe built on the Windows API; until it exists, Windows has only the opt-in
  URL route, meant for single-user machines.)
- An agent connects through a small helper that the setting sets up for it.
- A tool only changes the show that is open, or makes a new show where the person picks. It
  can't touch other files, the network or the app's settings.
- Each tool call that edits the show is one undo step. ⌘Z takes it back.
- When an agent needs a file or a new show, the app asks the person first, and the person picks.
- An agent can only undo its own newest step.
- The person can always see which changes an agent made: Undo names the step and who made it,
  and a list shows the recent steps, each marked as the agent's or the person's.
- Basic and Expert mode apply to agents as they do to the person.

The numbered sections are the contract. The mechanics for #1504 and #1505 are in the
Implementation notes at the end, which are part of this decision.

### 1. Where: an MCP server inside the running desktop app

- The Electron main process hosts a [Model Context Protocol](https://modelcontextprotocol.io)
  server. Agents work on the show that's open in the app that's open. Their edits appear live.
- It is **off by default**. A switch in a new **Agents** section of Settings turns it on. The
  choice survives restarts, so an agent set up once keeps working. Turning it off closes every
  connection at once. With it off, nothing listens.
- **Desktop only.** The web build and the iPad layout don't run it. They get the built-in
  assistant later. WebMCP (a web page offering tools to an agent in the browser) is a maybe for
  later, not part of this decision.
- **Bring your own agent first.** The built-in assistant comes later and calls the same tool
  layer in-process, so the two can't drift apart.
- **Main is only the transport.** The tools, their parameters, their checks and their results
  live in the editor window's renderer, next to the registry, the history and the query cache.
- The server offers **tools only**: no resources or prompts, and it never asks the client for
  anything, so a connected agent can't make the app start a model call.
- **The first tools are show setup** (#1505): the field, marchers by section, uniforms and
  colors, a background image, props, plus the read tools and a page preview. Drill editing comes
  later.

### 2. How agents connect

- **The default route is a relay over a private local socket.** An MCP client starts a small
  helper command, the relay, and talks to it over stdio (the helper's standard input and
  output). The relay passes the messages to the app over a socket only the current user can
  open: a Unix domain socket in an owner-only folder in the app's user data on macOS and Linux,
  a named pipe limited to the current user on Windows. Claude Desktop, Claude Code, Cursor and
  VS Code can all run a command, so this covers them. No secret sits in any client's config.
  - Why not a port: a port on `127.0.0.1` is shared by every user account on the machine. On a
    shared school Mac or lab PC, another account could take the port first and pose as
    OpenMarch to an agent. The MCP security guidance names sockets with restricted access as
    the way to limit a local server, and Unity's relay reaches its editor the same way.
  - The relay is the app's own executable run with `--mcp-stdio`. Before it sends anything it
    checks that the socket (or pipe) belongs to the current user. If the app isn't running or the
    setting is off, it answers "Open OpenMarch and turn on Agents in Settings". It never
    starts the app or opens a show.
- **Connecting by URL is a second switch, off by default**: "Also allow connections by URL", for
  clients that can only connect that way. It serves Streamable HTTP (the MCP spec's transport
  over web requests) at `http://127.0.0.1:6272/mcp`.
  - The port is fixed, as Figma's `3845` is, so a client is set up once. It is editable. If it
    is taken, the server doesn't move on its own; the setting says "Port … is in use".
  - Every request must carry a token, 256 random bits, as `Authorization: Bearer <token>`. It
    is **kept until the person presses New token** (#1501 suggested a per-session token):
    client configs are static files, so a token that changed at every launch would break each
    one. The spec's OAuth flow is optional and built for remote servers, so it isn't used.
  - Web pages can't use it: any request a browser sends across origins is refused.
  - This route is for single-user machines. The setting says so where it is turned on.
- **Not supported:** agents that run on someone else's servers and can only reach a public
  address (ChatGPT's connectors), and tunnels that would give the app one.
- **Protocol.** Both routes speak MCP revision 2026-07-28, the current one, through the
  official TypeScript SDK v2. Clients still on a 2025 revision are served too.
- **No sessions.** Revision 2026-07-28 removed them: every request stands alone, and the server
  remembers nothing about a caller. Which show an agent has looked at and which undo step it
  made travel as ids in results and arguments (§4, §5), as the spec asks of stateful tools.
- **Client setup.** The setting lists the common clients, each with the shortest way in: a
  one-click install where the client has one (Cursor's install link, VS Code's
  `vscode:mcp/install` link, an `.mcpb` bundle for Claude Desktop), otherwise a command to
  copy. A one-click route goes through the client's own install dialog, which shows the person
  what is being added. The app doesn't edit other apps' config files, though JetBrains and
  Unity do.
- **Who is calling.** A call's actor is shown by the name the client reports ("Claude
  Desktop"). A client that sends none is "An agent". The name is self-reported and only for
  showing; it grants nothing. Names that could pass for the person or the app ("You",
  "OpenMarch" and their translations) are shown as "An agent", and everything an agent causes
  on screen (a history row, a prompt) carries an agent mark that doesn't come from the name.
- **What the person sees.** While agents are calling, the app shows which agent is at work,
  with a way to turn the server off. Where and how is #1504's work.
- **Agent history** (owner, 2026-12-07). The person can always tell an agent's changes from their
  own:
  - **Undo and Redo name the step and who made it**: "Undo Color brass red · Claude Desktop" in
    the Edit menu, the palette and the undo toast. The person's own steps show their label alone.
  - **A list of recent steps.** It opens from the agent indicator, which stays while the show
    has any agent steps, not only while an agent is calling, and from the Edit menu. It lists the
    show's steps, newest first: each step's label, who made it (the agent's name or "You") and
    when. Selecting a row goes to the page that step changed. It reads the same in-memory record
    as §5, which keeps each step's page from the command's result, so it covers the steps since
    the show opened and is gone when it closes; keeping it in the show file is a later decision.
  - Built in #1504, once #1502 records the actor and label. Today's history has neither.

### 3. One registry command per agent tool

- An agent **write** tool is a registry command flagged **for agents**. Keys, the palette and
  agents run the same code. Only flagged commands are listed, and a command is flagged only once
  it has typed parameters, returns a result, runs headless and has tests (#1503). There is no
  generic "run commands", script, SQL or action-by-name tool.
- **Three kinds of tool sit outside the registry**, and only these (two more kinds since the
  amendment of 2026-12-10, and `get_selection` became `get_context`): the read tools (show
  summary, marchers and sections, positions on a page, props, uniforms, the person's current
  selection), `render_page_preview`, and `undo_my_last_change` (§5). They live in the same
  renderer layer. Read tools and the preview never open a history step. The selection read tool
  is an addition to #1504's list.
- **A headless command layer is the execution contract.** A flagged command is a function that
  takes typed parameters and returns a typed result. The app's own handlers may call it.
  Wrapping today's `runAction` dispatch or a mounted handler is not allowed. This depends on
  #376 (selection, page, playing and history focus moved out of React), the spike's second
  finding, which #1503 and #1504 need first.
- The tool list is built from the registry and is the same for the whole run of the app,
  whatever the mode, the open show or the caller. Each tool has a snake_case name, a title, a
  description that says when it is Expert-only, input and output schemas, and the spec's
  behavior hints (read-only, destructive, idempotent).
- **The app doesn't ask before an agent's edit, deletes included** (owner, 2026-12-07; amended
  2026-12-13 below for removals). This is the
  rule until #612's proposal flow is designed. Clients may ask the person first, and the hints help
  them choose when, but a client must treat hints as untrusted. The real safety net is that every
  edit is one undoable step (§5) and that a tool can touch only the open show, or a new show where
  the person picks (§7).
- **No implicit selection.** #1503 makes the selection a parameter's default. That default
  applies on the person's surfaces only. An agent's tool takes the ids as a required parameter;
  an agent that wants "what I've selected" reads it with the selection tool first. So a person
  changing the selection while an agent works can't redirect a call already made.
- **Parameters are checked before anything runs.** Unknown parameters, wrong types and ids that
  don't exist in the open show are refused with `invalid_params` or `not_found`, naming the
  parameter.

### 4. How a call runs

1. Main checks the size of the request (1 MB) and, on the URL route, the token and headers. On
   the socket route the folder's and pipe's permissions are the check: only the current user
   can connect.
2. Main queues the call. Calls from all clients run one at a time, in order. The queue has a
   limit; a call over it, or one that can't start within 30 s, is refused with `busy`.
3. Main sends it to the editor window over **one IPC channel pair**, `agents:call` (main to
   renderer, `{ callId, tool, args, client }`) and `agents:result` (renderer to main), in ADR
   0003's style, with `agents:cancel` to stop one. Main accepts results only from the editor
   window, and the renderer runs only names in its for-agents list. If the window reloads or
   closes, calls end with `app_closed` until it has loaded again.
4. The renderer checks, in order: a show is open (`no_show_open`, skipped for `create_show`,
   which also works with none open); the call names the show that is open (`show_changed`,
   below; `create_show` names it too when one is open, since it will close it); the mode allows
   it (`expert_only`); the command is available now (for example `playing`, or `read_only_view`
   in Preview); the parameters are valid. A tool that waits for the person (§7) runs these
   checks again when the person answers, before it takes the lock.
5. A write tool that edits the open show runs as **one `transactionWithHistory`**: one atomic
   step. (`create_show` makes a file instead and no undo step; §7.) It either commits whole
   or leaves nothing applied. A command builds its step from `*InTransaction` bodies and never
   calls another command or opens a second transaction inside the first. The person's own edits
   land between agent steps, never inside one, because they wait on the same lock.
6. After the commit, the renderer awaits the query invalidations the write needs, so the next read
   sees the change. Then the tool's validators run, reading only.
7. **The commit decides the result.** Anything that fails before or during the commit is a refusal
   and nothing was written. Once the commit has happened the result is `ok: true`, whatever
   fails afterwards; that failure becomes a `check_failed` warning and is logged. An agent is
   never told a write failed when it was applied.

**If the client hangs up.** The spec treats a disconnect as cancelling the call, and the client
sends the call again. So a call that hasn't committed is stopped: a queued call is dropped, a
running write is rolled back, and the app's prompt for the person (§7) closes. A disconnect in
the instant after the commit can't be taken back; the step is applied and the app shows it like
any other. Clients on a 2025 revision were told a disconnect isn't a cancel; treating it as one
anyway is deliberate, because a write that might or might not have happened is worse than a
retry.

**Which show.** Each time a show is opened the app gives it a random id, kept in memory. Every
result carries it (§6). Every write tool, and undo, takes it as a required `show` parameter. If
it isn't the id of the show now open, the call is refused with `show_changed`, naming the show
now open but not giving its id; the show summary gives the new id. The id lives in the
renderer, so a window reload also changes it. So an agent can't write into a show the person
switched to without first looking at it.

**Mode.** Agents follow the app's Basic/Expert mode at the moment of the call. Expert-only tools
stay listed and are refused in Basic with `expert_only` and the reason. Agents can't change the
mode.

### 5. Undo: one shared history that records who made each step

#612's undo model holds with two changes: the unit is one tool call, not one request (#357), and
the person may edit between an agent's calls; the agent's next undo is then refused.

- There is **one history**. Each step records its **actor** (the person, an agent by its client
  name, later the assistant) and a **label** ("Add 12 Trumpets"). Each agent tool call is exactly
  one step. Read tools make none.
- **⌘Z undoes the newest step, whoever made it.** The person's undo and redo are unchanged.
- **An agent may only undo its own newest step.** Each write result carries a `step` id: random,
  unguessable, and given only to the caller that made the step. `undo_my_last_change` takes that id
  and succeeds only if it names the newest step still applied, the top of the undo stack. Otherwise
  it is refused, first match wins: `unknown_step` when the id was never issued or no longer exists
  (retired by a new edit after an undo, dropped off the end of the history, or from a show since
  closed); `already_undone` when the person has undone it; `not_newest_step` ("The last change
  wasn't made by you") when a later step sits above it. If the person redoes the step, it is the
  newest again and the agent may undo it. A step the person made has no id an agent can get. There's
  no agent redo; an agent that wants a change back runs the tool again.
- **Actor, label, page and step id are kept in memory**, in the renderer, one entry per step. The
  history renumbers a step's group as it moves: an undo moves it to the redo side under a new
  number, a redo moves it back on top, and a new edit after an undo reuses the number. The entry
  moves with the group each time (or #1502 reuses the history's existing undo-entry token,
  `getLatestUndoEntryToken`). A new edit after an undo drops the redo groups and their entries; a
  step pushed off the end of the history (its group limit, 500 by default) drops its entry. A window
  reload drops them all. Nothing is written to the show file, so this needs no schema or
  file-version change. They are dropped when the show closes; steps from before a reopen count as
  the person's.
- Batching after the fact (`flattenUndoGroupsAbove`) is not used for agent calls.

The Keep / Discard proposal flow in #612 is a later design pass. #1503 leaves room for it: a
command can compute its result without writing it (a dry run).

### 6. Results and refusals

Every call returns an MCP tool result with `structuredContent`, matching the tool's output
schema, and the same JSON as text, as the spec asks for clients that only read text. A refusal
sets `isError: true`; it is still a tool result, not a JSON-RPC error, so the agent's model sees
the reason and can correct itself. That includes bad parameters. JSON-RPC errors are kept for
protocol faults (an unknown tool, a malformed request). `render_page_preview` returns a PNG, at
most 1600 px on its long side, beside the JSON.

```jsonc
// Success
{
    "ok": true,
    "summary": "Added 12 Trumpets, T13 to T24.",
    "changed": { "marchers": [41, 42, 43] },
    "warnings": [
        { "code": "overlapping_marchers", "message": "T14 and T15 stand on the same spot.", "ids": [42, 43] }
    ],
    "step": "st_5fK2…",
    "show": { "id": "sh_9c41…", "name": "Fall 2027" }
}

// Refusal
{
    "ok": false,
    "code": "expert_only",
    "reason": "Splitting a move is only in Expert mode. Ask the person to switch to Expert in Settings.",
    "show": { "name": "Fall 2027" }
}
```

- **One shape.** The output schema is one object with `ok` telling success from refusal.
  `changed` lists the ids the step created or changed, by kind, so the agent doesn't have to
  read everything again. `step` is only on write results. A refusal names the open show but
  never carries its id, so an agent can't retry `show_changed` blindly.
- **JSON-safe only.** Results contain plain objects, arrays, strings, finite numbers, booleans and
  `null`: no `Set`, `Map`, `Date` (dates are ISO strings), `undefined`, `NaN` or `BigInt`. The
  spike's `Set`s turned into `{}` silently. The renderer checks every result against this rule
  and the output schema before sending it.
- **A failed check never hides a write.** If a result fails that check before anything was
  written, the call is refused with `internal_error`. After a commit, the agent gets
  `ok: true` with only `summary`, `step` and `show`, plus a `check_failed` warning.
- **Coded refusals.** `code` is a stable snake_case string an agent can act on. `reason` is one
  plain sentence in the app's language, written to be passed on to the person, and says what
  would make the call work. Tools may add their own codes in their issue.
- **Text the person wrote stays in data fields.** Marcher names, notes and file names go in
  `changed`, in read results and in warning ids, not into the `summary` and `reason`
  sentences, so show text reads to a model as data and not as the app speaking.
- **No raw errors.** An unexpected exception becomes `internal_error` with a generic reason. Its
  message and stack go to the app log (and to Sentry when the person allows error reports), never
  to the agent: they can hold SQL, file paths or show data.
- **Warnings** come from validators after each write: out of bounds, overlapping marchers, a
  section with no uniform, and so on (#1505). Each has a `code`, a `message` and the ids involved.
  They never fail the call.

### 7. What a tool may touch

- **The open show, through its command's own code**: the same code a person's click runs, and
  nothing else.
- **No other file access.** The only files a tool reads are an import's input, in the two ways
  below. The only file a tool writes is a new show, in a place the person picks (below). Export
  tools, when they come, also write only to a place the person picks in a Save dialog.
- **The person is asked first, in the app.** A native Open or Save dialog can't be closed by the
  app once it is up, and it blocks the window. So a tool that needs the person shows an in-app
  prompt first, with the agent mark and name: "“Claude Desktop” wants an image for the field
  background", with **Choose file…** and **Decline**. Only the person's click opens the native
  dialog. The app can close its own prompt: when the call is cancelled, or after two minutes
  with no answer, it closes and the call returns `cancelled`. The two minutes are the app's own
  backstop (owner, 2026-12-07); most clients stop waiting sooner, which closes the prompt at
  once. If the call ends while the native dialog is already
  open, the person's answer is thrown away and nothing is written. One agent prompt at a time:
  another gets `busy`. After **Decline**, agent prompts are refused for a minute (`declined`), so
  an agent can't keep a prompt in front of the person. The wait is outside the queue, so other
  calls and the person's own edits go on.
- **A new show.** The owner decided on 2026-12-07 that an agent may create a new show, with the
  person picking where it goes. `create_show` takes the show's name and setup (field, for a
  start) and the open show's id when one is open.
  - **The person is asked before the open show closes** (owner, 2026-12-07). When a show is
    open, the in-app prompt says so: "“Claude Desktop” wants to make a new show. Your open show,
    “Fall 2027”, will be saved and closed." with **Choose where to save…** and **Decline**. With
    no show open it asks only where to save. Nothing closes unless the person goes on.
  - After the prompt, the Save dialog opens in the app's usual folder for shows with the agent's
    name filled in, which the person can change (owner, 2026-12-07). The name is used only as a bare
    file name: it goes through the new-show wizard's file-name cleaning (`sanitizeNewShowFilename`),
    loses leading dots and any folder part, is capped in length and ends in `.dots`. The open show's
    own file and any working copy are refused as the target (`path_not_allowed`), because creating a
    show deletes a file already at its path. The tool follows the new-show wizard: the show is made
    as a draft opened without reloading the window, the setup is applied, and it is saved where the
    person picked. A reload would end the call before it could return. Then the open show, if any,
    is published (ADR 0018) and closed, and the new show is the open one. The result carries the new
    show's id. It makes no undo step and returns no `step`. Built in #1505.
- **Imports** (a background image, later a 3D model) get their file in one of two ways:
  - **The person picks it**, after the in-app prompt above. The call returns `cancelled` if the
    person declines or cancels the dialog, or two minutes pass.
  - **A path in a folder the person allowed.** The Agents setting has a list of folders agents may
    read from, empty by default. A path is accepted only if, after resolving symlinks and
    `..`, it lies inside one of them and is a file type the import takes. Anything else is
    `path_not_allowed`. The file is read once into memory, at most 10 MB (`file_too_large`).
- **No network.** No tool fetches a URL.
- **No shell, no code.** Nothing a tool receives is run as code, SQL or a shell command.
- **Not the app's settings.** Agents can't turn the server off or on, change the token, the allowed
  folders, the mode, privacy or any other app setting. Apart from `create_show`, they don't open,
  close, save or switch show files; the person opens the show they want the agent to work on.

**Calls made under the owner's "use best practice" (2026-12-06).** The owner left these to MCP
practice rather than deciding them: the URL route's token is kept until **New token**, not
made per session as #1501 suggested; the Agents switch survives restarts; allowed folders ship
with the first tools; ChatGPT, which #1501 names as an example agent, isn't supported, because
it can only reach a public address. The owner can reverse any of them at review.

## Consequences

- **The desktop app accepts outside connections** for the first time. By default that is a
  socket only the current user can open. Anything running as that user can connect; such a
  program could already read and change the show file directly.
- **The URL route is weaker and is opt-in.** Another user account on the same machine can take
  the port while OpenMarch isn't listening, collect the token a client sends, and pose as
  OpenMarch to that agent. The token also sits in client config files until the person presses
  New token. It is meant for single-user machines.
- **A confused or misled agent can only damage the open show, one undoable step at a time**, or
  make a new show, which needs the person to pick its place. A runaway agent can still push the
  person's older steps off the end of the history (500 steps by default). A
  show's text (marcher names, notes) reaches the agent's model and could carry instructions, so
  the limit of what tools can touch (§7) is the real safety boundary, not the agent's judgment.
  The working copy (ADR 0018) publishes edits to the show's folder within about 15 s, so undo, not
  closing without saving, is how a person takes back an agent's edits.
- **OpenMarch's limits stop at OpenMarch.** Text in a show file someone else shared could steer
  an agent that also holds other tools (a shell, files, mail). Nothing in this app can contain
  that. The setting says so.
- **Agents carry two ids.** With no sessions, a model passes `show` on every write and `step` to
  undo. In return, an app restart or a reconnect loses nothing the server was remembering.
- **A dropped connection usually costs a retry, not a duplicate.** A call cut off before its
  commit leaves nothing applied, so the client's repeat is the only write. A connection lost in
  the instant after a commit can't tell the agent the step happened; the relay answers
  `connection_lost`, whose reason says to read the show before trying again.
- **Show content goes to whichever model the agent uses.** The setting says so where it's turned
  on.
- **The registry grows a contract.** A tool's name, parameters, result shape, hints and refusal
  codes are an outside API once agents use them. Renaming a tool or a code breaks people's agents,
  so it needs a note in the release and, where cheap, an alias for a release.
- **Basic/Expert gating moves into commands.** Expert-only agent tools are listed and refused with
  a reason, instead of being absent, as #1503 requires of flagged commands.
- **New dependency:** the MCP TypeScript SDK in the desktop app's main process. A new protocol
  revision means an SDK upgrade.
- **Calls are one at a time.** An agent can't run two edits in parallel; on this app's scale (one
  person, one show, a few calls a second at most) that costs nothing worth having.

## Verification

Each item lands with the issue that builds it.

- **Off means off (#1504):** with the setting off, the socket doesn't exist and the port is
  closed; with only the first switch on, the port is still closed; turning it off closes open
  connections.
- **Socket route (#1504):** the socket's folder and the socket are owner-only; the relay refuses
  an endpoint the current user doesn't own; in relay mode stdout carries only MCP messages; the
  relay keeps working after an app restart and fails with the "turn on Agents" message when the
  app isn't running.
- **URL route (#1504):** a missing or wrong token gets `401`, and the old token gets `401` after
  New token; the token is the same after an app restart; a request with an `Origin` header, a
  foreign `Host` or an `OPTIONS` preflight is refused, and a page on another origin in
  Electron's own Chromium can't get a reply; `/.well-known/*` is `404`; the server binds to
  `127.0.0.1` only; `connection.json` is created owner-only, and the token appears in no log.
- **Scripted client in CI (#1504):** an MCP client connects over the relay and over the URL, once
  as a 2026-07-28 client and once as a 2025 one, lists tools, reads the show summary and gets a
  page preview. As a 2026-07-28 client it also checks `server/discover`, `resultType` on
  results, `ttlMs` and a private `cacheScope` on `tools/list`, `serverInfo` in result `_meta`,
  a `-32020` error when `Mcp-Method` or `Mcp-Name` doesn't match the body, `400` for an
  unsupported version, and `405` for `GET` and `DELETE`.
- **Cancellation (#1502, #1504):** a call aborted before its commit leaves nothing applied and
  no history step; an abort closes the app's prompt; an answer given in a native dialog after the
  call ended writes nothing; a cancellation sent through the relay stops the call.
- **Prompts (#1504, #1505):** a second agent prompt while one is up gets `busy`; after
  **Decline**, prompts get `declined` for a minute; the show, mode and `playing` are checked
  again after the person answers.
- **Tool list (#1503, #1504):** every tool has a title, both schemas and its hints; every read
  tool is marked read-only and makes no history step; no write tool is.
- **Results (#1503, #1504):** a test runs every tool with valid and invalid parameters and checks
  each result is JSON-safe and matches its output schema, and each refusal has a known code and
  a reason. Bad parameters give `invalid_params`, not the SDK's own error text. A thrown error
  with SQL in its message reaches the client as `internal_error` without it.
- **Commit boundary (#1503):** a validator that throws after the commit, and a result that fails
  its check after the commit, both give `ok: true` with a `check_failed` warning, and the step
  is in the history.
- **History (#1502):** a person's edit made while an agent call waits isn't folded into the agent's
  step; a tool that fails partway leaves nothing applied; `undo_my_last_change` is refused when the
  person edited last (`not_newest_step`), when the person has undone the step (`already_undone`),
  and for an id never issued or retired (`unknown_step`); it succeeds when the agent's step is the
  newest, and again after the person redoes it; a new edit after an undo retires the undone step's
  id; read tools make no step. The desktop history tests pass.
- **Agent history (#1504):** after an agent step, Undo reads "Undo <label> · <agent>"; after the
  person's step, the label alone; the list shows both, newest first, with the right actor, and
  follows undo and redo; a client named "You" shows as "An agent"; the list opens after the agent
  has disconnected.
- **Mode and show (#1503, #1504):** an Expert-only tool is refused in Basic with `expert_only`; a
  write that names a show no longer open is refused with `show_changed`, and works with the id
  from a fresh show summary.
- **Queue (#1504):** a call over the queue limit gets `busy`; a prompt waiting for the person
  doesn't hold up other calls; after a window reload, calls get `app_closed` until the window is
  back.
- **New show (#1505):** `create_show` works with no show open and with one, and needs the open
  show's id when there is one; with a show open, the prompt names it and says it will be saved
  and closed; declining or cancelling leaves the open show open and writes nothing; saving
  publishes and closes the open show, opens the new one without a window reload
  and returns its id; a later write with the old show's id is refused with `show_changed`;
  picking an existing file asks the dialog's replace question; picking the open show's own file
  is refused; a name with a folder part, a UNC path or `..` is reduced to a bare file name in
  the dialog's usual folder.
- **Imports (#1505):** a path outside the allowed folders, a symlink that escapes one, `..`, a
  folder that only shares a name prefix with an allowed one, and a relative path are refused
  with `path_not_allowed`; UNC and device paths are refused before any file system call; a file
  swapped for a symlink after the check is refused; an oversized file gets `file_too_large`.
- **End to end (#1505):** from an external agent, "set up a 60-member show on an NCAA field with
  brass in red" works start to finish, each step one named undo step.

## Implementation notes

Part of the decision, for #1504 and #1505. One line each where possible.

**Socket and relay**

- The socket lives in an `agents` folder in the app's user data, created with mode `0700`. On
  Windows it is a named pipe with an owner-only DACL and `PIPE_REJECT_REMOTE_CLIENTS`. Node's
  `net` module can't set either (it offers only `readableAll` and `writableAll`, and a pipe
  without its own descriptor lets Everyone read), so on Windows the pipe is created through the
  Win32 API (a native module or FFI call to `CreateNamedPipe` with a descriptor for the logon
  user and `FILE_FLAG_FIRST_PIPE_INSTANCE`). The pipe's name includes the user's SID. If another
  account already holds the name, the app doesn't start the route and the setting says why.
  Until this exists, Windows doesn't offer the socket route; the URL switch stays opt-in with its
  warning and never becomes the default. The relay checks the pipe's server process belongs to
  the same user (`GetNamedPipeServerProcessId`) before sending anything; on macOS and Linux it
  checks the socket's owner.
- The socket carries the spec's stdio framing (one JSON-RPC message per line), which the spec
  recommends for custom transports over a byte stream.
- `--mcp-stdio` is checked at the very top of main, before `app.requestSingleInstanceLock()`
  and before any window, GPU or Dock setup. All console output
  goes to stderr before other imports run. Stdout carries only MCP messages.
- The relay exits when stdin closes. If the socket drops, it reconnects. A request not yet
  written to the socket is sent on the new connection; one already written is answered with
  `connection_lost`, because the relay can't know whether it committed.
- On stdio a client cancels with `notifications/cancelled`; the relay passes it on, and a
  closed relay connection cancels its calls.
- 2025-era clients send their name only at `initialize`, so the name is remembered per relay
  connection. On the URL route the fallback is `User-Agent`.
- The setting writes the command with the right path per package: `$APPIMAGE` for the AppImage
  (not the path inside `/tmp/.mount_*`), `/snap/bin/<name>` for the snap. The snap's default
  permissions lack `network-bind`, so the URL route may not work there; the socket does.
- If #1504 finds the Electron binary can't be a clean stdio process on some system, the
  fallback is a small bundled Node relay with the same behavior.
- The `.mcpb` bundle (Claude Desktop, macOS and Windows) holds either that small Node relay or
  is built at click time with the real executable path; the manifest spec only shows bundled
  commands.
- No other file is created for agents.

**URL route**

- Built on `@modelcontextprotocol/server` and `@modelcontextprotocol/node`, pinned in
  `apps/desktop/package.json`. `POST` only; `GET` and `DELETE` get `405`. 2025-era clients are
  served by the SDK's stateless legacy mode, its default.
- Binds `127.0.0.1` only: never `0.0.0.0`, `::` or a LAN address. Configs use `127.0.0.1`, not
  `localhost`, which can resolve to `::1`.
- Port 6272 ("MARC" on a phone keypad) is unassigned at IANA and below the ranges operating
  systems hand out for outgoing connections.
- The token is compared in constant time. A missing or wrong token gets a bare `401`.
  `/.well-known/*` gets `404`, because some clients start an OAuth login after a `401`; the
  setting explains that "needs login" in a client means a wrong token. The setting shows the
  token with Copy and **New token** buttons.
- A request with any `Origin` header gets `403`. Browsers send `Origin` on every cross-origin
  request; MCP clients outside a browser don't. The SDK's `localhostOriginValidation` isn't
  used: it lets `localhost` pages through.
- A request whose `Host` isn't `127.0.0.1:<port>` or `localhost:<port>` is refused. This stops
  DNS rebinding, where a web page points its own domain name at `127.0.0.1` to reach a local
  server. The check is the app's own: the SDK's compares the name only and allows `[::1]`.
  It is also why tunnels don't work.
- `OPTIONS` gets `403` and no response carries CORS headers.
- The token and the `Origin` check each keep web pages out on their own; the `Host` check only
  covers rebinding.
- `connection.json` (port, token, app version, process id) is in the `agents` folder. Each write,
  including New token's, creates a temp file with the exclusive flag `wx` and mode `0o600` (on
  Windows with an explicit owner-only DACL, as Jupyter writes its runtime files), verifies it and
  renames it into place. The URL route refuses to start if any step fails. It is where the token is
  kept; the token isn't claimed to be encrypted at rest.
- The token, `Authorization` headers and `connection.json` are never logged. The relay never
  prints the token.

**Tools and results**

- Tools are registered with the SDK's low-level request handlers. The generated input schema
  (JSON Schema 2020-12) is advertised, but the renderer validates, so bad parameters get the
  coded `invalid_params` refusal and not the SDK's text-only error. Every handler is wrapped so
  no thrown `error.message` reaches a client.
- The output schema has an object at its root. Refusals carry `structuredContent` too.
- Hints, set from the registry and not by hand: read tools and the preview are
  `readOnlyHint: true`; write tools are `readOnlyHint: false`, with `destructiveHint: false`
  when they only add and `true` when they overwrite or delete, and `idempotentHint: true` where
  a repeat changes nothing (configure the field). Every tool is `openWorldHint: false`.
- The server never sends `tools/list_changed` and never returns an `input_required` result
  (no elicitation, and none of the deprecated sampling or roots).
- Refusal codes: `no_show_open`, `show_changed`, `expert_only`, `read_only_view`, `playing`,
  `invalid_params`, `not_found`, `unknown_step`, `already_undone`, `not_newest_step`,
  `busy`, `cancelled`, `declined`, `path_not_allowed`, `file_too_large`, `unsupported_file`,
  `app_closed`, `connection_lost` (from the relay) and `internal_error`. Warning code:
  `check_failed`.
- The client's name is trimmed to 40 characters, with control, bidi and zero-width characters
  removed. On macOS the agent's name goes in a dialog's `message`, since a sheet may not show its
  `title`.

**Calls**

- The SDK's abort signal (`ctx.mcpReq.signal`) is passed to the renderer as `agents:cancel`.
  The renderer checks it as the last step inside the `transactionWithHistory` callback, and
  between the command's own steps; an abort throws there, and the throw rolls the transaction
  back, as any failed edit does today.
- The preload exposes `onAgentCall(callback)` and `onAgentCancel(callback)`, each returning an
  unsubscribe function, and `sendAgentResult(result)`. The renderer registers again each time
  it loads.
- A tool waiting for the person takes the lock only for its own transaction. While it waits,
  the server sends `notifications/progress` to clients that asked for progress. Many clients
  give up on a call after 60 s whatever progress says (the TypeScript SDK's default request
  timeout), so the client's timeout may end the call before the person answers; the prompt
  closes, or the dialog's answer is thrown away, nothing is written, and the agent can ask
  again. The spec's Tasks
  extension, which lets a call outlive one request, is the better fit once clients support it;
  #1504 checks the clients it targets and may use it.
- The queue holds at most 20 waiting calls.

**Import paths**

- Refused before any file system call: UNC paths, `\\?\` and `\\.\` device paths, alternate
  data streams and relative paths. Resolving an SMB path would send the person's Windows
  credentials to the server it names.
- Containment is tested with `path.relative`, never a string prefix, and without regard to case
  on Windows. Both mistakes were real bugs in the reference filesystem server (CVE-2025-53110,
  CVE-2025-53109).
- The file is opened once. `fstat` on the open handle must say it is a regular file and the
  same file that was checked (device and inode). So swapping the file or a symlink after the
  check changes nothing.
- Allowed folders are stored with the app's settings.
- A tool doesn't take a file's bytes inline: a model can't write out megabytes of base64. The
  built-in assistant will hand over bytes in-process.

## Amendment 2026-12-10: what agents know, and how the tool list grows

Owner decision, 2026-12-10 (fork #1600, part of #357). The owner asked whether agents could simply
run every action in the action registry. A design council compared three routes: running actions
by name with the context passed in, typed tools grouped by kind of task, and a scripting API. The
owner chose typed tools. Running actions by name stays out (§3): action handlers read the
selection and page off the screen mid-update, can't be awaited, follow which way the field is
turned on screen, and report failures only as toasts.

### What changes

- **§3, kinds of tool outside the registry.** Two kinds join the read tools, the preview and
  `undo_my_last_change`:
  - **Context and history reads.** `get_context` replaces `get_selection`. It returns:
    - the selected marchers and props, and the selected page;
    - the time selection (Home, a range of beats or nothing), with the pages and counts it covers;
    - the playhead as page and count, and any isolated move;
    - the mode, playing and Preview;
    - a **context token**.

    `get_recent_changes` lists the newest undo steps from anyone, with what each changed.
    `describe_step` describes one of the agent's own steps and says whether
    `undo_my_last_change` can still take it back. None of them opens a history step. Only an
    agent's own write result carries a step id; the person's steps never get one.

  - **View tools (phase 2).** `set_view`, `select` and `go_to` change what the person sees. They
    work only on an allowlist of view preferences: labels, facing arrows, figures, field turn,
    venue, lanes, zoom. App settings (server, folders, mode, privacy and the rest of Settings)
    stay off limits. A view tool makes no undo step, returns the previous values so the agent can
    restore them, and is refused while playing.

- **§3, "No implicit selection".** A tool may take the context token instead of ids, to mean "the
  selection and time selection I read". The token always means that frozen copy, never the live
  selection. When the person has changed their selection, time selection or isolated move since,
  the call is refused with `context_changed` and shown the new context. Tokens live in memory in
  the renderer and are forgotten when a show opens or closes.
- **§4, the show's revision** (owner, 2026-12-10). Every result carries `show.revision`, a number
  that goes up with every change that can be undone, and with every undo and redo, from anyone.
  Playback, the selection, view changes and writes outside the history don't move it. Every write
  tool takes an optional `expect_revision`. When the show has changed since that revision, the
  call is refused with `stale_revision` before it runs, nothing changes, and the agent reads
  again. This is the check code editors and agents use: save only if the file hasn't changed
  since it was read. The app doesn't add names to the person's own edits for agents: an agent
  doesn't need them named, only to know its read is stale. (`get_recent_changes` still lists them,
  with their counts.)
  - A write's revision is the one its own step committed as, taken inside the history lock, so a
    change that lands after it isn't counted as seen. A refusal carries no revision, so a stale
    write reads again rather than retrying with a number copied from the refusal.
  - The check is coarse on purpose: any change counts, wherever it was. Checking only what an edit
    touches can come later if refusals get in the way.
  - It runs just before the tool, so an edit that lands in that moment isn't caught.
  - A read's revision is taken before it reads, so an edit mid-read makes it stale, never fresh.
- **§3, one command per tool.** A command may be generated from a table, as long as it is typed,
  headless and tested. Examples: one move, align and mirror command with a list of operations, or
  one view-settings allowlist.
- **§6, results.** A successful agent write carries `report` beside `step`: rows added, changed and
  removed in each table of the show file, read from the step's undo history. The counts are close,
  not exact: a row added and then changed in the same step counts as added while the step is
  applied, and as added and changed once it is undone.
- **Edits over time take one `when` parameter** (phase 1 onward): one page, a list of pages, counts
  inside one page, beats (Expert only), or the context token's time selection. The app turns it
  into its usual edit target. The person's timeline never moves.
- **Several edits as one undo step (phase 3).** One `edit_show` tool may run a list of flagged
  commands inside one transaction from the start. Steps are never flattened after the fact. Every
  command written from now on runs inside the transaction it is handed and reads through it, so
  `edit_show` is a thin wrapper. The ban on action-by-name, wrapping `runAction`, SQL and free
  scripts stays.

### Phases

1. `get_context` with its token; `report` on every agent write; `get_recent_changes` and
   `describe_step`. Then: `create_pages` (append, or split a page at a count); `swap_marchers` and
   later edits take `when`; field edits on `configure_field`.
2. `transform_performers` (move with `toward` and `steps`, align, distribute, mirror, copy from a
   page); `set_view`, `select` and `go_to`; `run_checks`; `place_shape` (circle and box first);
   `set_cue`.
3. `edit_show`, and a dry run with Keep or Discard (#612).

### Verification

- The pure tests cover:
  - the time selection's pages and counts;
  - the playhead's page and count;
  - the change report for undo and redo statements;
  - context tokens (same, changed, unknown).
- The agent-call tests cover:
  - an agent write's `report`;
  - `describe_step` before and after the person's later edit and both undos;
  - `get_recent_changes` listing the person's step with no step id;
  - a write naming the current revision runs, one naming a stale revision is refused and writes
    nothing, and a wrong type is `invalid_params`.

## Amendment 2026-12-11: everything an agent can reach, and how

Owner decisions, 2026-12-11, and the plan of a design council. Its papers are kept outside the
repository; this records what was decided.

### Scope (owner)

Agents reach essentially everything the app does: show edits, app settings, checking for updates,
playback and exports.

- **Off limits:** the AI agents settings (an agent can't widen its own access), privacy and
  analytics choices, the Discord status show name, the show's mobile production link, and the
  translation tool keys.
- **The person confirms:**
  - uploading to OpenMarch Mobile, which publishes to every performer's phone;
  - removing unused assets, which can't be undone;
  - opening, creating, closing and saving a copy of a show;
  - imports;
  - installing an update and quitting.

  File-writing exports open the app's own dialog with the agent's options filled in, and the
  person picks where the file goes.

- **Pointer and keyboard gestures get typed equivalents:** points for a drawn path, ids for the
  lasso or picking by hand, a tempo for tap tempo, a speed for hold-to-change-speed.

This replaces §4's "agents can't change the mode" and §7's "not the app's settings", as follows.

### Decisions

1. **About 40 tools.** A tool is split wherever its MCP hints, its permission class (silent edit,
   waits for the person, view only), its undo behavior or its parameter shape differ. An `op`
   enum is used only when every op takes the same parameters. A CI test caps the size of
   `tools/list`.
2. **Typed ids at the agent boundary.** Agents see `m_41` for a marcher or prop and `pg_31` for a
   page, in every read and every result, and give ids the same way. Inside the app they stay
   integers. One codec (`src/agents/agentIds.ts`, `agentResults.ts`) decodes on the way in and
   encodes on the way out. A bare number where an id belongs is refused with `invalid_params`
   and `expected`, so a page number can't be taken for a page id.
3. **The shared rules go in the server's `instructions`**, sent once, instead of in every tool's
   description. Tool descriptions are English whatever the app's language, because a model reads
   them; titles stay in the person's language.
4. **Refusals** name the parameter by its full path (`when.page`, `marchers.1`) and say what it
   takes (`expected`). A missing id says which kind of id it takes, never "a number".
   `context_changed` carries the person's new context (`current`). Suggested fixes in refusals
   wait until a tool needs them.
5. **Writes echo their `target`:** the page, or the beats they acted on.
6. **Schemas say what agents must give.** A parameter the person's surfaces fill in from the
   timeline but an agent must give is required in the agent's schema and checked before the
   command runs (`ForAgents.required`).
7. **`expertOnly` may depend on the parameters.**
8. **One step per command is enforced.** A second transaction in one command throws in tests, and
   `runCommand` rethrows it instead of turning it into a result.
9. **Commands read positions through their own transaction**, so several can later run as one
   undo step (`edit_show`). This lands with the first position commands.
10. **Settings.** A closed registry behind `list_settings` and `set_settings`. Main checks the
    allowlist on its own channel for agent writes. The two editor writers of protected keys get
    single-purpose channels: turning agents off, and analytics consent.
11. **Person requests.** A tool that needs the person (`requiresPerson`) never waits inside the
    call queue, where it would hold up every other agent call:
    - It returns at once with `status: "waiting_for_person"` and a `request_id`. `wait_for_request`
      waits up to about 30 seconds outside the queue, and `cancel_request` withdraws the request.
    - The person sees a request card on the agent indicator. Only a trusted click acts on it, after
      a 400 ms guard against a click already under way. A declined request starts a short
      cooldown, and the app checks again after the click that the request still applies.
    - Request limits go by who main says is asking, not the name the agent reports: each socket
      connection is one requester, and the URL route (no connection, one shared token) is one.
      The decline cooldown and the cap on concurrent `wait_for_request` calls go by it, and the
      app shows at most 5 cards a minute in all (fork #1654).
    - Basic/Expert goes this way, so `expert_only` keeps its meaning. Working-copy saves go this
      way too, so an agent can't turn off the copies that survive a crash.
    - This replaces §7's prompt that held the call for up to two minutes.
12. **Selection.** Showing marchers on the field highlights them by default. Changing the person's
    selection is a separate mode: refused while playing or mid-drag, returns the previous
    selection and a fresh context token, and can be reverted.
13. **Changes with no undo step** (settings, view, playback, selection) are listed in a Revert
    drawer on the agent indicator.
14. **Converting actions.** The person's handlers call the same commands through
    `runCommand(…, { surface: "person" })`. UI side effects stay in the handler. Each rewired
    action has a parity test: the same change report and the same app stores after the person's
    path and the command.

### Verification

- `src/agents/__test__/agentIds.test.ts` covers:
  - decoding through arrays and unions;
  - refusing bare numbers and the wrong kind by full path;
  - the agent schema's string ids;
  - encoding results;
  - the server instructions.
- `src/commands/__test__/runCommand.test.ts` covers nested paths, `expected` and parameter-based
  Expert-only.
- `src/commands/__test__/swapMarchers.test.ts` covers `target` and `context_changed`'s `current`.
- `src/agents/__test__/runAgentCall.test.ts` covers bare numbers refused where a page id belongs.

## Amendment 2026-12-13: removing data needs the person's confirmation

Owner decision, 2026-12-13 (fork #1505, part of #357). Removing data an agent didn't just add
requires the person's explicit confirmation on the destructive request card (2026-12-11 amendment,
decision 11), and agents must have no silent route around it. This replaces §3's 2026-12-07 "deletes
included" rule for removing performers, props, front ensemble equipment, and replacing an existing
pit preset.

- **`remove_marchers` and `remove_props`** always open a destructive request card listing every
  performer or item that would be removed, and refuse on approval and inside the write transaction
  if the listed set or any item's identifying details changed while the card was open.
- **`apply_pit_preset`** stays a direct undoable edit on a first apply that only adds equipment and
  performers. Whenever applying would remove or replace anything (previous preset equipment,
  including renamed, moved, unlocked or cued items, or leftover pit players under
  `add_performers`), it opens a destructive request card listing every item and performer to remove
  and naming every performer to move, and re-checks inside the write transaction that the exact
  affected set has not changed.
