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
- A drill added after a show gets a lettered first page when it opens on the
  number the show ends on and its first set has a letter (45A after 45). The first
  set's own number and letter decide this, not its title. An opening page the
  reader added, because the first set comes later than count 0, gets a letter the
  same way: the file has no name for it.
- The drill importer sets it from the file. It can also be changed in Show
  settings and by the `configure_show_settings` agent tool.

## Consequences

- Existing shows have no letter and keep their page names.
- An older version of the app ignores the letter, names the first page by number
  alone, and drops the letter if its Show settings are saved.
- New code that names pages has to pass the letter too.
- A new show started from a previous show's last page still takes only its number.
- Pages of an added drill are still named by their order, so a letter the show
  already used can't be used again. A drill that opens on 45A, added to a show that
  ends on 45A or on a closing hold named 45A, opens on 45B, and its other lettered
  pages of 45 move on by the same amount. The next number is right: 46 is 46.
- The same goes for a lettered first set after an opening page the reader added:
  that page is 45A, so 45A becomes 45B.
- An added drill whose first set has no letter opens on the show's next number, even
  when it repeats the show's last page (45 after 45 becomes 46). So does one that
  opens on a number other than the show's last.

## Verification

- `packages/core/src/page/__test__/PageNaming.test.ts`
- `packages/drill-interop/src/__test__/setList.test.ts`
- `apps/desktop/src/drillImport/__test__/castMapping.test.ts`
- `apps/desktop/src/drillImport/__test__/drillImport.test.ts`
- `apps/desktop/src/db-functions/__test__/timelineMovesByTimeline.test.ts`
