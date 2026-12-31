# Music and tempo in a part

Part of [Show parts](README.md). Storage is in [ADR 0031](../adr/0031-show-parts-in-one-timeline.md).

## The rule

A recording is placed against **the first count of its part**, not against the start of the show.
Its offset is the same number it is today, measured from there: a positive offset starts the music
later, and a negative one skips the start of the recording.

So when Part 1 gets 10 seconds longer, Part 2's counts and music both start 10 seconds later,
still lined up. Nothing about Part 2 is rewritten.

## Where a part's music stops

A part's music plays until the part ends. If the recording is longer than the part, it fades out
over the last 50 ms before the join, and the rest isn't heard. The last part's music plays to its
end, as today.

The timeline shows what is cut off, so a missing ending is never a surprise: the join has a mark
saying **"12 s of Opener's music isn't heard"**, with **Add counts to fit the music**. That adds
counts at the end of the part, at its last tempo, in one undo step.

A recording whose beginning is cut off by a join fades in the same way, so it doesn't click.

A part with no recording is silent and its counts still play with the metronome.

## Playback

The player holds a list of **clips** instead of one block of samples. A clip is a decoded
recording plus where it goes:

| Field        | Meaning                                                                           |
| ------------ | --------------------------------------------------------------------------------- |
| `start`      | Show time of the recording's first sample. It can be negative or before the part. |
| `from`, `to` | The show times between which it is heard                                          |

- Changing a tempo or an offset sends new times only. The recordings aren't decoded or copied
  again, which matters with four of them.
- Two parts using one recording share the decoded samples.
- The time-stretch engine reads a sample by show time and gets silence between clips. At normal
  speed, a one-clip show must sound sample for sample as it does today.
- The waveform lane draws one envelope for the show, joined from each clip's own.
- Video export uses the same clip list, so what you export is what you heard.

Memory: decoded music costs about 23 MB per stereo minute at 48 kHz (two channels of 32-bit
samples). A 10-minute show is about 230 MB whether it is one recording or four. Unused recordings
in the file are never decoded. The waveform lane keeps only a coarse outline of each recording,
not a second copy of its samples.

## Tempo

A part's start is a wall for tempo edits:

- A tempo stretch never crosses a join. A part's first count is always the start of a tempo.
- An edit that runs "to the next tempo change" or "to the end" stops at the part's end.
- **Keep everything else in place** re-spaces counts inside the part only.
- Importing a MusicXML score's timing changes the part it is imported into. Today it replaces the
  whole show's measures, so this must land before a show can have two scores.
- A part's first count always starts a measure, with its own time signature and tempo stored.
  Changing a time signature in Part 1 never regroups measures in Part 2.
- Notes, rehearsal marks and tempo changes on counts removed at a part's end never land in the next
  part.

Adding or removing counts in a part still moves every later part along the count line. That is a
shift only: later parts keep their lengths, spots, cues and tempos. The one exception is a move that
crosses the join, which stretches as any move does.

## Replace music

This is a main feature, not an edge case. Choose **Replace music…** from the part's menu or in Edit
music, then pick a recording from the show or import one.

The window shows the part's counts with two waveforms on them: the current recording above, the
new one below. The new one can be dragged left and right, played on its own, and played with the
metronome. Nothing changes until **Replace**.

| The new recording…                    | What you do                                      | What changes                                      |
| ------------------------------------- | ------------------------------------------------ | ------------------------------------------------- |
| starts at a different moment          | Drag it until count 1 lines up, then **Replace** | The part's recording and offset                   |
| has a different tempo, or live rubato | **Replace**, then set the tempo in Edit music    | The length of the part's counts                   |
| has measures added or cut             | **Replace**, then add or remove those counts     | That spot, as adding and removing counts does now |

- **Replace** is one undo step holding both the recording and the offset.
- The old recording stays in the show's music list, so switching back is the same action.
- Old recordings make the file bigger. The music menu shows each one's size and which parts use
  it, and offers **Remove unused recordings**. A recording a part uses can't be deleted until
  the part has another one or none.
- Count numbers, pages, moves and cues never change by replacing music.

After a retime, steps can become too large for the new tempo. The existing step-size warnings
already show these. Nothing extra is planned.

## _Open_

- **Metronome count-in at a join.** Whether playing Part 2 alone should offer a count-in. Not
  needed for the first version.
- **Comparing two recordings** is new interface with no close match in the app. It needs a
  prototype before it is built.
