# 0003: App menu items run renderer actions over one IPC channel

- Status: accepted. Amended on 2026-11-25 (ticked items) and on 2026-12-11 (menu keys follow
  the user's, and Open and New become registry keys; see the amendments at the end).
- Date: 2026-10-09

## Context

UI-17 (docs/timeline/ui.md) made Space the one Play (looping while Loop is on), Shift+Space play
the page once, C turn looping on and off, and `?` open a list of shortcuts. The research behind it found that menu items showing their
shortcut are how desktop users find these, and the owner asked for them. The app menu lives in
the Electron main process, but every one of these actions is a renderer registered action
(`RegisteredActionsHandler`), which owns playback state.

Electron menu accelerators are normally registered with the system. A registered Space or plain
letter would be taken from text fields, breaking typing. On Linux and Windows,
`registerAccelerator: false` shows an accelerator without registering it. macOS always registers
it.

## Decision

- **One channel, `menu:action`** (main to renderer), carrying the name of a registered action.
  The list of items lives in `apps/desktop/src/global/menuActions.ts`, shared by the main
  process, the preload and the renderer. The renderer runs an action only if it is in that list
  (`isMenuAction`), so the channel can't run arbitrary actions.
- **The preload exposes `onMenuAction(callback)`**, which returns an unsubscribe function, as
  `onNewShowOpen` does.
- **Shortcuts are shown, not registered.** On Linux and Windows the item has its accelerator with
  `registerAccelerator: false`. On macOS the label carries the key instead ("Play / Stop (Space)").
  The renderer's keyboard handler stays the only owner of the keys.
- The items: a **Playback** menu (Play / Stop, Play Page Once, Loop On / Off) and **Help → Keyboard
  Shortcuts**.

## Consequences

- New menu items that run renderer actions are added to `menuActions.ts`, not given new channels.
- The menu's shortcut text is maintained in that list. A unit test checks it against the action
  registry's shortcuts, so a changed key can't leave the menu stale.
- On macOS the shortcut is part of the label rather than right-aligned, so it doesn't look native.
- Actions that only apply in timeline mode do nothing from the menu in page mode, as their keys do.

## Amendment: ticked items (2026-11-25, fork #1332)

The View menu's **Show on field** group (Drill numbers, Equipment icons, Facing, Shape outlines,
Venue) are ticked items. The main process can't read the renderer's settings, so:

- **A second channel, `menu:checked`** (renderer to main), carries `{ [action]: boolean }` for
  those items (`SHOW_ON_FIELD_MENU_ACTIONS`). Main keeps only those actions, as booleans
  (`parseMenuChecked`), and rebuilds the menu when one changes. The preload exposes
  `setMenuChecked(checked)`.
- The renderer sends the actions' own checked state (`useActionHandler`'s `checked`), so the
  tick, the panel's switch and the palette's Show/Hide name always agree.
- Clicking an item still sends `menu:action`; the tick changes when the renderer reports back.

## Amendment: menu keys follow the user's (2026-12-11, fork #1494)

Users can change every registry key in Settings, but the menu showed the keys in `menuActions.ts`,
so after Play moved off Space, Playback › Play / Stop still said Space. Open (⌘O) and New (⌘N)
were native menu items with registered accelerators that main ran, so Settings listed them with no
key and nobody could change them. This amendment changes the Consequences line "The menu's shortcut
text is maintained in that list": the list now holds only each item's default.

### Decision

- **A third channel, `menu:shortcuts`** (renderer to main), carries the binding table,
  `{ [action]: accelerator }`: each menu item's action with its first key as the user has it
  (defaults and overrides together, `getEffectiveBindings`), in Electron's accelerator form, or
  `""` for no key. The renderer converts registry bindings (`$mod+Shift+S`, `ArrowLeft`,
  `Shift+Slash`) to accelerators (`CmdOrCtrl+Shift+S`, `Left`, `Shift+/`); a binding Electron
  can't write is sent as `""` (`shortcuts/menuShortcuts.ts`). The preload exposes
  `setMenuShortcuts(shortcuts)`.
- **Main treats it as untrusted.** `parseMenuShortcuts` takes only a plain object of at most 256
  entries, keeps only the actions in `SHORTCUT_MENU_ACTIONS`, and only values that are `""` or an
  accelerator of known modifiers in order and one known key (`isWellFormedAccelerator`, at most 40
  characters). Main accepts it only from the editor window. The table never chooses which items
  exist, what they run, or a role. It chooses the text and accelerator an item shows and, for Open
  and New alone, the accelerator main registers while the editor window isn't focused
  (`mainFileItem`), so there it picks the key that opens those two dialogs. That is limited to
  those two items and their own actions, to a well-formed accelerator that can't type text
  (`canRegisterAccelerator`), and to times the editor doesn't have the keys.
- **Main shows each item's key from the table, and the item's default until the table arrives.**
  The defaults stay in `menuActions.ts` (`accelerator`), and a test checks them against the
  registry. On macOS the key is still written into the label (`macShortcutText`: "⇧⌘S", "⌥Space",
  "?"); on Windows and Linux it is still `registerAccelerator: false`. The menu is built again
  when the table changes, as for the other channels, and on a language change from the table it
  holds.
