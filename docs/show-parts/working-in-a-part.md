# Working in a part

Part of [Show parts](README.md).

## Add a part

**Add part** is in the command palette, and in the timeline's menu on a page boundary and after the last page. It
opens a small dialog:

- **Name**, filled in with "Part 2".
- **Music**: import a file, pick one already in the show, or none for now.
- **Starting tempo**: the last part's, until typed over.

Where it goes:

- **After the last page** (the usual case). The new part starts on the first count after it, with
  one page of the default length. Nobody moves, so everyone opens where the last part ended.
  If a move already runs past the last page, the dialog says so and offers to start the part after it.
- **At a page boundary inside the show.** The pages from there on become the new part. No page,
  move or count changes. This is how a show already written in one file gets its parts.

Adding a part also starts its measures at 1 and starts a tempo there. It is one undo step.

The first time a part is added, the pages before it become **Part 1**, with the show's current
music and offset.

## Rename, remove, move the join

- **Rename** from the part's menu or by double-clicking its name.
- **Merge with the part before** removes only the join. Pages, counts and drill stay. The part's
  music would no longer have a place, so the dialog says which recording will stop playing.
- **Delete part and its pages** is a separate, plainly worded choice that also removes the counts
  and drill. Later parts move earlier.
- **Moving a join** to another page boundary isn't in the first version. Merge, then add.

## The end of a part

A part's last page is special, because the counts after it belong to other music.

- **Dragging the last page's flag** adds or removes counts in this part and moves the later parts.
  Everywhere else a flag moves over the counts that are there. At a join that would hand Part 2's
  first counts to Part 1, so it isn't allowed.
- **A pause** is that same drag, or adding counts there. A fermata on the last count works too.
- **Deleting a page never moves a join.** The page's counts go to a neighbor in the same part.
- **Deleting a part's only page** asks first: merge with the part before, or delete the part and its
  counts.

## The part switcher

A menu at the left end of the timeline shows **Whole show** or the current part's name. It appears
once a show has two parts.

| In a part               | What happens                                                                      |
| ----------------------- | --------------------------------------------------------------------------------- |
| Timeline                | Draws, scrolls and fits only the part's counts. The neighbors show as thin edges. |
| Next and previous page  | Stop at the part's ends. Pressing again goes on into the neighboring part.        |
| Play                    | Starts and stops inside the part                                                  |
| The field               | Unchanged. The first page still shows the path from the part before.              |
| Undo                    | Unchanged. Undoing something outside the part switches to that part first.        |
| Find, selection, agents | Work on the whole show                                                            |

It is a view, not a mode: it never changes the show and isn't saved in the file. The app remembers
the last part per show on this computer.

## Page numbers and measure numbers

**Pages** count through the whole show (SP-6). In Part 2 the first page still reads 24, on the
timeline, on the field and on every sheet. "Page 45" is one place in the show.

Adding a page to Part 1 renumbers the later parts' pages, as adding a page in the middle of a show
does today. Lettered pages such as 23A avoid that for small additions.

**Measures** start at 1 in each part (SP-7), as the players' music does. "Measure 12" can then be
in two places, so wherever a measure is named without its part in view, the part comes first:
**Ballad, m. 12**. That covers coordinate sheets, drill charts, the video overlay, the readout and
agent answers. A show with one part shows no part name anywhere.

## Exports

Coordinate sheets, drill charts and video get a **What to export** choice: Whole show, or any one
part. It starts on whatever the part switcher shows.

- Page numbers are the show's own, so a Part 2 packet matches the full-show packet.
- A part's first page needs its starting spots. A drill chart draws the paths from the page
  before, and a coordinate sheet starts with that page, marked **"End of Opener"**.
- A video of one part starts on its first count and ends at its last, with only its music.
- File names include the part's name.
- The warning about moves past the end of the show stays for exports that include the last part.

On The Move takes the whole show with one recording today. See
[ADR 0031](../adr/0031-show-parts-in-one-timeline.md#consequences).

## Tablet

Everything here is a button, a menu or a dialog, so touch gets the same actions through a press and
hold on the part's name. The join drag uses the page flag's existing touch handle. See
[tablet parity](../conventions/tablet-parity.md).
