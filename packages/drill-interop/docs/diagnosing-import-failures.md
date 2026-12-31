# Diagnosing `.3dz` import failures

A checklist for triaging "the import failed / looks wrong" reports. It is
deliberately broader than any one bug — start here whenever a `.3dz` import
throws, silently drops data, or renders something wrong in OpenMarch, and use
the specific investigations below (label dedup, `PTB7` layout, etc.) as worked
examples of the method, not an exhaustive list of causes.

Related reading: [`../FORMAT.md`](../FORMAT.md) (format spec).

## 1. Find out which of the two pipelines is actually failing

An import has two independent halves, and "import failed" could mean either:

1. **Parsing** (`packages/drill-interop/src`) — turns the `.3dz` bytes into a
   normalized `DrillShow` (performers, props, sets, coordinates, grid, audio
   sync, colors, continuity, the audio and pictures, and `notCarried` codes).
   Pure, synchronous-ish TS with no Electron/DB dependency. Entry point:
   `parseDrillPackage()` in `src/package.ts`.
2. **Import into the DB** (`apps/desktop/src/drillImport/`) — `importDrill.ts`
   reads the file, `planDrillImport.ts` turns the `DrillShow` into a plan
   (marchers, items, beats, pages, routes, trails, prop turns, section colors
   and notices; pure, no database), and `writeDrillImport.ts` writes that plan
   inside one `transactionWithHistory`. When a show is started from a drill,
   `newShowCompletion.ts` also sets the field picture and the audio
   (`drillShowAssets.ts`), outside that transaction. Runs only in the Electron
   renderer, against `better-sqlite3`.

These fail very differently:

- A **parser** bug throws inside `parseDrillPackage`/`parseDrillDocument`, or
  silently produces a wrong/incomplete `DrillShow` (missing sets, wrong
  coordinates, wrong labels) with no error at all — you only notice from the
  rendered result.
- A **DB-layer** bug throws a SQLite error (commonly a `unique()` constraint —
  see §4) from deep inside the transaction. Because the whole import runs in
  one `transactionWithHistory`, _any_ row failing anywhere rolls back the
  entire show — every marcher, every page — and the user sees one generic
  "import failed" toast (`launchpage.newShow.errors.importFailed` via
  `conToastError`, in `NewShowDialog.tsx`) regardless of which single row
  caused it.

**First move: isolate which half is in play** by running the parser alone,
outside Electron:

```bash
cd packages/drill-interop
pnpm exec tsx -e '
import { parseDrillPackage } from "./src/package.ts";
import { readFileSync } from "node:fs";
(async () => {
  const show = await parseDrillPackage(readFileSync(process.argv[1]));
  console.log({
    title: show.title,
    performers: show.performers.length,
    props: show.props.length,
    sets: show.sets.length,
    totalCounts: show.totalCounts,
  });
})();
' -- "/path/to/file.3dz"
```

(`tsx -e` needs the `async` IIFE wrapper above — bare top-level `await`
fails under `-e` specifically, unlike in a `.mts` file.)

If this throws or the counts look wrong, the bug is in `drill-interop`. If it
completes cleanly with sane numbers, the bug is downstream — in the plan
(`planDrillImport.ts`: coordinates, pages, routes and trails) or the write
(`writeDrillImport.ts` and the `db-functions` it calls). Section §3 has a template for
digging further into the parsed `DrillShow` without touching the DB at all.

## 2. Parser-side triage

### Reading the format spec before guessing

`FORMAT.md` documents every chunk's byte layout, including ones the reader
doesn't act on (§2.7, §7 "known mapping gaps"). Before assuming a chunk is
garbage or the format has drifted, check whether it's already decoded there —
several chunks (`TxD1`, `RMAP`, `PLS2`, `CORD`) are understood but
intentionally unread, and `FAB1`, `PRP1` and `CVR1` are only checked for
content. If a new export breaks a layout assumption FORMAT.md
states as settled (e.g. a `PTB7` record shape, or the 69-byte `PG15` record
offsets), that's a real regression — the format only drifts between exporter
_builds_, not within a build, so a shape that stops tiling usually means a
genuinely new exporter version, not a corrupt file.

### Layout detection is often adaptive, not fixed — don't hardcode

`readSetList`'s "tile every candidate shape, rank by what tiles + recovers
real text" approach (FORMAT.md §2.4) exists because the record shape drifts
across exporter builds _and occasionally within one file_. If a new failing
file needs "just add this one shape to the list", check first whether it's a
layout the tiling search should already find — a hardcoded special case is a
sign the detection logic itself needs to widen, not that the file is
exceptional.

## 3. Inspecting the parsed `DrillShow` for downstream (non-crash) bugs

Some of the worst bugs never throw — they produce a structurally valid
`DrillShow` that is wrong in a way only visible once you look at the data, or
only surfaces later as a DB constraint violation. When you suspect this,
write a short ad hoc script (delete it when done) that calls `parseDrillPackage` and
asserts an invariant. Two invariants worth checking on every new failing file:

**No two performers/props share a `(drill_prefix, drill_order)` pair** — this
_is_ enforced by the DB (`unique()` on `marchers`, see §4) but is much easier
to see and fix here, before it becomes an opaque SQLite error three layers
down:

```ts
const groups = new Map<string, number>();
for (const p of [...show.performers, ...show.props, ...show.supplemental]) {
  const key = `${p.drill_prefix}|${p.drill_order}`;
  groups.set(key, (groups.get(key) ?? 0) + 1);
}
console.log([...groups.entries()].filter(([, n]) => n > 1));
```