- **When the editor sends it:** once when it loads, and after the overrides change, debounced
  (150 ms) so a burst of edits rebuilds the menu once, and not at all if the table is unchanged.
  The Settings window's edits reach the editor's overrides store through the storage event, so
  they update the menu the same way. The web build sends nothing; it has no native menu.
- **Open and New are registry actions on desktop** (`launchLoadFileDialogue`,
  `launchNewFileDialogue`, defaults `$mod+O` and `$mod+N`), listed and changed like any other.
  Their keys work while editing music, and in text fields and over dialogs as the menu's did, as
  long as the key can't type text (the rule below). The web keeps New unbound, since a browser
  keeps Cmd/Ctrl+N. **File › Save Now** follows the table the
  same way (`saveNow`).
- **Who runs Open's and New's keys.** Clicking either item always runs it in main, as before. The
  key is run by exactly one party:
  - **The editor window is focused** (launch page, welcome flow or open show): the editor's
    registry runs the key (`ShowFileActionHandlers`, mounted for the whole window), and the menu
    only shows it, as for the renderer's items.
  - **Any other time** (the Settings or 3D View window in front, which run no registry for these
    actions, or no window at all on macOS): the menu registers the user's key for Open and New, so
    main runs it, as it did for ⌘O and ⌘N before. (With no window at all the item does nothing
    when it runs, by key or by click, as before: opening and creating a show need the editor
    window.) Main follows `browser-window-focus` and
    `browser-window-blur` and builds the menu again when the editor gains or loses focus. A key
    that can type text is never registered, so it works only in the editor window.
  - The renderer's own items and Save Now stay display-only in every state, as before.
- **One rule for a key that can type text** (`keyTypesText` in `menuActions.ts`): a function key,
  or a key with Cmd, the Windows or Super key, or Ctrl, can't; any other key can, and so can Ctrl
  with Alt (and no Cmd or Windows key), which is AltGr on Windows and types characters on many
  layouts. Main uses it to decide what it registers (`canRegisterAccelerator`), and the registry
  uses it for every action's `allowInInputs` and `allowInModals`: those hold only for a key that
  can't type text (`bindingTypesText`), so Open moved onto plain O doesn't open a file each time
  someone types an "o".

### Consequences

- A changed key shows in the menu within a moment of the change, in every window. An action with
  no key, or whose default yielded to a key the user gave another action, shows no key.
- On macOS, Open and New show their key in the label while the editor is focused and as a native
  accelerator otherwise, since a registered accelerator always shows natively.
- Main can't compute keys itself, so from startup until the editor first sends its table the menu
  shows the defaults. Main keeps the last table, so a page reload leaves the user's keys showing.
- New menu items that show an action's key are added to `SHORTCUT_MENU_ACTIONS` with their default
  `accelerator`, and get the user's key with no other change.
- Close (Cmd/Ctrl+W) and Settings (Cmd/Ctrl+,) stay outside the table: main always registers those
  fixed keys, so they work from every window. A key the user gives Settings works as well, and the
  menu keeps showing Cmd/Ctrl+,. Another command given one of the two keys may not get it.

### Known gaps

Registering Open's and New's keys all the time would close these, but on macOS a menu key
equivalent runs before the page sees the key, which is why this ADR keeps the keys display-only
while the editor has them. So while the editor window is focused, Open's and New's keys reach no
handler when:

- the editor page is reloading (every open and close of a show reloads it);
- the error screen (`ErrorBoundary`'s fallback) has replaced the editor;
- docked developer tools have the keyboard;
- an input method is composing text.

Choosing File › Open File or File › Create New works in all of them.

A few editor controls also keep every key press to themselves, such as the Reshuffle seed box and
the shape Groups list, so Open's and New's keys do nothing while one of them has focus.

## Verification

- `apps/desktop/src/components/timeline/__test__/transportShortcuts.test.ts`: every menu action
  exists in `RegisteredActionsEnum` and its accelerator matches the registry's shortcut.
- Manual: in the built app, open the menu (☰), choose Playback → Play / Stop and Help →
  Keyboard Shortcuts, and type a space in a text field to check it still types.
- `src/shortcuts/__test__/menuShortcuts.test.ts`: the binding to accelerator table, and the table
  sent for defaults, an override, a removed key and a yielded default; the debounce.
- `src/global/__test__/menuShortcuts.test.ts`: `parseMenuShortcuts` drops unknown actions,
  malformed accelerators and oversized or non-plain payloads.
- `electron/main/__test__/applicationMenu.test.ts`: the template shows the sent keys, stays
  display-only where it was, and registers Open's and New's keys only when the editor isn't
  focused.
- `src/shortcuts/__test__/showFileKeys.test.tsx`: Cmd/Ctrl+O runs Open once in the editor.
- `e2e/tests/menu-keys.spec.mts` (Electron): a key changed in the Settings window shows in the
  Playback menu; with Settings in front the menu registers Open's key and its click runs Open in
  main; in the editor one press of Open's key opens one dialog.
- Manual (each system): change Play / Stop's key in Settings and check the Playback menu; press
  ⌘O / Ctrl+O once in the editor, the Settings window and the 3D View window and check that one
  Open dialog appears each time.
