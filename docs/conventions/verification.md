# Verification Matrix

Run commands from the repository root. Start normal work with `pnpm check:quick`
and add every check required by the changed area. Use `pnpm check:full` before
handoff when a change affects multiple packages or shared behavior.

## Desktop: only the tests a change needs

`pnpm test:changed` runs the unit tests and browser scenarios of `apps/desktop` that what changed
since `origin/main` can affect, committed or not. Use it while working; every pull request still
runs all of them in CI.

```bash
pnpm test:changed                # everything since origin/main
pnpm test:changed --base HEAD    # only what isn't committed yet
pnpm test:changed --list         # says what it would run, and runs nothing
pnpm test:changed --unit         # no browser scenarios (--browser: only those)
pnpm test:changed --touch        # the scenarios on a touch screen too
```

- Unit tests: those that import a changed file, however far away, undo and redo tests included. All
  of them when a model, picture or data file changes, or something every test is set up with.
- Browser scenarios: those that go through a part of the changed file that few scenarios do, those
  changed along with it before, and seven that go through what every show does. All of them when the
  database code, the preload, the test harness or the build's configuration changes.
- `i18n/en.json` and `src/shortcuts/definitions.ts`: most of the app imports them, so only what
  uses the texts and actions that changed counts.
- `packages/`: all of both.

It says what it leaves out, such as the packaged app's own tests. It can miss one: a scenario that
came to use a file since the recording, or a break in code that most scenarios go through. CI finds
those.

Which scenario uses what is recorded in `apps/desktop/scripts/test-changed/scenarioUse.json`. A
scenario that isn't in it always runs, so record again when many are new:
`pnpm --dir apps/desktop run test:changed:record`, about 15 minutes. Do the same if a merge
conflicts there, rather than settling it by hand.

## By area

| Changed area                     | Required verification                                                                                                                                                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instructions or documentation    | `pnpm check:agent-guidance`; `pnpm exec prettier --check <changed-Markdown-paths>`; `pnpm exec cspell --no-must-find-files <changed-Markdown-paths>`                                                                                      |
| Website                          | `pnpm --dir apps/website run build`; `pnpm --dir apps/website run test`                                                                                                                                                                   |
| Shared package                   | `pnpm --dir packages/<package> run build`; `pnpm --dir packages/<package> run test` when that package defines tests; build and test affected consumers                                                                                    |
| Desktop renderer                 | `pnpm --dir apps/desktop exec tsc --noEmit`; `pnpm --dir apps/desktop run test:focused <relative-test-file>`; `pnpm check:i18n` when user-facing text changed                                                                             |
| Database or history              | `pnpm --dir apps/desktop run test:focused <relative-test-file>` for database behavior; `pnpm --dir apps/desktop run test:history <relative-test-file> --silent` for undo/redo behavior                                                    |
| Schema migration                 | `pnpm --dir apps/desktop run migrate`; inspect the generated SQL for incorrect column copies; launch the desktop app and open an older `.dots` file                                                                                       |
| Desktop workflow in an open show | `pnpm --dir apps/desktop run build:browser`; `pnpm --dir apps/desktop run e2e:browser <relative-spec-file>`                                                                                                                               |
| Electron user workflow           | `pnpm --dir apps/desktop run build:electron`; `pnpm --dir apps/desktop run e2e <relative-spec-file>`                                                                                                                                      |
| CMS                              | Run `pnpm --dir apps/cms run generate:types` after Payload schema changes and `pnpm --dir apps/cms run generate:importmap` after admin component changes; then `pnpm --dir apps/cms exec tsc --noEmit` and `pnpm --dir apps/cms run test` |

The browser scenario tests run the renderer in headless Chromium against the
real database handlers and need no Electron build or display; see
[the harness guide](../../apps/desktop/e2e/browser/README.md). The Electron
end-to-end tests exercise a production Electron build, so `build:electron` must
complete before one. Report manual checks and any
command omitted because it needs credentials, external services, or an
unsupported environment.
