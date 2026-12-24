# 0024: Shortcuts move between computers as a versioned JSON file

- Status: accepted
- Date: 2026-12-10

## Context

Changed keyboard shortcuts live only in `localStorage`
(`openmarch:shortcutOverrides`, `src/stores/ShortcutOverridesStore.ts`). Moving to a
school computer or to the web editor meant redoing every change by hand. The owner
chose Export… and Import… in Settings › Keyboard shortcuts (fork #1497, epic #1490);
account sync waits until someone asks for it. This adds a file format and two IPC
channels.

## Decision

### The file

- A plain JSON file, `.json`, suggested as `openmarch-shortcuts.json`. Not a custom
  extension: the browser and iPad pickers know `.json`, a person can read it, and
  nothing else of OpenMarch's is JSON a person opens by hand, so there is nothing to
  confuse it with. A `.dots` show file is a different thing with its own extension.
- The shape is `{ "version": 1, "overrides": { [actionId]: string[] } }`, written by
  `serializeShortcutsFile` (`src/shortcuts/shortcutsFile.ts`) with the ids sorted and
  two-space indents. `overrides` holds only actions whose keys differ from their
  defaults, exactly as the store keeps them; an empty list means "no keys".
- Keys are written as the store keeps them, with `$mod` for the primary modifier (⌘ on
  a Mac, Ctrl elsewhere), so a file made on one system works on another. `Control`,
  `Alt`, `Shift` and `Meta` (⌘ on a Mac, Win / Super elsewhere) mean the same physical
  key everywhere.
- `version` is raised only for a change older versions can't read. Other top-level
  fields are ignored, so a later version can add one without raising `version`.

### Reading a file

The file is untrusted input. `parseShortcutsFile(text, os)` parses it with
`JSON.parse` and checks it with zod; nothing in it is run. In order:

1. Text over 1,000,000 UTF-8 bytes (`MAX_SHORTCUTS_FILE_BYTES`, counted as the file
   is on disk, with `TextEncoder`) is refused as not a shortcuts file, without
   parsing. Main and the web page also refuse to read such a file.
2. A leading byte-order mark (some editors, such as Notepad, write one) is dropped.
   Text that isn't JSON is then refused (`notJson`).
3. A whole-number `version` above 1 is refused as from a newer OpenMarch
   (`newerVersion`), whatever the rest looks like.
4. Anything else not of the shape above (no `version`, a version below 1 or not a
   whole number, `overrides` not an object, a value that isn't a list of strings) is
   refused (`wrongShape`).

A refused file changes nothing, and the person is told why in a toast. A readable file
is then sorted, command by command:

- **Renamed commands** (`RENAMED_ACTIONS` in `src/shortcuts/keymap.ts`) move to the new
  id. If the file also has the new id, the new id's keys win, unless every one of them
  was skipped: then the old id's keys are used.
- **Unknown commands** (removed, or from a newer version) are skipped and counted. Only
  ids the app's own action table has (`Object.hasOwn`) are copied, so names like
  `__proto__` or `toString` are unknown commands, not object keys.
- **Keys that aren't keys** (`canonicalBinding` throws), or whose key the shortcut
  recorder can't make (anything but a letter, a digit or a `KeyboardEvent` key or code
  name such as `Space`, `ArrowUp` or `BracketLeft`: `"‮"`, `"$mod+😀"`, `"?"`), are
  skipped and counted. The rest are stored as `canonicalBinding` writes them, each
  once (`["K", "k"]` becomes `["K"]`).
- **Keys this system keeps** for itself (`reservedUse` in `src/shortcuts/reserved.ts`,
  the same check the shortcut editor refuses keys with, fork #1492 / PR #1511) are
  skipped and counted, for the system the file is imported on: ⌘Q is fine in a file
  imported on Windows, where `$mod+Q` is Ctrl+Q, and skipped on a Mac.
- A command whose every key was skipped keeps its defaults, rather than ending up with
  no keys at all. A command the file deliberately left with no keys (`[]`) keeps none.
- The rest goes through `normalizeOverrides`, as saved overrides do on every load, so
  entries equal to the defaults are dropped.
- **Conflicts** inside the imported set (one key on two commands that work in the same
  place) are kept as they are, the same as when they are loaded from storage: the
  keymap's scope order decides which runs, as it did on the computer that exported
  them. The confirm counts them so the person knows: every key the imported set gives
  to more than one command, less those the defaults already share among the same
  commands (a command added to such a key counts).

### Importing

Import replaces every override; it doesn't merge. Before anything changes, a confirm
says how many shortcuts the file sets, how many of the person's own changes it
replaces, and how many commands and keys it will skip and why; the toast after
importing reports the same count. Cancelling changes nothing.

- An empty `overrides` is a valid file: it resets every shortcut to its defaults,
  after a confirm titled "Reset all shortcuts?".
- A file with entries none of which can be used here (unknown commands, skipped keys,
  keys equal to the defaults) gets the same "Reset" confirm, which says so and lists
  what was skipped, instead of calling the file empty.
- When importing would leave every shortcut as it is (`sameOverrides`), no confirm
  shows: a toast says nothing was changed.

### Reading and writing the file

Main only moves text; the renderer writes the file's contents and parses what it reads.

- `shortcuts:saveFile` (`text: string`) shows the native save dialog, parented to the
  window that asked (the Settings window), and writes `text` as UTF-8. It answers
  `{ status: "saved", name }` (a base name, never a path), `"cancelled"`, `"refused"`
  (not a string, or over the byte limit: the renderer isn't trusted to send what the
  preload declares), or `"failed"` with a `reason`: the error's code,
  never its message, which can name a path.
- `shortcuts:openFile` () shows the native open dialog filtered to `.json` and answers
  `{ status: "opened", name, text }`, `"cancelled"`, `"refused"` (not read), or
  `"failed"` with a code. Main opens the file without blocking (so a FIFO can't stall
  it), refuses anything but a regular file, and reads through that one handle at most
  one byte past the limit, so a device such as `/dev/zero` or a file that grows after
  the check can't make it read without end. The text is unchecked.
- The preload exposes them as `window.electron.saveShortcutsFile` and
  `openShortcutsFile`. Channel names, result types and the text check live in
  `src/shortcuts/shortcutsFileProtocol.ts`, which main, the preload, the web page and
  the renderer import. Main's handlers are in `electron/main/shortcutsFile.ts`.
- The web build answers the same channels in the page
  (`web/renderer/shortcutsFile.ts`, registered in `handlers.ts`): a download (the
  share sheet on tablets, as Back up does) and a file input, with the same text check
  and size limit. When the share sheet needs a fresh tap, the page offers one in a
  toast, as Back up does, and answers `"tapAgain"`.

## Consequences

- A person's shortcuts move between computers, systems and the desktop and web apps
  with one file, and a file from an older or newer release either works with the
  differences reported or is refused whole.
- Any renderer code can now ask main to save up to 1,000,000 bytes of text where the person
  chooses, and to read a `.json` file the person picks. Both need the person to choose
  the file in a native dialog; main never writes or reads a path the renderer names.
- A future change to the file that older versions can't read must raise `version`;
  older versions then refuse it with "exported from a newer version".
- A command renamed later must be added to `RENAMED_ACTIONS`, or files that use its old
  id will report it as unknown.

## Verification

- `apps/desktop/src/shortcuts/__test__/shortcutsFile.test.ts`: writing, the round trip
  on every system, renamed and unknown ids (and the old id's fallback), reserved,
  unreadable keys and keys the recorder can't make, duplicates, conflicts, empty files, newer
  versions, malformed and wrongly shaped files, a byte-order mark, size in bytes.
- `apps/desktop/electron/main/__test__/shortcutsFile.test.ts`: main writes and reads
  the file through stand-in dialogs, refuses bad text without a dialog, doesn't read a
  file too large, a directory, a FIFO or `/dev/zero`, and passes back codes, not paths.
- `apps/desktop/web/renderer/__test__/shortcutsFile.test.ts`: the web page's download,
  picker, size refusal and fresh-tap offer.
- `apps/desktop/src/components/launchpage/settings/__test__/ShortcutsFileActions.test.tsx`:
  the confirm's wording for a file with changes, an empty file and a file whose every
  entry is skipped, the no-change toast, the asked and reported counts, nothing changes
  before Import or on Cancel, refusals, and an import reaching another window through
  storage (`syncFromStorage`).
- The browser scenario harness runs the desktop renderer against a restated main, not
  the web build's page handlers, so the web path was checked by hand against
  `pnpm run web:build`: Export… downloads `openmarch-shortcuts.json`, and Import… of
  it in a browser profile with other changes restores the same overrides, which stay
  after a reload. A native-dialog check needs the packaged desktop app.
