# OpenMarch Desktop Agent Notes

Scoped guidance for `apps/desktop`. The root `AGENTS.md` still applies; this file
adds what is specific to the Electron + React app.

## Desktop Verification

- From `apps/desktop`, run `pnpm tsc --noEmit` for typechecking; there is no package `typecheck` script.
- From `apps/desktop`, run a focused unit test as `pnpm run test:focused <relative-test-file>`; Vitest only includes `**/__test__/**.test.ts?(x)`.
- Tests that use `getTestWithHistory` need history enabled: `pnpm run test:history <relative-test-file>`.
- Desktop e2e tests run against a production build. First ensure `apps/desktop/dist-electron` exists via `pnpm run build:electron`, install browsers with `pnpm exec playwright install --with-deps`, then run `pnpm run e2e` from `apps/desktop`.
- New desktop e2e files must be `apps/desktop/e2e/tests/*.spec.mts`; Playwright support files in that suite use `.mts`/`.mjs`.
- Browser scenario tests (`apps/desktop/e2e/browser/tests/*.spec.mts`) run the renderer in headless Chromium against the real database handlers, with no Electron build or display: `pnpm run build:browser`, then `pnpm run e2e:browser`. Prefer them for user workflows inside an open show; keep Electron e2e for what only Electron does. The same scenarios run in Electron with `pnpm run e2e:scenarios:electron`. See `e2e/browser/README.md`.
- The web editor's service worker (`web/offline`, `vite.webOffline.mts`, `web/renderer/appUpdates.ts`) has its own Chromium checks on the real web build: `pnpm run build:web-offline`, then `pnpm run e2e:web-offline`. See `e2e/web-offline/README.md`.

## Dependencies

- `dependencies` is only for packages the main process or its workers load: the installed app ships each of them whole. Everything else, the windows' packages included, goes in `devDependencies`, as Vite bundles it. `electron/main/__test__/runtimeDependencies.test.ts` checks both ways.

## UI Text

