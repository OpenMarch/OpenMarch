# 0029: A show's first page can have a letter

- Status: accepted
- Date: 2026-12-15

## Context

Page names are not stored. `generatePageNames` (`@openmarch/core`) makes them from
each page's `is_subset` flag and the show's `pageNumberOffset`, and the first page
always had a bare number: a database trigger keeps its `is_subset` false, because
there is no page before it to be a subset of.

A drill written in parts can start a part on the lettered set the last part ended
on. Such a part, opening on 43A, came in as 43, 43A, 44, so every lettered page
after the first was one letter off from the printed sheets.

## Decision

- `workspaceSettings` gets an optional `firstPageLetter`: one or two capital
  letters, unset for none. It sits beside `pageNumberOffset` in the settings JSON,
  so there is no migration. Any other stored value reads as unset.
- `generatePageNames` takes it as an optional third argument. The first page is
  named number then letter, and lettering goes on from there: 43A, 43B, 44.
- `is_subset` of the first page stays false. The letter is only part of a name.
- Everything that names pages passes both: page objects, the timeline page grid,
  delete and **+** previews, the mobile export and the drill importer. Inside a
  transaction they come from `pageNumberingInTransaction`.
- A drill added after a show keeps its opening letter when that letter follows
  the show's last page (45A after 45): the first added page is then a subset.
- The drill importer sets it from the file. It can also be changed in Show
  settings and by the `configure_show_settings` agent tool.

## Consequences

- Existing shows have no letter and keep their page names.
- An older version of the app ignores the letter, names the first page by number
  alone, and drops the letter if its Show settings are saved.
- New code that names pages has to pass the letter too.
- A new show started from a previous show's last page still takes only its number.

## Verification

- `packages/core/src/page/__test__/PageNaming.test.ts`
- `packages/drill-interop/src/__test__/setList.test.ts`
- `apps/desktop/src/drillImport/__test__/castMapping.test.ts`
- `apps/desktop/src/db-functions/__test__/timelineMovesByTimeline.test.ts`