**Every performer's rendered drill number matches its source label** — the
documented contract is `drill_prefix + drill_order === label` (`src/label.ts`'s
doc comment; `apps/desktop/src/global/classes/Marcher.ts` builds the rendered
`drill_number` from the two). A parser bug that silently reformats a label (wrong prefix split,
wrong numeric parse) shows up here without needing to open the app:

```ts
for (const p of show.performers) {
  const rendered = `${p.drill_prefix}${p.drill_order}`;
  if (rendered !== p.label) console.log({ label: p.label, rendered });
}
```

(Deliberate exceptions to this contract need a documented escape hatch, not a
silent mismatch — e.g. `drill_prefix: "-"` marks "source had no real prefix",
and the `"N-"` counter prefix marks "source label collided with N-1 others";
see `label.ts`/`document.ts`'s `dedupeBareNumericLabels`.)

Other things worth eyeballing directly on the `DrillShow`, since they have no
DB constraint to catch them: `show.sets.length` and each set's `.counts`
against the file's stated set list (a last set named `END` was added by the
reader, FORMAT.md §4); `show.grid` against the field the show is imported onto
(and `fieldForDrill(show.grid)` for the field a new show is preset to);
`show.audioSync?.timestamps.length` against `show.totalCounts`;
`show.images` roles and `show.notCarried`, which become whole-show notices.

**What the import said.** `planDrillImport` returns `notices`: per move
(`pause`, `pace`, `curve`, `merged`; a walk stored as an exact path raises
none), when adding to a show (`added`,
`absent`) and for the whole show (`sizeInferred`, `pictureNotApplied`,
`pictureUnused`, `notCarried`). The new show's toast counts them (`importReport.ts`). A notice
is expected loss, not a bug; FORMAT.md §4 and `motion-model.md` §5 say what
each means.

## 4. DB-layer triage — the transaction rolled back, now what

`importDrillShow` (`importDrill.ts`) writes the plan in one
`transactionWithHistory`, so a constraint violation anywhere aborts the whole
show. The unique constraints most likely to be hit by bad importer output
live in `apps/desktop/electron/database/migrations/schema.ts`:

| Table.columns                         | What it means for import                                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `marchers(drill_prefix, drill_order)` | Two performers/props ended up with the same rendered drill number — see §3's dedup check. This is the one that bit files whose labels are bare numerals that collide. |
| `pages(start_beat)`                   | Two sets resolved to the same beat — usually a `cumulativeCount`/page-mapping bug in `buildSets`/`deriveSetStartCounts`, not the DB layer itself.                     |

When you hit one of these, don't stop at "SQLite threw" — reproduce with the
parser-only script from §1/§3 first, find _which_ rows collide, and only then
decide whether the fix belongs in `drill-interop` (don't produce the
collision, as `document.ts`'s `dedupeBareNumericLabels` does for bare numeric
labels) or in the desktop layer (tolerate it on the way in, as
`planDrillImport.ts` does by moving a drill number that is still taken up by
1000). Prefer fixing it as far upstream as the data allows — a downstream
workaround that fixes symptoms in the planner without touching the parser tends
to reappear the next time something else reads `show.performers` directly.

`transactionWithHistory` re-throws past `importDrillShow`, so the real
SQLite error is visible if you catch it directly (e.g. temporarily change
`conToastError` to `console.error(error)`, or run the import from a Node
script against a throwaway DB file instead of through the UI) rather than
relying on the generic toast.

## 5. Don't chase a ghost: `dist/` vs `src/`

The desktop app depends on `@openmarch/drill-interop` as a workspace package
and imports **`dist/index.js`** — not `src/`. Vitest and `pnpm exec tsx` import
`src/*.ts` directly. This means:

- A parser fix is **invisible in the running app** until you rebuild:
  `cd packages/drill-interop && pnpm build` (or `pnpm dev` to watch).
- If a fix "isn't working" when you re-import in the app but the parser-only
  script shows it fixed, rebuild before doing anything else: a stale `dist/`
  makes a correct fix look broken.
- Import only goes into an **empty show** (`writeDrillImport.ts` throws
  otherwise), or after an existing show's last page through add-a-drill
  (`appendDrillImport.ts`) — re-importing does not migrate or merge with
  whatever was already open. Use a new throwaway show each time you iterate.

## 6. Writing a regression test once you've found the bug

- Parser bugs: add a case in the relevant `packages/drill-interop/src/__test__/*.test.ts`
  (`label.test.ts`, `cast.test.ts`, `setList.test.ts`, `props.test.ts`, …).
  Most existing tests build a synthetic payload byte-for-byte with a local
  helper (see `cast.test.ts`'s `buildCastPayload`) rather than requiring a
  real fixture file — prefer that: it documents the exact byte layout being
  tested and doesn't depend on a licensed sample file being present.
- Full-pipeline bugs: `parseDrillPackage.test.ts` runs its real-file checks
  only when a licensed sample is present, which it usually isn't and which is
  never committed. Don't block a fix on it: generate a show with
  `threeDzWriter.ts` instead, or add a synthetic unit test at the right layer.
- DB-layer bugs: add/extend a test near the existing import tests
  (`apps/desktop/src/drillImport/__test__/planDrillImport.test.ts` and
  neighbors) rather than only relying on a manual import.

## 7. Verifying an actual fix end-to-end

1. `cd packages/drill-interop && pnpm exec vitest run src/__test__/*.test.ts` (or
   the specific files you touched).
2. Re-run the parser-only script from §1/§3 against the real failing file(s)
   and re-check the invariants in §3.
3. `pnpm build` in `packages/drill-interop` (§5 — the app won't see the fix
   otherwise).
4. If feasible, run the actual desktop import in the app on the
   real file and confirm the result on screen, not just that it didn't throw.