- Write all user-facing text through Tolgee: add the key and English text to `i18n/en.json`, a translator note to `i18n-meta/context.json` (written for someone without the code; update it whenever the text or its behavior changes), and show it with `t()` or `<T>`. Only English is needed; the other languages are translated afterwards (localization doc, "Translating"). `pnpm check:i18n` enforces this; read [localization](../../docs/conventions/localization.md) for string rules, exceptions and the baseline.
- Show every keyboard shortcut with `Shortcut` (`src/components/ui/Shortcut.tsx`), never as plain text or hand-built keycaps. It is one cap holding the keys the way each system writes them, "⇧⌘Z" on a Mac and "Ctrl+Shift+Z" elsewhere, with words for screen readers. Give it `action` for an action's own shortcut (it follows the user's custom bindings), `binding` for other keys ("Escape", "Shift + Q", "Mod + Drag"; gestures are drag, scroll and click), or `keys` for display keys such as `["1–9"]`. Use `size="md"` only in lists of shortcuts (palette, Settings, the Shortcuts dialog); the default `sm` goes in tooltips, menus and text, never inside a button (a button's shortcut goes in its tooltip: `tip`/`action` on `EditorButton`/`IconButton`). In tooltips pass `action` or `shortcut` to `ShortcutTooltip`/`Tip` rather than writing a `title`. Inside translated text, put a tag in the string (`zoom out with <keys></keys>`) and render it with `<T params={{ keys: () => <Shortcut … /> }}>`. Plain text only where markup can't go (an aria-label, a native menu): `formatBinding` or `getActionShortcutLabel`.

## UI Styling

- Follow [UI styling](../../docs/conventions/ui-styling.md): `rounded-6` for surfaces and inputs, `rounded-4` for rows inside them, `rounded-full` for buttons; `text-body` and `text-sub` (`text-micro` only for labels inside timeline and tempo lanes); spacing classes are pixels (`p-8` is 8 px).
- Build popovers and menus from `src/components/ui/popupClasses.ts` and buttons from `Button`/`getButtonClassName` in `@openmarch/ui`, rather than restyling them by hand. Lint rejects `text-[Npx]` and non-theme radii.

## Field

- The field is `src/field/`: a renderer-free editor (`editor/`) and a React Three Fiber renderer (`three/`) with an SVG overlay ([ADR 0005](../../docs/adr/0005-three-field-renderer.md), [docs/field](../../docs/field/README.md)). Keep editing rules in the editor, with Vitest tests there, and check behavior through browser scenarios that read the field test API (`window.fieldTest`) and saved data, never three.js objects.
- Features started on the old Fabric field port by [docs/field/porting-fabric-features.md](../../docs/field/porting-fabric-features.md).
- A task that is only about a few marchers (picking who goes where by hand) puts them in the field's spotlight: `src/field/fieldSpotlight.ts` is the rule and the one faint level, `useFieldSpotlight.ts` reads it from the app's state. It is derived, never switched on and off. A new field layer asks `useFieldSpotlight()` and fades with `spotlightOpacity` (per-marcher layers get it through `FieldDimming`); the field's own markings never fade.

## Shapes

- The shape tool lives in `src/shapes/` (spec [08-shape-system-ux.md](../../docs/timeline/research/shapes/08-shape-system-ux.md)). Read `src/shapes/AGENTS.md` for the map, the shape host contract and the test seams before changing it.

## Web Editor

- `web/` and `vite.web.config.mts` build the app for the browser (editor.openmarch.com): the main process's database code runs in a worker. Read `web/README.md` before changing the preload, IPC channels, `database.services.ts`, or anything that opens or saves files.
- Gate browser-only behavior on `isWebBuild` from `src/utilities/webBuild.ts`. Check with `pnpm run web:build`.

## Desktop Database

- Current renderer database access goes through Drizzle SQLite proxy in `apps/desktop/src/global/database/db.ts`, backed by schema in `apps/desktop/electron/database/migrations/schema.ts`.
- Low-level shared database functions live in `apps/desktop/src/db-functions`; feature-specific multi-table operations can stay beside the feature component.
- For undo/redo-aware writes, use and await `transactionWithHistory(db, "operationName", async (tx) => ...)`; un-awaited transactions can invalidate queries before writes finish.
- Prefer `{action}InTransaction` helpers for new table operations by default. Only add standalone transaction wrappers when callers actually need them.
- When changing the desktop schema, edit `electron/database/migrations/schema.ts`, run `pnpm run migrate` from `apps/desktop`, then inspect the generated SQL for bad column copies before trusting it.
- After migration changes, launch the desktop app and open an older `.dots` file to catch migration/runtime SQLite errors.

## Desktop Data And Tests

- Unit tests should use real database/package behavior; avoid mocks for packages or database operations except React context providers needed to render hook-dependent components.
- Multi-query hooks should put transformation logic in an exported stable combine function prefixed with `_`; do not pass inline `combine` functions to `useQueries`.
- `src/global/classes` is moving away from classes toward readonly interfaces plus pure exported functions; avoid adding new class-style data models there.

## Preview And Lab Code

- `apps/desktop/view3d-web/` (the 3D View web preview, with real demo shows) and the `view3d-web:*` scripts in `package.json` are temporary tools for trying the 3D View in a browser. They reached `main` with 0.2.0; `view3d-web/README.md` lists everything to remove when they go.
- Lab test versions (`src/lab/labVariant.ts`, `web/variants.ts`, the `labVariants()` / `__LAB_VARIANTS__` wiring in `vite.web.config.mts`, `LAB_MANIFEST` in `.github/workflows/lab-deploy.yaml`, and the `lab/*/experiment.md` manifests) are on `main` too, but `lab-deploy.yaml` still publishes only from the fork `AlexDumo/OpenMarch-timeline`. Pull requests on `OpenMarch/OpenMarch` can't be lab-tested until OpenMarch/OpenMarch#1101 moves it.

## Generated Or Derived Files

- `apps/desktop/src/styles/apply-tailwind-vars.cjs` is run by desktop `dev` and `build`; run `pnpm run apply-styles` manually if you need regenerated desktop style variables without starting Vite.
- `src/components/exporting/utils/pdfFontGaps.json` is made by `pnpm pdf-fonts:gaps`; run it after updating the `@fontsource/noto-sans*` packages.
