# Show parts: several movements in one show

Status: **proposed**, for [#500](https://github.com/OpenMarch/OpenMarch/issues/500). The direction
was settled with Trevor on 2026-12-31. Entries marked _Open_ still need a decision.

| Document                                              | What it covers                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| This page                                             | The problem, the model, decisions, order of work                   |
| [Music and tempo](music-and-tempo.md)                 | Each part's recording, playback, tempo, **Replace music**          |
| [Working in a part](working-in-a-part.md)             | Adding parts, the part switcher, page and measure numbers, exports |
| [Performers and props](performers-and-props.md)       | People, props and tarps that aren't in every part                  |
| [ADR 0031](../adr/0031-show-parts-in-one-timeline.md) | What the show file stores                                          |

## Problem

A show usually has three or four movements, and each has its own recording. OpenMarch plays one
recording per show, so each movement has to be its own file. Then:

- the last set of one file has to be copied by hand into the next as its first set;
- a roster, prop or field change has to be repeated in every file;
- nobody can play, print or export the whole show;
- the final recording of a movement usually arrives after the drill is written.

How Trevor works as a designer. Other designers haven't been asked yet:

- Music comes as **one file per movement**. A full-show mix is rare.
- A better mix of one movement often replaces its first recording later.
- One designer works on a show at a time.
- For a big rewrite, they save a copy of the file.
- The field stays the same. A new part may have a new tarp.
- Later parts mostly **add** performers. The others wait off the field or behind props.

## The model

**A show is one timeline, divided into parts.** A **part** is a run of whole pages with a name and
its own music. Parts follow each other with no gaps or overlaps, and each runs up to the next one
or the end of the show.

```text
Part      | 1 Opener                 | 2 Ballad              | 3 Closer
Music     | opener-mix.wav           | ballad-midi.mp3       | (none yet)
Pages     | 1   2   3  ...  23       | 24  25  ...  41       | 42  43 ...
Measures  | 1   5   9  ...           | 1   5  ...            | 1   5 ...
```

Everything else stays as it is: one count line, one roster, one field, one undo history. That is
why the drill carries over between parts without copying. Part 2 opens where Part 1 leaves
everyone, because it's the same timeline.

A page's set is where people stand at the **end** of its counts. So at a join, Part 1's last set is
also Part 2's opening set, and Part 2's first page is the first move of the new music.

A show with no parts added is a show with one part. It looks and works as it does today, and
nothing about parts is shown except **Add part**.

### Why not the alternatives

- **Separate timelines in one file.** Parts would be easy to reorder, but the move between two
  parts would belong to neither, and every table, query and undo step would need a part. Trevor
  makes big rewrites in a copy of the file, so reordering inside one isn't needed yet.
- **Separate files linked by a show file.** Suits several designers at once, which is rare. It
  keeps today's problem of repeating roster and prop changes.

## Decisions

| #     | Decision                                                                                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------- |
| SP-1  | One file and one timeline, divided into parts.                                                                       |
| SP-2  | A part starts on a page boundary, so every page belongs to exactly one part.                                         |
| SP-3  | Each part has one recording at most, with its own offset. The same recording can serve two parts.                    |
| SP-4  | A part's music, tempo and counts never change another part's. Later parts only move earlier or later.                |
| SP-5  | **Replace music** keeps the part's counts and its drill.                                                             |
| SP-6  | Page numbers continue through the whole show. There is no setting to restart them.                                   |
| SP-7  | A new part's measures start at 1. The first measure's number can still be changed, as any measure's can.             |
| SP-8  | A pause between parts is ordinary counts at the end of a part. They can be silent, and moves can be written on them. |
| SP-9  | One field and one roster. Who and what is on the field uses the **Visible** cues the app already has.                |
| SP-10 | No versions of a part inside the file. Save a copy for a rewrite.                                                    |

SP-7 was proposed to Trevor with "tell me if you'd rather they continue"; it stands unless he says
otherwise.

### Not in this project

- A different field size or grid per part.
- Reordering parts, and alternate versions of a part.
- Several recordings at once in a part, and sound effects.
- Matching a new recording to the old one automatically. Beat detection was tried and removed
  ([ADR 0007](../adr/0007-tempo-mode-storage.md)).
- Several people editing one show at the same time.

## What already exists

- **Hide or show from a count** ([Visible cues](../adr/0015-cue-model.md)) already takes marchers
  and props off the field and brings them back. Parts need no new way to store this.
- **Measure numbers** can already restart at any measure (`measures.number_override`).
- **Add a drill** puts another app's drill after the last page, matched by drill number. It becomes
  the natural way to import a show that was written as several files.
- **A new show from a previous one's last page** covers the second option in #500 for people who
  want separate files.

## Order of work

Each step works on its own and can ship alone. The first two change nothing a user sees.

1. **Playback takes several recordings**, each at its own time. The app still sends one.
2. **Video export takes several recordings**, in the same way.
3. **Parts in the show file, and Add part.** Name a part, give it music, see it on the timeline,
   play through the join.
4. **Tempo edits stay inside a part**, and changing the length of a part's last page moves the
   later parts instead of taking their counts.
5. **Replace music.**
6. **The part switcher**, then **exports of one part**.
7. **New performers from a part on**, and coordinate sheets that skip pages before they enter.
8. **On The Move**, agents, and **Add a drill** as a new part.

## How we'll know it works

- Take a real three-movement show that exists as three files. Build it as one show. The joins
  need no copying, and the whole show plays with the right music in each part.
- Replace the second movement's MIDI mock-up with its recording. Every page in Parts 1 and 3 has
  the same counts, spots and tempo as before.
- Open a show from 0.2 and save it. Nothing about it changes, and 0.2 can still open it until a
  second part is added.
