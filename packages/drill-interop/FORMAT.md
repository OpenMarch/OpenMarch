# Drill interchange package format

Reverse-engineered notes for the third-party **drill interchange package** that
this package reads. Written so the reader can be maintained without re-deriving
the layout. All offsets and field sizes below were confirmed against real files
and against the source application's own (de-obfuscated) reader/writer logic.

> Naming: we never use the originating vendor's or product's name anywhere. The
> outer archive is a "drill interchange package" (`.3dz`); the inner binary is a
> "drill document" (`.3dj`).
>
> Examples: every quoted set name, note or text in this document is made up.
> Measured rates come from a local corpus of 88 real files, counted and never
> named; files are referred to by index or by letter.

## 1. Container (`.3dz`)

The package is a plain **ZIP archive**. Notable entries:

| Entry             | Purpose                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------- |
| `*.3dj`           | The binary drill document (positions, cast, sets). Required.                                |
| `package.ini`     | Manifest: which assets are bundled, and which layer each picture belongs to.                |
| `*.ogg` / audio   | Show audio (also `.wav`, `.mp3`, `.m4a`, `.aac`, `.flac`). Read as `DrillShow.audio`.       |
| `*.jpg` / `*.png` | The field surface (`DrillShow.surface`) and every other picture (`DrillShow.images`, §2.7). |

`package.ini` is an INI file with `[Include]`, `[Attachment]`, and `[Files]`
sections (present in 88 of 88 corpus files). Only `[Files]` lists assets: each
key (`surface`, `props`, `fabric`, `figurines`, `floorCover`, `ground`,
`satelliteView`, `audio`) holds base names joined by `;`, e.g.
`props=crate.png;banner.jpg`. Every picture in the corpus is listed under
exactly one key, so the key is the picture's layer (§2.7, "Pictures"). The
reader finds the drill document and the audio by extension. The field surface
is the first picture the `surface` key lists that the zip holds; a `surface`
key that lists nothing means no surface. Without that key, the surface is the
picture the grid's `SRFC` token names (§2.5), else the first picture. Every
other picture becomes a `DrillShowImage` with its role.

The surface picture is not the field: it shows a ground plane 200 yards wide
(`width / 200` pixels a yard, the same both ways), centered on the field's
center. Measured from painted goal and yard lines on all 6 distinct surface
pictures in the corpus (79 files; 4400 × 2314 and 4400 × 2320 px, 22 px a
yard, the 50 at x 2200); nothing in the file states it, so it is inferred as
the source's rule. The desktop import crops a surface to the field under it.

## 2. Drill document (`.3dj`)

### 2.1 General structure

- A flat sequence of **chunks**, read start to finish.
- Every multi-byte integer is **big-endian** (matches Java `DataInputStream`).
- The file begins with the ASCII magic **`3DJV`**.
- Most chunks are `tag(4 ASCII) + i32 length + payload[length]`.
- Two chunk families are exceptions to the length rule (see below): the page
  frames (`PG15`) and a couple of skippable selection/visibility chunks.
- A trailing `END.` tag terminates the body.

**Complete chunk inventory** (confirmed by walking the sample document; 23 tags).
✅ marks a chunk the reader reads; ☐ marks one it checks only for content, and
names in `DrillShow.notCarried` when it holds something; the rest are skipped
by length. What still has no home is listed in §7.

| Tag    | Read? | Count | Meaning (✝ = inferred from bytes, not confirmed)                                                                               |
| ------ | ----- | ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| `3DJV` | —     | 1     | File magic + header: `u16` version (`15`) then two Java millisecond timestamps (created/modified).✝                            |
| `PRP1` | ☐     | 1     | One optional text: `u16 len, len bytes, u64 0`. Empty in 75 of 78 corpus files. Not a prop list (§2.7).                        |
| `PRF3` | ✅\*  | 1     | Show metadata. Only the title is read; the tail (a fixed ASCII render tag, font `SansSerif`, point sizes, colors) is skipped.  |
| `PTL1` | —     | 1     | 3-byte flag/config.✝                                                                                                           |
| `CVR1` | ☐     | 1     | Floor-cover selection: `u32`, `0` in every corpus file (78 of 78). Holds no box (§2.7).                                        |
| `GRD1` | ✅    | 1     | Field / grid definition (§2.5).                                                                                                |
| `CST7` | ✅    | 1     | Cast list (§2.3).                                                                                                              |
| `COLR` | ✅    | 1     | **Color palette** — `u16 count` then `count` colors, each **three `u32`** (R,G,B, 0–255). 1 to 12 colors. See §2.7.            |
| `PLS2` | ✅    | 1     | **Picture slots** — `u16 count` then per entry a UTF-16BE path, `u16 slot`, `u16 kind`. `VIS2` c31 names a slot (§2.7, §2.10). |
| `TLL2` | —     | 1     | Timeline tracks — `u16 count`, then per track a `u16`-length name, a `u32`-length string and a `u32`. Nothing per performer.   |
| `PTB7` | ✅    | 1     | Set list (§2.4).                                                                                                               |
| `PTU1` | —     | 1     | Note-column names (`"Note 1".."Note 5"`), then `u16 n`, `n × (u64 id, u8 flag)`: the ids are `PTB7` set ids, not markers.      |
| `PG15` | ✅    | 500   | Page frames — one per count (§2.6).                                                                                            |
| `PRP8` | ✅    | 18    | **On-field objects**: text boxes, drawn shapes and a fixed type-4 object, interleaved with the page frames (§2.9).             |
| `VsD1` | —     | 1     | Default settings for a new marker: `u8 45`, then c0–c44 of a `VIS2` record (§2.10).                                            |
| `TxD1` | —     | 1     | Catalog of the figure, equipment and style ids the `VIS2` records use; ships with the tool✝ (§2.7).                            |
| `FAB1` | ☐     | 1     | Fabric/backdrop layer: 0 bytes in every corpus file (76 of 76).                                                                |
| `SYNC` | ✅    | 1     | **Audio sync** — UTF-16BE path + per-count `f64` timestamps (§2.8).                                                            |
| `RMAP` | —     | 1     | Fixed table of 6-byte records `(u16,u16,u16)`, `0xFFFF` = unset. Not a tempo map and not per performer. See §2.7.              |
| `COM2` | ✅    | 1     | **Continuity** — phrases, each with a count range, a mask, an instruction and the marker ids it applies to. See §2.7.          |
| `CORD` | —     | 1     | Coordinate-sheet vocabulary — 13 strings (`"Side 1"`, `"Hash"`, `"In Front Of"`, `"Behind"`, `"Inside"`, `"yd ln"`…).          |
| `SEL2` | —     | 26    | Saved selection/tool state — marker mask + active tool (`"ArcTool"`) + coord block. Editor state.                              |
| `VIS2` | ✅    | 13    | **Per-marker settings** — model, visual, equipment, style, facing, picture, size; one 75-byte record per marker (§2.10).       |
| `END.` | —     | 1     | Body terminator.                                                                                                               |

\* `PRF3` is read for the title only. Page frames (`PG15`) are often interleaved
with `PRP8` / `SEL2` / `VIS2`, so the chunk loop keeps scanning until `END.` (or
an unreadable length) rather than stopping after the first post-page chunk.
The other trailing chunks (`TxD1`, `RMAP`, `CORD`) are skipped by length.
Meanings marked ✝ are inferred from byte inspection of one sample; the rest were
decoded and measured over the corpus (§2.7).

### 2.2 `PRF3` — show metadata (title)

Payload: `u16 titleLen, title[titleLen ASCII], ...`. Only the title is used.

### 2.3 `CST7` — cast list (performers)

Payload: `u16 count`, then `count` records of:

```
u64 id            // stable performer id (see §3, join key)
u32 labelLen
labelLen bytes    // drill label, ASCII, e.g. "T3", "G10"
u16 nameLen
nameLen bytes     // free text, UTF-8: an instrument or section, or the performer's name
6 bytes           // reserved / unused
```

The `u64 id` is read as a decimal string to avoid float precision loss; it joins
to the 18-digit id embedded in each coordinate record.

`name` is a source-assigned instrument/section label, read as UTF-8. When it is
not empty, `readCast` keeps it as the performer's `section`; the drill label's
prefix stays only the drill prefix (`drill_prefix`). The desktop importer maps
`section` to one of OpenMarch's sections (a guard to Color Guard, else
"Other") and uses it for the section colors (§2.7, §4); the `.om` writer writes
it as the performer's section ("Other" when the name is empty). Older exporter
builds always write `nameLen == 0`, which collapses this shape to exactly the
old flat "8 reserved bytes" reading, so a performer from such a file has no
`section` — a strict generalization, not a breaking change.

Designers type performers' own names into this text: in all 8 of the 88 corpus files that
fill it, every text is one person's name. The reader can't tell the two apart from the
bytes, so it leaves the text in `section`; the desktop importer takes a text for a name
when it names no section or role and isn't shared by a group (`performerNames` in
`apps/desktop/src/drillImport/castMapping.ts`).

### 2.4 `PTB7` — set list (named formations)

Payload:

```
u16 firstSetNumber    // the number printed for the first set (see below)
u16 count             // number of set records that follow
```

then `count` records of:

```
u64 id
u16 cumulativeCount   // running count total reached at this set
skip bytes            // reserved, always zero (see "layout detection" below)
u16 titleLen          // may be 0 (set named only by its note)
titleLen bytes        // set name, e.g. "21-28", "45-END"
note1Len              // 1-, 2-, or 4-byte prefix
note1Len bytes        // move note (UTF-8)
[noteLen]             // further note slots; absent in some exports, else 1..4 of
[noteLen bytes]       //   them, all sharing one prefix width (UTF-8)
trailer bytes         // reserved
```

**The first set's number.** Nothing else in the file says where a part's numbering starts:
most parts leave their first set unnamed. The header's first `u16` is the number of the
first set (`13` for a part that opens on 13). When the first set is lettered, its trailer's
marker byte holds which letter (`1` A, `2` B) and the header holds the number _after_ it:
`44` with letter `1` prints as `43A`. Checked against the printed coordinate sheets beside
the corpus files: all 25 whose part starts past 1 agree. An earlier revision read this field
as a version. `DrillShow.firstSetNumber` gives it without the letter, and
`DrillShow.firstSetLetter` gives the letter. Only the first set's marker counts letters; a
later lettered set holds `1` whatever its letter. A marker past 26 is no letter: in files
whose record shape is only nearly right, the byte is one of a note's characters. The markers
9, 10 and 13 (`I`, `J`, `M`) aren't read as letters either, since they are more often a note's
tab or line break, so a part that opens on `43I` reads as opening on a plain 44.

`note1` is the set's move note. The later slots are secondary staging
annotations and are usually empty — but there are **up to five notes per set**:
`PTU1` names them `Note 1`…`Note 5` (§2.7), and real exports do fill three
(`show D part 1` set 0 carries a featured-performer note, a staging note,
and a color-group legend). The first slot's length prefix is commonly `u32`
while the later ones are `u16`, so the two widths are detected separately.

**Layout detection.** The record _shape_ drifts between exporter builds —
and occasionally between records _within one file_: the pre-title `skip`, the
width of the note length prefixes, how many note slots are present, and
the trailer size all vary, and nothing in the header says which.
Rather than key off a fixed skip, the parser **detects the layout
by tiling**: it tries every shape in a small grid and keeps the one that reads
exactly `count` records while consuming the whole payload. When more than one
shape tiles (a wrong one can, because `skip` and `trailer` bytes are both
discarded and trade off against each other), ties are broken by a score that
rewards genuine set names and notes — so the shape that recovers the most real
text wins. The final record may be truncated (a note that runs to the payload
end with no trailer); it is read defensively.

Three rules keep short names from being misread:

- **The title length is always a `u16`.** A one-byte length after `k` zero
  bytes reads the same as a `u16` after `k − 1`, so a one-byte prefix adds only
  one shape: a one-byte length straight after the count. No export uses it, and
  allowing it let a `u32` note length swallow a short name's length and the
  name (a set named `1` read back as a nameless set with the note `1`).
- **The bytes before the title must be zero.** They are reserved and zero in
  every export, and a shape whose `skip` runs over a non-zero byte is rejected.
  Without this, a skip of `3 + 2 + title + 2` over a name of three characters
  or fewer lands on the low half of the note's `u32` length and reads the note
  as the name, which outscores the right reading because names score ten times
  notes.
- **Ties between shapes that recover the same text** go first to the shape
  whose counts all fall on a frame (the set list is read once the `PG15` frames
  are counted), then to the shape whose counts advance more often. A wrongly
  framed count is often an id byte times 256, past the last frame; one read
  from zero bytes stalls. The same tie-break picks among complete tilings that
  recover no text.

**Still ambiguous: a nameless set in a list that has notes.** A nameless set's
note is, byte for byte, a name behind four more zero bytes, and a nameless set
with no note is all zeros, which lets the next record shift until its note
reads as its name. No rule tells these framings apart. The test writer refuses
that shape. On the corpus these rules changed no file's set list (names, notes,
counts or subset flags), so such files read as they did before.

Requiring the trailer's reserved bytes to be zero was tried and dropped: it
changed the set list of 75 of the 88 corpus files, so real trailers carry data.

Two corollaries are easy to get wrong:

- Among tilings that _don't_ finish the file, prefer the one that recovered the
  most text, not the one that read the most records — a misaligned small-record
  shape can always tile more records out of the same bytes.
- A "complete" tiling that recovered **no** text is normally a truncated payload
  being eaten as many empty records, so it loses to a partial tiling with real
  titles. The exception: some shows genuinely have no titles or notes at all, so
  _every_ shape scores zero. When nothing anywhere recovered text, that
  ambiguity is gone and the complete tiling is taken.

**Per-record shape variation.** When no single shape tiles the whole payload,
the parser replays the best uniform shape for as long as it works and then
_searches_ for a per-record shape assignment over the remainder, accepting only
an assignment that consumes the entire payload in exactly `count` records and
backtracking otherwise. This is required, not defensive: in
`show E draft 13` exactly one record (the first with a real measure-range
title) is framed differently from its neighbors — two reserved bytes
move from the record's tail to its head, leaving the record length unchanged —
and the records after it revert to the original shape. Choosing greedily per
record does not work, because a run of empty records admits many shapes whose
end offsets differ by only a byte or two and all score zero; the wrong choice
stays locally plausible (its successor's `cumulativeCount` still looks sane) and
only fails several records later.

Observed shapes across real exports:

| example                         | skip | titleLen | note1Len | later notes | trailer |
| ------------------------------- | ---- | -------- | -------- | ----------- | ------- |
| samples A, C, D, R              | 3    | u16      | u32      | 1 × u16     | 14      |
| show E (draft 7 / 13)           | 1    | u16      | u32      | 1 × u16     | 16      |
| show E draft 13, titled records | 3    | u16      | u32      | none        | 16      |
| show D part 1                   | 4    | u16      | u16      | 4 × u16     | 8       |

**Every record is a page**, including a leading record on count 0 — that is the
opening formation, and it becomes OpenMarch's first page. Exports of a show's
later parts name it after the formation carried in from the previous part
(a set number, with or without a letter); others leave it blank. When a file
has no count-0 record, an empty opening page is synthesized so the first real
set keeps its counts.

Nameless sets elsewhere in the list are always kept: some exports label every
set only by its note.

The trailer carries the source's **subset marker** the byte 5 positions before
each record's end: `1` when the _next_ set is a labeled subset (a hold like
`12A`), and `0` otherwise. Reading it from the record _end_ (rather than a fixed
trailer offset) makes it invariant to how the reserved bytes split between `skip`
and `trailer`. OpenMarch reads it directly, which catches labeled holds even when
the dots move within them (a geometry-only "same formation" test misses those).

The flag marks the record it sits on, not the following one. The on-field text
(§2.9) confirms it independently: in Show R all five flagged records have a
text box on their own count, four saying to hold and the fifth naming the
section the subset is for.

> An earlier revision of this document described `show E draft 13` as
> using an optional ~5-byte field containing the constant `0x0130` before the
> title on some records. That was a misread of the hex: `01 30` is simply a
> `u16` length of `1` followed by a one-character title. The real variation is
> the per-record reframing described above, and these files now parse fully.

Every record — including the last — carries a `cumulativeCount`, and it is that
record's **own** arrival: the formation stands on that count, and the label's
measure range names the counts spent getting there. Show R is the proof —
every label's measure count times its counts-per-measure equals its own count
minus the previous record's, 3 counts/measure through the opening 3/4 section
and 4 thereafter, across all 18 sets. So Show R's closing hold, a lettered set
whose name runs to `END`, is the last record itself, not an extra page inferred
after it.

### 2.8 `SYNC` — audio sync

Payload:

```
u16 pathLen                 // UTF-16 code units
pathLen × u16               // UTF-16BE audio path (often a source-machine file: URL)
u16 count                   // number of timestamps that follow
count × f64 (big-endian)    // seconds into the audio when count i occurs
```

`timestamps[0]` is the lead-in (audio may start before count 0). Beat durations
are the deltas between consecutive timestamps. OpenMarch's `FIRST_BEAT` (count 0)
is a locked zero-duration anchor, so count 1 is the first beat with real timeline
presence; the importer applies `audioOffsetSeconds = -timestamps[1]` so timeline
t=0 aligns with count 1 and every count ≥1 (i.e. every set arrival) lands exactly
on its SYNC timestamp.

### 2.9 `PRP8` — on-field text boxes and drawn shapes

Designers place blocks of text on the field beside the formation they describe
(`"Hold"`, `"Turn to the end zone"`, a section's cue, a title card on the opening
page). These are real page notes and often the _only_ notes a file has — Show R
writes nothing into `PTB7` and puts everything here. They can also draw shapes
on the field: rectangles, lines and polygons.

Payload: `u16 count`, then that many objects, each led by a type byte. Measured
over a private local corpus:

```
u8 type
u64 id

type 2, a text box:
  f32 x1, y1, x2, y2           // bounds
  4 flag bytes
  u16 textLen, textLen bytes   // UTF-8

type 1, a drawn shape:
  u8 shape                     // 0 rectangle, 3 open line, 4 closed polygon
  shape 0:    f32 x1, y1, x2, y2           // two corners, in either order
  shape 3, 4: u16 n, n × (f32 x, f32 y)
  u8 flag                      // 1 or 0, meaning unknown
  9 bytes                      // zero (one exception in the corpus)
  u64 link                     // all ones in every object

type 4: 45 more bytes (46 in all): u64 all ones, an f32 box, f32 3.0, 3 bytes
```

Read this way, every `PRP8` chunk in the corpus (3 013 chunks in 88 files)
parses to its exact end. An earlier revision read a type-1 object as a fixed
bounding box plus 14 bytes, which parses only 248 of them to the end and lost
88 of the corpus's 503 text boxes (those that follow a shape or a type-4 object
in their chunk); the reader now walks every object and keeps all 503.

- **Shapes** appear in 17 of 88 files (281 shapes: 92 rectangles, 157 lines,
  32 polygons). Their points are in the marker coordinates' units and y
  direction. Each id appears on one frame only, so a shape is drawn on one
  formation, like a text box. A shape names no marker: its id, its link and its
  bytes match no marker id, group id or text id, and it contains exactly one
  prop marker in only 8 of 281 cases. It holds no height. So shapes are
  drawn annotations, not prop outlines, and nothing in them sizes a prop.
- **Type-4 objects** appear in 4 files, one in every `PRP8` chunk of those
  files (2 700 in all), with one id per file and an identical body in every
  chunk; the id is not a marker's (M). The body holds a box 12.5 by 2.5 units
  centered on the 50 just past the front sideline and the value 3.0 (M); read
  as a fixed box 3 units high with an RGB color in its last 3 bytes, such as a
  stage or podium, not tied to any performer (I).

The reader keeps the texts. Shapes and type-4 objects are stepped over and
reported as not carried (`notCarried` codes `shapes` and `PRP8 type 4`). An
unknown object type or shape kind stops the chunk, keeping what was read
before it.

**Binding text to a page.** A `PRP8` chunk carries no count of its own. The
chunks are interleaved with the page frames and each one appears in the stream
directly _after_ the frame it annotates, so the reader tracks how many `PG15`
frames it has consumed: the text belongs to the formation at that frame. Those
counts land exactly on set `cumulativeCount` values, and the result is
self-checking — in Show R every hold box lands on a subset page, and the box
naming a section's subset lands on that lettered set.

Several boxes can annotate one formation; they are folded into that page's notes
after the set's own move note (§4).

### 2.5 `GRD1` — field / grid definition

Payload is a count-prefixed list of length-prefixed ASCII tokens describing the
grid. The tokens we read into `DrillGrid` (`readGrid` in `document.ts`):

| Token   | Example (sample)             | Meaning                                     |
| ------- | ---------------------------- | ------------------------------------------- |
| `BORD`  | `BORD -50 -26.25 50 26.25`   | Field rectangle (source units, §5).         |
| `GRID`  | `GRID 8 5 8 5 …`             | The drill's own steps per unit, each axis.  |
| `UNIT`  | `UNIT 0 0`                   | Measurement system (`0` = imperial).        |
| `HZMJ`  | `HZMJ -26.25` / `HZMJ 26.25` | Horizontal major line — a sideline (units). |
| `HZHS`  | `HZHS -8.75` / `HZHS 8.75`   | Hash line (units).                          |
| `VTMJ`  | `VTMJ -50.0` … `VTMJ 50.0`   | Vertical major line — a yard line (units).  |
| `CTITL` | `.../Layouts/default.grd`    | Grid template the drill was designed on.    |
| `SRFC`  | `.../<surface image>`        | Field-surface image file.                   |

For the standard high-school sample: `BORD -50 -26.25 50 26.25`, `GRID 8 5 8 5`
(1.6 steps/unit), sidelines `HZMJ ±26.25`, hashes `HZHS ±8.75`. Multiplying by
1.6 steps/unit gives a field 84 steps deep with hashes 28/56 steps behind the
front sideline. `HZMN`/`VTMN` (minor lines) are present but not read.

The step ratio and landmarks are what let the importer place coordinates by true
step size and reconstruct the field, rather than guessing (see §5).

**A unit is a yard (a meter when `UNIT`'s first number isn't 0), whatever the
step.** `GRID` only says how many steps the designer counts in one: `8 5` on a
football field, and on the stock indoor layouts `6 5` (30 in, the 5 ft grids),
`3 2` (24 in), `8 5` (22.5 in) or `15 5` (12 in, a 6 ft grid counted in feet);
a metric `5 9` is 1.8 m to a step. Every stock indoor layout's `BORD` is its
floor in yards (60 × 90 ft is `±15 × ±10`) at every step size. So the reader
turns units into eight-to-five steps through the unit's length (`1.6` per yard),
and keeps the drill's own step as `stepInches` (side to side) for the field.

On an indoor layout `HZMJ` is every labeled line front to back, not just the two
sidelines. When the floor isn't a whole number of lines deep (6 ft lines on a
50 ft floor) the last line stops short of the edge, so with more than two `HZMJ`
the floor's front and back are `BORD`'s. On every football layout and every
real file read so far the two sidelines are `BORD`'s edges anyway.

### 2.6 `PG15` — page frames (per-count positions)

There is **one `PG15` chunk per count** in the show (the sample has 500). Each
frame is a snapshot of every marker's position at that single count, so the
frames together are the show's motion, count by count: a curve, a hold or a
change of pace inside a move is there only as these per-count positions. The
reader keeps every frame: `DrillShow.tracks[id][k]` is marker `id`'s position at
count `k` (null when that frame has no record for it), for every cast member,
supplemental performer and prop. The set boundaries are read from the same
frames. How the tracks become drawn paths and follow-the-leader trails is in
[`docs/motion-model.md`](docs/motion-model.md). Layout:

```
i32 declaredLength    // UNRELIABLE — overcounts the trailing block by 2 bytes
u16 stride            // per-record byte stride in the binary table (69)
u16 count             // number of records in this frame
count * 69 bytes      // binary record table (positions are NOT stored here)
u16 blockLen
blockLen bytes        // ASCII coordinate block (Base64 ciphertext, see §3)
```

**Do not trust `declaredLength`** — it is off by two relative to the real
content. The reader advances strictly by the bytes it consumes (`stride`,
`count`, the 69-byte table, then the length-prefixed block) and ignores the
declared length. The 69-byte records hold per-marker flags/metadata; the actual
X/Y values live only in the encrypted ASCII block.

**69-byte record layout** (from the source tool's marker class, `ac.aa`):

| Offset | Size | Field                                                      |
| ------ | ---- | ---------------------------------------------------------- |
| 0      | 8    | u64 marker / performer id                                  |
| 8      | 8    | u64 linkage id 0                                           |
| 16     | 2    | u16 linkage sub-id 0                                       |
| 18     | 8    | u64 linkage id 1                                           |
| 26     | 2    | u16 linkage sub-id 1                                       |
| 28     | 8    | u64 linkage id 2                                           |
| 36     | 2    | u16 linkage sub-id 2                                       |
| 38     | 8    | u64 reserved / session id                                  |
| 46     | 1    | u8 (unknown)                                               |
| 47     | 1    | u8 marker type (1 = performer, 2/3 = reference variants)   |
| 48     | 2    | u16 body-facing angle (`angle / 128 * π` radians)          |
| 50     | 1    | u8 flags                                                   |
| 51     | 1    | u8 flags                                                   |
| 52     | 1    | char symbol (e.g. `'X'`)                                   |
| 53     | 4    | f32 inline X (often unused in `PG15`; coords come from §3) |
| 57     | 4    | f32 inline Y                                               |
| 61     | 1    | bool selected                                              |
| 62     | 1    | u8 sub-type / bitmask                                      |
| 63–66  | 4    | bool visibility flags                                      |
| 67     | 1    | u8 rotation (`byte / 128 * π` radians; no Z component)     |

The field names above come from the source tool's in-memory class. Exported
files lay bytes 0–37 out differently and hold no linkage: see "Bytes 0–37 in
exported files" below for what is measured there, and "Bytes 38–68" for which of
the later fields are written at all.

There is no elevation / Z in this record. Positions come only from the encrypted
block; from the table the parser reads the first two tuples below: ids as 8
bytes (16 hex characters) and slots as `u16`, all big-endian. Byte 0 of an id is
zero in the measured files, but the reader keeps it.

**Bytes 0–37 in exported files.** The first 30 bytes are three 10-byte
`(u64 id, u16 slot)` tuples at offsets **0, 10 and 20**, not the `8 / 18 / 28`
of the in-memory layout above; bytes 30–37 are zero in every record of every
file. Measured over a private local corpus (75 files
with frames, 40 810 distinct per-marker record states):

| Offset | Size | Field                                                          |
| ------ | ---- | -------------------------------------------------------------- |
| 0      | 8    | tuple 0 id: the **forming action** that last placed the marker |
| 8      | 2    | tuple 0 slot: the marker's place in that action, from 1        |
| 10     | 8    | tuple 1 id: likely the action that **created** the marker      |
| 18     | 2    | tuple 1 slot: its place in that action                         |
| 20     | 10   | tuple 2: equal to tuple 1 in 94% of states (2 305 differ)      |
| 30     | 8    | zero                                                           |

- **Tuple 0 changes over the show.** It is not the marker's fixed identity: it
  changes when a set re-forms the marker (in 54–84% of moving marker-moves
  whatever the fit rule: straight 54%, corners 65%, paced 80%, arc 83%, points
  84%; and in 16% of still ones), mostly on set-start frames, and it can return
  to an earlier value when a formation is reused. Byte 0 is zero in every
  state; byte 1 is nonzero in 17 946 of 40 810, so the id is 7 bytes at
  offset 1. The reader takes all 8 bytes (`formGroupId`, with the slot as
  `formSlot`).
- **Markers sharing tuple 0 on a set's frame were formed by one action** (a
  line, arc, block, or a placed object). Of 12 115 such groups of three or more,
  12 097 have distinct slots and 9 731 run exactly 1..n; 5 144 are evenly spaced
  in slot order and 3 486 stand on one straight line. So the tuple says which
  markers make one shape and their order along it, not what the shape is.
- **Tuples 1 and 2 are nearly fixed per marker**: across 97 727 marker-moves,
  tuple 1 differs between a move's first and last frame in 220 and tuple 2 in 10. The marker's own id is numerically just above its tuple-1 id (within
  10 000 000) in 36 740 of 40 810 states, which suggests tuple 1 is the action
  that created the marker; that reading is inferred, not confirmed. Its id is
  another marker's tuple 0 in only 231 states and is not on the frame at all
  in 34 838.
  The reader keeps it as `createGroupId` and `createSlot`. The marker
  classifier groups non-cast markers by tuple 0 on each marker's first frame
  (`src/props.ts`), which for placed objects that never re-form is the same
  grouping; `mergeRigidProps` (`src/propGroups.ts`) groups prop markers by
  `createGroupId` to find one object placed as several markers
  ([`docs/motion-model.md`](docs/motion-model.md) §8).
- **Both group ids are read at full width**: `formGroupId` and `createGroupId`
  are all 8 bytes, as 16 hex characters, with the slot after each. An earlier
  reader kept fewer bytes of tuple 0; reading all 8 changed no corpus file's
  props or supplemental performers, but two groups that differ only in a
  dropped byte are now told apart.

**No field names the marker a follower walks behind.** Follow-the-leader
candidates were taken from motion: a marker whose move fits `corners` or
`points` and whose track passes within 0.1 step of another moving marker's start
spot (4 405 pairs in 41 files; 1 321 followers once each is paired with the
first such spot it reaches, the marker directly ahead). The follower's bytes
8–68, on the move's first and last frames, were searched for the ahead
marker's id (u64 either byte order, low 6 bytes), tuple 0, tuple-0 id, tuple 1,
tuple-1 id and table index (u16 either order and u32, from 0 or 1), and the
same search was run for a random other moving marker:

- Encodings unique to one marker (id, tuple 0, tuple 1) appear in 22 of 4 405
  pairs, all as an equal tuple 1 (78 hits; 28 for the random marker), and in
  no file for every pair.
- The ahead marker's tuple-0 id shows up as the follower's tuple-1 id in 17
  frame checks (75 for the random marker).
- The ahead marker's tuple-1 id equals the follower's in 3 978 frame checks (of
  8 810; 2 462 for the random marker): followers are more often created in the
  same action as the marker ahead, but that id is shared by the whole action,
  so it cannot name one marker.
- Table indices hit at the random marker's rate.

What does carry signal is the slot:
the follower and the marker directly ahead share tuple 0 in 1 248 of 1 321 cases,
and the follower's slot is the ahead marker's plus one in 1 018 (77%; a random
moving marker of the same action: 10 of 1 245). In only 6 of the 41 files does
that hold for every follower, so the slot order is a hint for ordering a line,
not a source for follow-the-leader, which is detected from motion instead.

**Bytes 38–68 in exported files.** Offsets 38, 40, 44, 46, 49 and 51–68 are
constant within every file, and 47–48 in all but one: facing, symbol, inline
X/Y, visibility and rotation are not written here, so **body facing and
rotation are not in this record**; the facing a performer holds is in `VIS2`
(§2.10). The rest:

- **39**: `2` or `3`, the same for every marker in 30 651 of 39 902 frames;
  changes over the show. **3 means standing still** (M): of 1 864 481 marker
  states with 3, 1 860 456 (99.8%) neither moved from the previous frame nor
  move to the next. 2 covers the rest: 440 031 moving on both sides and
  321 609 still on both sides (I: marking time, or still while the step state
  says marching). It is 3 less often on frames followed by a `VIS2` chunk. Not
  read.
- **41**: the marker's **0-based `COLR` palette index** (§2.7). Over every
  marker on every frame of the 75 files with frames and a palette, it is fixed
  for the marker's whole life and below the palette size in 75 of 75 files. An
  earlier count ("fixed in 70 of 75") predates the full-width id reading. The
  reader colors each kept marker from it.
- **42, 43, 45**: small values that change in some files, mostly on set frames.
- **50**: a flag byte that changes on set frames, with no tie to the move's fit
  rule (it changes in 11% of corners moves and 6% of straight ones).

The table is **positionally aligned** with the encrypted coordinate block: entry
`i` and coordinate record `i` are the same marker, so no join key is needed.
Verified on two unrelated exports (72/72 and 49/49 cast members joined by index),
and the table order stays the same from frame to frame (it changes once, in
one file).

This is what makes marker classification reliable — see §4 and `src/props.ts`.
Position alone cannot work: a real prop in one show and a reference dot in
another are found at byte-identical coordinates.

Marker discovery samples positions on every set's frame and on the **final
frame**, since the show runs to its last frame (§4): a prop that moves, or
first appears, after the last named set is found too.

### 2.6.1 `PG11` — older page frames, and older documents

Documents from earlier versions of the source tool (its own backups and
snapshots are `.3dj` files, often of this kind) write each count as `PG11`
instead of `PG15`, in the same place and order. A `PG11` is `i32 length, u16
stride (69), u16 count`, then `count` records and **no coordinate block**: the
length is exact (4 + 69 × count). The records follow the in-memory layout in
the table above, not the exported one: the marker's own `u64` id at 0, tuple 0
(the forming action and its slot) at 8 and 16, tuple 1 at 18 and 26, the symbol
at 52 (`s` for performers, `X` otherwise, as in `PG15`'s block) and the position
as big-endian `f32` X and Y at 53 and 57, in the same units as `PG15`'s. There is
no palette index. Over the local `.3dj` corpus (1,240 files) 899 use `PG11`;
reading it took the files that read with sets from 221 to 1,001.

Older still, a document whose cast is `CST6` and whose frames are `PAGE` (93
files, and the source tool's stock templates) is not read: the reader refuses it
with `OlderDrillFormatError` instead of returning an empty show. A document with
neither `PTB7` nor frames of either kind (39 snapshots, `PTL1` only) has no sets
to read.

### 2.7 Appearance, pictures and continuity

Layouts measured over a private local corpus. Rates are "files where it holds /
files with the chunk". All integers big-endian.

**`COLR` — color palette (read).** `u16 n`, then `n` colors, each **three
`u32`** (red, green, blue, each `0–255`). The layout fills the chunk exactly in
79 of 79 files; palettes hold 1 to 12 colors. The reader keeps it as
`DrillShow.palette`, CSS `rgb()` strings in file order.

**Color index: byte 41 of the `PG15` record** (§2.6) is the marker's 0-based
index into `COLR`: fixed for the marker's life and below `n` in 75 of 75 files,
for cast, props and reference markers alike. The cast uses exactly `n` distinct
values in 63 of 75 files and never more. The reader sets each kept marker's
`color` to `palette[byte 41]` from its first frame; a merged prop takes its
kept marker's color. Color is set per performer, not per section: every member
of a label prefix shares one value in 729 of 809 prefix groups, but for every
prefix in only 30 of 75 files.

**`TxD1` — a catalog of ids.** `u8 n`, then `n` records of `u16 id, u8 0`
(76 of 76 files). The ids sit in 1000-wide bands (1000s … 8000s), but `n`
equals the cast size in 0 of 76 files and the whole payload takes only 13
distinct byte strings across the corpus. It names no performer, so it is not
section membership. The `VIS2` records (§2.10) refer to it (M): every figure
model id (c0, 3 885 of 3 885) and equipment id (c8, 3 967 of 3 967) they use is
in the file's `TxD1`, shape model ids never are, and 870 of the 7 367 records
setting a style id of 1000 or more name one. So it is the figure, uniform,
equipment and style catalog the file uses, shipped with the tool (I); the
source application's asset index (§2.10.2) names its figure, equipment and hat
ids. Not read.

**`RMAP` — a fixed table.** 79 six-byte records `(u16, u16, u16)` in 74 files
and 81 in one, whatever the cast size; `0xFFFF` marks an unset slot. Not a tempo
map and not per performer; the audio alignment is in `SYNC`. Not read.

**Pictures: `package.ini` `[Files]` keys are the layers (read).** Every JPEG
and PNG in the zip (330 in 88 files) is listed under exactly one `[Files]` key;
7 are listed twice under the same key, none under two keys and none under no
key. The reader gives each picture other than the surface a role from its key:
`props` → `prop`, `fabric` → `fabric`, `ground` → `ground`, `floorCover` →
`floorCover`, `figurines` → `figurine`, `satelliteView` → `satelliteView`, and
`unknown` for a picture no layer key lists. Names compare case-insensitively.
In the corpus: `surface` 79 pictures, `props` 228 in 69 files, `fabric` 21 in
3, `ground` 1 and `floorCover` 1. The fabric, ground and floor-cover pictures
are all in files with no page frames.

**`PLS2` — the prop picture list.** `u16 n`, then `n` entries of:

```
u16 len            // UTF-16 code units; 0 = an empty slot
len × u16          // UTF-16BE absolute path on the designer's machine
u16 slot           // picture slot the tool assigns, from 1
u16 kind           // 1, 2, 3, 7 or 10; meaning unknown
```

The layout fills the chunk in 65 of 65 files. Every non-empty path names a zip
entry listed under `[Files] props` (217 of 217), never the field surface, and
the entries follow `[Files] props` order (54 of 54 files with two or more).
`slot` is kept when a picture is removed, so it skips numbers. The reader takes
the pictures themselves from `package.ini` and the zip; from `PLS2` it takes
each slot's number and base name (`readPictureSlots`, §2.10.3). Kind: 1 a
picture on a shape prop, 2 a picture a performer wears (by inference a uniform
or costume, below), 3 and 7 never referenced (M: 1 and 32 non-empty slots);
kind 10 is on no non-empty slot (M; empty slots are not read).

**A picture's owner is in `VIS2`.** No byte at offsets 38–68 of a prop
marker's `PG15` record holds a slot (0 of 48 files with props), but each
marker's `VIS2` record has a picture slot (c31, §2.10): 1 603 references, every
one to a non-empty `PLS2` slot, 827 from shape props to kind-1 slots and 776
from figures to kind-2 slots (750 records at count 0 and 26 later changes).
180 of the 217 `PLS2` pictures in files with frames are referenced by some
record. The reader gives a prop the picture its slot names as `propImage`, and
a performer the picture they wear at the start as `wornImage`, with each later
change as a `"picture"` change (§2.10.5).

**Pictures performers wear (kind 2).** Measured over a private local corpus
(M), read by inference (I):

- 46 non-empty kind-2 slots in 32 files, 1 to 3 per file, every one
  referenced. By content hash they are only 6 distinct images; one appears in
  30 files under 18 different show titles (M), so it is reused (I).
- 45 are PNG, 1024 × 1024 with an alpha channel, and one is a 20 × 20 JPEG. All
  46 are square (M).
- Every reference is from a figure model: 1000 for the band (winds and
  battery), 1001, 1009 and 1011 for the guard. No picture is worn by both a
  model-1000 performer and a guard model. 750 cast performers wear one from
  count 0; 75 guard performers wear one and never hold equipment (M).
- The 26 later changes are in 4 files: in three, 2 guard performers change on
  count 1; in one, 20 change on count 141 in the same records that change their
  figure model (M). No change takes a picture off: slot 0 means unchanged.
- So kind-2 pictures are figure textures, a uniform or a guard costume, not
  flag silks (I, fairly strong; no picture was viewed). How the source maps them
  onto its figures is unknown. The import does not bring them in (§7 item 2).

**`CVR1` — floor cover.** 4 bytes, `u32 0` in 78 of 78 files. It cannot hold a
box or a path, so the file has no floor-cover box. The reader names it in
`notCarried` only if it ever holds a non-zero byte.

**`PRP1` — one optional text.** `u16 len, len bytes, u64` fills the chunk in
78 of 78 files. `len` is 0 in 75; in 3 it is one short text with a line break,
and the `u64` is zero in all 78. It is not a prop list: no record stride, no
marker or `PRP8` id. Not read; a non-empty one is named in `notCarried`
(3 files).

**`FAB1` — fabric.** 0 bytes in 76 of 76 files. Named in `notCarried` only if
it ever holds a non-zero byte.

**`COM2` — continuity (read).**

```
u16 phraseCount               // the number of phrases (72 of 72), not a performer count
phraseCount × {
  u16 firstCount              // first count of the phrase
  u16 lastCount               // last count, on the PTB7 count scale
  u16 len, len bytes          // symbol mask, a run of X and s; meaning unknown
  u16 len, len bytes (UTF-8)  // the instruction, e.g. "Drift right 4, hold 12"
  u16 n, n × u64              // the marker ids it applies to (8 bytes each)
}
```

The layout fills the chunk in 72 of 72 files (6 971 phrases). 96 080 of the
96 349 ids are marker ids on the file's frames; none is a set id. The counts
tie a phrase to sets: `firstCount ≤ lastCount` always, `lastCount` is a set's
count in 74% of phrases, and 79% lie inside one move. `readContinuity` reads
the phrases (stopping at one that runs past the chunk); `buildContinuity` keeps
each phrase whose ids name kept performers or props (a merged prop's other
markers name the kept prop) and sets `setIndex` to the set whose move holds the
phrase: the previous set's count < `lastCount` ≤ the set's count and
`firstCount` ≥ the previous set's count. A phrase over more than one move, or
outside every move, has no `setIndex`.

**`SYNC` — audio sync.** See §2.8.

**`CORD` — coordinate-sheet vocabulary.** 13 length-prefixed ASCII strings
(`"Side 1"`, `"Side 2"`, `"Back"`, `"Front"`, `"steps"`, `"yd ln"`, `"side line"`,
`"In Front Of"`, `"Behind"`, `"Inside"`, `"Outside"`, `"Hash"`). The phrasing the
source uses when printing coordinate sheets; localization/config, not drill data.

### 2.10 `VIS2`, `VsD1`, `PLS2` — per-marker settings

Each marker's settings: its figure or shape model, visual, equipment, march
style, facing, picture and size. Measured over a private
local corpus (88 files; 75 have page frames and `VIS2`, 13 have neither).
Files are counted, never named. **M** = measured over the files
stated; **I** = inferred (a reading that fits the bytes but no measure fixes
it). `src/settings.ts` reads the bytes and interprets nothing;
`src/settingsModel.ts` decides what they make of the show (§2.10.5). Every
example below is made up.

#### 2.10.1 `VIS2`: the chunk

`u16 n`, then `n` × `{u64 markerId, u8 len, len bytes}`. An earlier reading
took it for editor view snapshots of 69-byte marker records; it is not.

- `len` is 75 in all 23,670 records; no record has another length, and the
  layout ends exactly at the chunk end in 1,155 of 1,155 chunks (M).
  `readSettings` returns null for a chunk where either fails (or bytes are left
  after the last record); the reader skips that chunk and names `VIS2` in
  `notCarried` once. No corpus chunk is rejected.
- `markerId` is the marker's own id: read as a `u64` and written in decimal it
  equals the `PG15` id string `document.ts` keys markers by, for 23,670 of
  23,670 records (M, `IDS`). It is not a `formGroupId` or `createGroupId`.
- A chunk follows the page frame of the count it applies to, as `PRP8` does (M).
  The first follows frame 1 (count 0) in 75 of 75 files and holds one record per
  marker (5,050 first records); later chunks hold deltas, 132 of 1,155 of them
  on a set count, the rest mid-move (M).

#### 2.10.2 The record

Offsets `c` count from the first byte after `len`. Big-endian like the rest of
the file.

| c   | Size     | Field                                                                                                         | Full record (5,050)                                                                                         | Delta (18,620): unchanged value, share                                                           | Evidence                     |
| --- | -------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------- |
| 0   | u16      | model: 1000–1011 a figure (male or female marcher or guard, 1–3 each), ≥ 12000 a shape prop                   | never 0                                                                                                     | `0`, 99.8% (40 deltas change the model)                                                          | M; figure ids from the index |
| 2   | u16      | `visual` (I: the visuals / animation tab)                                                                     | 0, 1, 4, 5, 33, 36                                                                                          | `0` with c4 `127`, 83.1%                                                                         | M; I meaning                 |
| 4   | i8       | counts for c2                                                                                                 | 127 or 0                                                                                                    | see Counts bytes                                                                                 | M                            |
| 5   | u16      | hat id: 8000 no hat, 8002 a shako with a plume, … (8000–8022); **set in every full record, 0 in every delta** | 8000 ×899, 8002 ×4,151                                                                                      | `0`, 100%                                                                                        | M; meaning from the index    |
| 7   | u8       | equipment category: 1 nothing, 2 woodwinds, 3 brass, 4 percussion, 5 guard                                    | 1–5                                                                                                         | `0` with c8 `0`, 96.7%                                                                           | M; meaning from the index    |
| 8   | u16      | equipment id (Answer F)                                                                                       | 1 (category 1), 2000s–7000s                                                                                 | (with c7)                                                                                        | M; meaning from the index    |
| 10  | u16      | `style` (I: march style or a body state)                                                                      | 0–4, 1000–1036, 2506, 2513, 3000, 3001                                                                      | `0` with c12 `127`, 47.7%; 5,723 deltas restate the value in force                               | M; I meaning                 |
| 12  | i8       | counts for c10                                                                                                | 127 or 0                                                                                                    | see Counts bytes                                                                                 | M                            |
| 13  | 2 × u16  | `facingMode`                                                                                                  | bytes `01 0x 01 0y`: 257,258 ×4,296, 257,259, 257,261, 257,257, 257,514, 258,258, 258,259, 258,514, 259,258 | `0,0`, 68.9%; changes read `00 0x 00 0y` (0,1 0,2 0,3 1,0 2,0 3,0 13,1 …) and once `00 00 01 00` | M layout; I meaning          |
| 17  | f32      | `facing`, radians                                                                                             | multiples of π/8, or free angles under some modes                                                           | `FLT_MAX`, 86.8%                                                                                 | M                            |
| 21  | i8       | counts for the facing (and for a facing-mode change)                                                          | 127 or 0                                                                                                    | see Counts bytes                                                                                 | M                            |
| 22  | u16, f32 | unknown                                                                                                       | 0–3, and 0 or `FLT_MAX`                                                                                     | never changes                                                                                    | M                            |
| 28  | i8       | counts byte for c22                                                                                           | 127 or 0                                                                                                    | always 127                                                                                       | M                            |
| 29  | 2 B      | zero                                                                                                          |                                                                                                             |                                                                                                  | M                            |
| 31  | u8       | `pictureSlot`: a `PLS2` slot, 0 = none                                                                        | 1,577 set                                                                                                   | `0`, 99.9% (26 deltas change it)                                                                 | M                            |
| 32  | 3 × i32  | `size`, thousandths of a yard; −1000 each = unset                                                             | 1,205 set, all on shape models                                                                              | never changes (−1000 ×3 in 100%)                                                                 | M; I order                   |
| 44  | i8       | counts for the size                                                                                           | 127                                                                                                         | 127                                                                                              | M                            |
| 45  | u64      | unknown: 0 or 12                                                                                              |                                                                                                             |                                                                                                  | M                            |
| 53  | u64      | unknown: 0, all ones, or `ff ff ff ff ff ff 00 0N`                                                            |                                                                                                             |                                                                                                  | M                            |
| 61  | 14 B     | zero                                                                                                          |                                                                                                             |                                                                                                  | M                            |

**The source application's asset index.** The application installs an index
of its assets that names every id: figures (1000–1011), equipment (Answer F),
hats (8000–8022), venues, skies and props (§7 item 1), each with a name and a
group, and props with a default size. The readings marked "from the index"
take only which number is which kind of object from it, never an asset. So c0's
figure ids are male marchers 1000, 1004, 1005; male guards 1003, 1006, 1007;
female marchers 1002, 1008, 1009; female guards 1001, 1010, 1011. c5 is the
figure's hat (8000 no hat, 8002 a shako with a plume; in the corpus only those
two): the import does nothing with it and reports nothing.

**Full or delta (M).** c5 tells them apart exactly: it is set in all 5,050
first records and 0 in all 18,620 later ones. The reader uses it to decide
whether a 0 means "0" or "unchanged". Whether the model is set does not pick
out a first record: it is also set in the 40 deltas that change a marker's
model, 5,090 records against 5,050 first records.

**Unchanged values (M).** No later full record exists to compare a
delta against, so each group's unchanged value is the one value deltas carry that
a full record never carries, or carries only alongside a non-default counts
byte. Model 0, c5 0, equipment `0/0`, facing mode `0,0` and facing `FLT_MAX` never
occur in a full record. Visual `0/127`, style `0/127`, picture 0 and size −1000 do,
so in a full record they read as values (visual 0, style 0, no picture, no
size). Style is the weakest: 7,939 of the 8,883 style `0/127` deltas fall while a
non-zero style is in force, so reading them as "style 0" would flip the style
back and forth; the reader treats them as unchanged (I).

**Facing mode (M layout, I meaning).** Full records hold four bytes
`01 0x 01 0y`; deltas hold `00 0x 00 0y`. The reader returns the two `u16` as
stored. Whether the `01` bytes are a flag and the low bytes the mode, and what
each mode means, is not settled; see Answer A for how some modes follow travel.

**Counts bytes (M).** 127 = unset (`undefined`); 0 = no counts (instant: 1,049
visual, 626 style changes); otherwise a signed count, +1…+24 and −1…−8. In 884
deltas the facing counts byte is set while the facing is unchanged; 578 of them
change the facing mode instead.

**Size (M, I order).** Three `i32` thousandths: 2667, 4000, 0 reads
`{a: 2.667, b: 4, c: 0}`. Only shape models carry one (1,205 of 1,205); no delta
changes one, so no size changes over the counts. The third value (length) is 0
in 560 of 1,205: a flat panel. The order width, height, length comes from one
owner example (I).

**Picture slot (M).** All 1,603 non-zero slots name a non-empty `PLS2` slot.

#### 2.10.3 `VsD1` and `PLS2`

**`VsD1`** is `u8 45`, then c0–c44 of a full record: the settings a new marker
gets. 46 bytes in 76 of 76 files, 3 distinct payloads, all laid out this way
(M). The reader does not use it.

**`PLS2`** is `u16 n`, then per slot `u16 len, len × u16 UTF-16BE path, u16
slot, u16 kind`. An empty slot has `len` 0. `readPictureSlots` returns the
non-empty slots in file order, each named by its path's base name (for example
`tree.png`), and stops at an entry that runs past the chunk. Kind: 1 a picture
on a shape prop, 2 a picture a performer wears (a uniform or costume, I), 3 and
7 never referenced. More on `PLS2` in §2.7.

#### 2.10.4 Answers

What the numbers say about what each group means, measured over a private local
corpus on 2026-11-25. Section families come from the `CST7` name and, because
3,597 of 4,085 cast members have no name, from the drill label prefix by the
usual lettering (I). Travel is `atan2(dx, dy)` in degrees: 0 toward the
audience, 90 toward the audience's right.

**A. Which raw facing faces the audience; absolute or relative to travel.**
Likely, not settled. Raw 0 faces the audience and raw π/2 the audience's right,
so the model's degrees are `raw × 180 / π` (front raw 0, sign +1), and the
stored angle is absolute except in the modes that follow travel.

- **Raw 0 = toward the audience (I).** 0 is the commonest value at count 0:
  86.7% of 3,172 cast figures under the default mode 257,258 hold it, and it
  leads on each side and half. That makes 0 one fixed direction; that it is the
  audience is an assumption about where a band faces at count 0.
- **The sign (I)** rests on mode 0,3 alone, inferred to follow travel: its
  deltas put facing − travel in the 0° and 315° bins for 220 of 240, while
  facing + travel spreads. Modes 13,1 and 3,0 peak as sharply under either sign.
- **Absolute except in the modes that follow travel.** At count 0, modes
  257,257, 257,514, 258,258, 258,514 and 259,258 hold quarter-turn angles
  (96.6–100%); 257,259, 257,261 and 258,259 hold free angles, likely facing
  something computed (a point, or travel). The facing a 0,3, 13,1 or 3,0 delta
  sets tracks the move it falls in; the facing in force when a move begins
  tracks its travel under no mode.
- **File 87 does not fit.** Under this reading 48 of its performers turn to π at
  count 1 and back at count 32, facing the back sideline, against the owner's
  recollection that everyone faces front. Whether that is a real about-face or π
  means something else in that file is not settled.

**B. Equipment category and band.** Confirmed by the source application's
asset index (§2.10.2): category 1 is no equipment (id 1 alone), 2 woodwinds, 3
brass, 4 percussion, 5 guard equipment (flags, batons, rifles, sabres and the
rest, ids 5000–7003). The earlier reading from label prefixes agreed: section
names are empty for 3,597 of 4,085 cast members, and by prefix category 2
(ids 2000s) is woodwinds, 1,146 of 1,256; category 3 (3000s) brass, 1,126 of
1,361; category 5 (5000s, 6000s, 7000s) guard, 269 of 374; category 4 (4000s)
holds battery 98 and front ensemble 27 of the 199 that classify, and
category 1 with id 1 holds guard 322 and 1,114 of the 1,205 shape-model
markers' first records (the other 91 shape markers carry category 4 with a
4000s id).

**C. Counts sign.** Strongly supported, not settled: a positive N starts at the
record's count and runs N counts; a negative N ends at the record's count,
having run |N|. That reading fits every record: the next change of a group
comes at or after count + N for every positive record, and the previous one at
or before count − |N| for every negative record. What separates it from the
other readings: negative records sit on a set count (visual 510 of 510, style
763 of 901, facing 654 of 714) and positive ones never do; and for facing,
"ends here" fails for 136 of 673 positive records and "starts here" for 37 of
714 negative ones. 127 is unset and 0 is instant.

**D. The shape-model markers the reader used to drop.** Not settled. Before
`VIS2` was read the reader dropped 314 non-cast shape-model markers (120xx 158,
122xx 135, 124xx 5, 130xx 16). None moves, and the props the reader kept are
just as still and in the same size bands, so motion does not separate props
from furniture: these are the same kind of sized shape object as the kept
props. Another 79 (120xx) were kept as supplemental performers, and 20% of
those move. What the reader now does with them is in §2.10.5.

**E. c10 and c2.** Not settled. c10 is not a pace: while any common value is in
force the median moving step is 0.5–0.95 steps a count, and every common value
is in force both standing and moving. Some values never stand and some always
do, which fits a march style or body state better than an animation. The owner
describes c10 as the march style (single against double time); the numbers
cannot confirm it, since the only two values with about double the step each
come from one file and the step is set by the drill positions, not the style.
870 of the 7,367 records that set a c10 value ≥ 1000 carry an id in the same
file's `TxD1`. c2 holds small ids (0–36), never 1000 or more, changes in 3,154
deltas, each with a counts byte, and fits the visuals tab; nothing in the file
names a visual.

**F. Which instrument each equipment id is.** Confirmed: the source
application's asset index names every equipment id (61 ids), and the reader's
table (`DRILL_EQUIPMENT`, `settingsModel.ts`) is that index in our own generic
words, each with what OpenMarch makes of it: `carry` (the kind an Equipment cue
can carry) and `instrument` (the section that draws it). `TxD1` holds the ids
alone, no names (§2.7). Ids the index doesn't list (4010, 4011 and 5500–5505
appear in some `TxD1` catalogs but no record uses them) are unknown.

| id                         | category | name                                     | carry   | instrument (section)          |
| -------------------------- | -------- | ---------------------------------------- | ------- | ----------------------------- |
| 1                          | 1        | nothing                                  | none    | –                             |
| 2000                       | 2        | flute                                    | winds   | flute                         |
| 2001                       | 2        | piccolo                                  | winds   | piccolo                       |
| 2002                       | 2        | clarinet                                 | winds   | clarinet                      |
| 2003                       | 2        | bass clarinet                            | winds   | bass clarinet                 |
| 2004, 2005, 2006           | 2        | alto, tenor, baritone saxophone          | winds   | alto sax, tenor sax, bari sax |
| 3000                       | 3        | trumpet                                  | winds   | trumpet                       |
| 3001                       | 3        | baritone                                 | winds   | baritone                      |
| 3002, 3004                 | 3        | contra, sousaphone                       | winds   | tuba                          |
| 3003                       | 3        | mellophone                               | winds   | mellophone                    |
| 3005                       | 3        | trombone                                 | winds   | trombone                      |
| 3006                       | 3        | French horn                              | winds   | – (no section)                |
| 4000, 4009                 | 4        | snare drum, sling snare drum             | battery | snare                         |
| 4001                       | 4        | tenor drums                              | battery | tenors                        |
| 4002–4006                  | 4        | bass drum, one id per size               | battery | bass drum                     |
| 4007                       | 4        | cymbals                                  | battery | cymbals                       |
| 4008                       | 4        | marching xylophone                       | battery | – (no section)                |
| 5000–5013, 5016–5023, 5026 | 5        | flag (single, double sided, extra large) | flag    | flag                          |
| 5014, 5015                 | 5        | baton                                    | –       | baton (Twirler)               |
| 5024, 5025, 5027           | 5        | small sphere, small prism, small box     | –       | –                             |
| 6000, 6001                 | 5        | rifle                                    | rifle   | rifle                         |
| 6002, 6003                 | 5        | air blade (a spinning guard blade)       | –       | –                             |
| 7000, 7001                 | 5        | sabre                                    | sabre   | sabre (the Rifle section)     |
| 7002, 7003                 | 5        | drum major baton                         | –       | drum major baton (Drum Major) |

The table replaced one inferred from label prefixes, which agreed wherever a
corpus record uses an id: all 4,456 equipment changes come out as before
(2026-11-29). Every one of the 3,806 cast performers has an equipment id
at count 0; 429 of them switch it after count 0. The commonest
switches are nothing ↔ flag (228 and 102), flag ↔ rifle (38 and 62), and a few
horn players changing horn (baritone ↔ trombone 10 each, trumpet → clarinet 5).

The owner's known-answer file 87, at count 0: flag 15, baritone 9, flute 8,
clarinet 8, trumpet 6, tuba 6, alto sax 5, mellophone 4, tenor sax 1, bari
sax 1 (63 performers; the 15 flags switch to rifles at count 17 and back to
flags at counts 97 and 105).

#### 2.10.5 What the reader does with each group

`settingsAtStart` takes each marker's settings at count 0: every record of the
chunk after the count-0 frame, and for a marker that chunk does not name (or
when no chunk sits at count 0), its first later record that sets a model. A
later model change changes nothing here.

**Model, size and picture → props** (`propFacts`, `document.ts`, `props.ts`).

- A marker whose start record has a model ≥ 12000 and a size is a prop, with
  `propSizeSource: "file"` and `propModel` (the shape id, kept as it is; the
  desktop import draws each id by its row in a catalog of every id seen, §7
  item 1). Width is `a`, height `b`, depth `c`, each converted from
  yards to source units (`yards / 0.625 / stepsPerUnit`), width and height on
  the grid's x scale and depth, which runs along y, on its y scale.
- **Cast members with a shape model** are props, not performers: they leave
  `performers`, join `props` keeping their id, label, section and color, and
  are taken out of follow-the-leader detection. A continuity phrase loses the
  ids of the cast members that became props, and a phrase left with no ids is
  dropped; non-cast props were never listed in a phrase's `performerIds`.
- **Non-cast shape markers** with a size: an `X` marker is a prop when its
  first position is on the field (sidelines and endlines included) or off
  reference geometry, however far outside (drum major podiums stand well in
  front of the front sideline); one on reference geometry outside the field is
  judged by the usual rules (§7, "Marker classification") and stays dropped.
  An `s` (supplemental) shape marker is a prop.
- A file-sized prop never merges with others (`mergeRigidProps` skips it) and
  never gets an inferred size.
- `propImage` is the base name of the picture its slot lists, kept only when the
  package holds that picture; the picture's role stays as `package.ini` gives
  it.
- **A performer's picture** (cast and supplemental performers): `wornImage` is
  the base name of the picture their start record's slot lists, by the same
  rule. A later record naming another slot is a `"picture"` change in
  `DrillShow.changes` (below), landing as equipment does; one naming a picture
  the package doesn't hold is dropped. Only later changes are changes: the
  start is `wornImage`. Corpus: 750 performers in 32 files wear one, 26 changes
  in 4 files (§2.7).

Corpus: 1,172 props in 74 files, every one file-sized
(none inferred); 279 cast members became props; of the 314 non-cast shape
markers the reader used to drop, 281 are props and 33 stay dropped (all in
122xx and 124xx); the 79 shape markers kept as supplemental performers are
props; 826 props wear a picture. Performers went from 4,085 to 3,806.

**Facing, equipment, visual and style → `DrillShow.changes`**
(`settingsChanges`). Every marker imported as a marcher gets changes: the cast
performers and the supplemental performers. Props, cast props included, get
none. Each performer's state at count 0 comes first, then changes in count
order.

- **Landing.** A change lands on its record's count, or |N| counts earlier for
  a negative counts byte N (Answer C), clamped to
  `max(previous + 1, count − |N|, 1)`, where `previous` is that performer's last
  change of the kind, and never past the record's count. So a performer has at
  most one change of a kind at count 0, the rest on strictly increasing counts,
  and one landing on the count of the change before replaces it. The counts
  byte's length is not kept: the model has no turn length.
- **Facing.** Degrees = raw × 180 / π (front raw 0, sign +1, Answer A), rounded
  to 0.1°. Under a mode that follows travel (0,3 turn 0°, 13,1 turn 180°, 3,0
  turn 270°), the facing is the direction of travel plus the mode's turn, and
  the stored angle is ignored (it already tracks travel). Travel is taken
  straight from set to set: the direction from the performer's spot at the
  start of the move holding the landing count to its spot at the move's end,
  measured in steps; with no travel (past the last set, a missing spot, no
  movement) the change is skipped. Every other mode, the free-angle ones
  included, is read as an absolute angle. A facing equal to the one in force
  emits nothing. The 578 deltas that change only the facing mode carry no
  facing and emit nothing.
- **Equipment** (Answers B and F). `carry` and `instrument` are the id's in
  the table in Answer F; an id the table does not list, or lists under another
  category, has neither. `source` is `"<category>:<id>"`. A delta with
  category 0 takes the id's category (for an id the table doesn't list, the
  id's thousands band: under 1000 → 1, 5000s–7000s → 5; 8000 and above stay
  0). A new id of the same instrument (or, for ids with no instrument, of the
  same name, then the same known carry) emits nothing; a switch to another
  instrument of the same carry (a baritone to a trombone) is a change. The
  desktop import names a piece no cue carries (an air blade, a baton) by its
  name in its notice, and an unknown id by its number.
- **Visual (c2).** The file holds ids, not names, so a non-zero visual becomes
  the animation `"visual <id>"`, lasting `until` the performer's next visual
  change or the next set's start, whichever comes first. A change to visual 0
  only ends the one before; restating the visual in force changes nothing.
- **Style (c10)** is carried as `{kind: "style", source: "<id>"}`. Every
  performer starts at the commonest style among the performers' count-0
  records (first seen wins a tie), so a style is emitted at count 0 only where
  it differs from that, then on each change. A later delta's style 0 with a
  counts byte is read as unchanged unless some performer's count-0 record
  holds style 0.

Corpus: 75 files; 5,918 facing, 4,423 equipment
(822 with `carry` unknown before Answer F; with it, 4,456 and none unknown), 4,354 animation and 4,967 style changes, for 3,843
performers (cast and supplemental) with no change out of order. In file 87, 48
performers turn to 180° at count 1 and back at count 29 (Answer A's open
point).

c22–c28, c45 and c53 are read nowhere: they never change and their meaning is
unknown.

## 3. Coordinate block encryption & record layout

Each `PG15` block is a **Base64-encoded AES-128-CBC ciphertext**. The scheme is
obfuscation, not per-file secrecy: the tool ships a single fixed key/IV pair,
reproduced in `src/crypto.ts`:

- Key (Base64): `pPc2H/OrnOmTW7LOCnSkBQ==`
- IV (Base64): `GHdnz7UQwnmCMM5Qy0Gu0w==`
- Cipher: `AES-128-CBC`, PKCS#5/7 padding.

Older documents may store the record string in plaintext; the reader tries to
decrypt and falls back to the raw string when the input isn't valid ciphertext.

The decrypted plaintext is a concatenation of fixed-width **39-character**
records, one per marker:

```
[0]      1 char    symbol / type marker (e.g. 'X')
[1..19)  18 chars  performer id (zero-padded decimal; parseInt to join to CST7)
[19..29) 10 chars  X coordinate (signed decimal, field units)
[29..39) 10 chars  Y coordinate (signed decimal, field units)
```

The block contains records for real performers **and** phantom reference markers
(e.g. the sample has 81 records but only 49 cast members). Cast members are
joined by id from `CST7`. Non-cast `X` records that are not reference geometry
are treated as **props** (see `src/props.ts`); the rest are dropped.

## 4. Timing: mapping sets to page frames

- `PG15` frames are indexed by count: frame `k` = positions at count `k`.
- `PTB7` gives each named set a `cumulativeCount`.
- That count is the set's **own** arrival. A set's formation is the `PG15` frame
  at its own count, and its page runs from the previous record's count to it —
  so the page's duration is the difference between them, and the formation shows
  at the end of the page (which is also how OpenMarch renders a page).
- A set's note and measure-range label describe how the show _arrives_ at it
  ("Move 12" on a set spanning 12 counts), not how it leaves.
- The opening formation is count 0 with no duration. Most exports carry a record
  for it; when one does not, an empty page is synthesized in its place.
- Frames keep coming after the last record (the sample's records run to count
  ~260 while frames run to 500), usually past the music. See "The show's end"
  below.

Reading the record's count as the _next_ set's start instead — with a trailing
page bolted on to absorb the last one — produces the same page count and the
same page numbers, so it looks right at a glance. What gives it away is that
every label, note, and set of coordinates lands one page late.

This is implemented in `deriveSetStartCounts` / `buildSets` in `document.ts`.

Product decisions that follow from it:

- A set is a subset when the source flags it as one (`DrillSet.isSubset`), not
  when its formation happens to match its neighbor's.
- The page list matches the source's own, set for set: every `PTB7` record is a
  page, so a file yields exactly its declared set count. Only the show's end
  (below) can add an `END` set or a closing-hold page after the last record.

**The show's end.** The show runs to its last frame, not to its last record.
In most exports nobody moves after the last record, and those frames are a
closing hold. In others the show is still moving there: of the 72 corpus files
with sets and frames, 52 hold still after the last record, 18 move, and 2 end on
it. The closing hold is the longest run of frames at the end of the show in
which every kept marker (cast, supplemental performer or prop) is within 0.1
step of its own spot on the final frame. It is measured against the final frame,
not frame to frame, so slow creep that adds up past 0.1 step is a move. A marker
with no record on a frame is not compared there. When the hold starts after the
last record, the reader adds a set named `END` on the hold's first frame, so the
move there is fitted like any other, and the hold follows it. The file has no
number for that set, so it is a subset of the last record's (`72` → `72A`, with
the hold `72B`) and the next part's numbers go on from the file's own. Otherwise the
hold follows the last record. The hold ends where the file's own count timing
ends: counts after the last `SYNC` timestamp are not part of the show, and with
no `SYNC` at all the hold is at most 8 counts. Its counts are `trailingCounts`.
Exports pad the frames to a round length: of the 88 corpus files, 34 have
exactly 500 frames, 11 have 300 and 10 have 700. In the 72 with sets and frames
the still frames after the last movement run 239 counts at the median and over
32 in 62 files, while `SYNC` times every frame in only 13 (2 have no `SYNC`). Timing that ends
before the last movement cuts the hold to nothing but never a move or the `END`
set; `SYNC` ends before the last movement in 20 files. `totalCounts` stays the
number of frames, so it can run past the show. The importer and the `.om` writer turn `trailingCounts` into a lettered
closing-hold page, as they do for a `.drl` show, where everyone stands on their
spot at the hold's first frame. Every hold frame is within 0.1 step of the final
spot, and so is the first, so during the hold the file can sit up to 0.2 step
from the hold page (0.035 at most in the corpus, in one file). Marker discovery
samples the final frame too (§2.6), so a prop that only moves in that last
stretch is kept. `findShowEnd` and `closingHoldStart` in `document.ts`;
measured over a private local corpus.

### OpenMarch import mapping

The desktop importer (`apps/desktop/src/drillImport/`) reads a `DrillShow` in
two steps: `planDrillImport` makes a plan with no database access, and
`writeDrillImport` writes it into an empty show in one transaction (one undo
step), through the same checked write functions the app's tools use. A drill
can also be added after an existing show's last page (`appendDrillImport.ts`).

- **Beats.** One beat per count after beat `0`, which stays page `0`'s
  zero-length beat. Beat position `p` covers count `p−1 → p`. Its duration is
  the `SYNC` interval for that count when the file has one, else `60 / tempo`
  of the move it belongs to. The audio lead-in is `SYNC`'s first timestamp.
- **Pages.** The first set is page `0`: its spots are the homes and its note is
  page `0`'s. A zero-count set straight after it is folded into the homes.
  Every later set is one page that starts on the beat after the previous set's
  count and lasts the set's counts, keeping its subset flag. A later
  zero-count set shares the page before it, whose move then lands on the
  zero-count set's spots. Counts after the last set become a lettered page
  (`72` → `72A`, or `72B` after an added `END`) where everyone holds; the last page's length is
  `last_page_counts`. Pages are named as OpenMarch numbers them, from the
  drill's first set number.
- **Page notes.** Pages have no name, so a set's name goes on the first line of
  its page's notes when it differs from the page's own name (never the added
  `END`), then the set's note and on-field text, then the continuity phrases
  tied to that set, each as `<labels>: <text>`. A phrase with no `setIndex`
  goes to the notes of each marcher it names instead.
- **Cast.** Performers become marchers, with drill numbers kept unique and
  sections matched to OpenMarch's (a guard to Color Guard, else "Other").
  Supplemental performers are not imported. When every member of a section
  has the same color (§2.7), the section's appearance gets that fill;
  "Other" never does.
- **Props.** Each prop becomes an item with its color. Its box is the size
  the file gives (§2.10.5), else the merged prop's inferred size
  (`docs/motion-model.md` §8), else half a unit square, in meters: width and
  height on the grid's x scale, depth on its y scale. A prop the file sizes
  with depth 0 (a flat panel, 560 of the 1 205 sized records) is given a
  quarter step of depth (`PANEL_DEPTH_STEPS`) so it draws; its width and
  height are kept. An item with no height is a floor item. A cast member with
  a shape model arrives as an item, never a marcher; adding a drill to a show
  matches it to an item by name. A merged prop starts at its angle and turns
  with its turn (`docs/motion-model.md` §8). A prop's turn is its Facing, so
  its starting angle is a lasting Facing Angle cue and each page that turns it
  by 0.5° or more gets one more, on the page's end beat with a transition as
  long as the move. On the show's last page, when there is no closing hold, the turn
  is written one beat earlier and finishes one count early, because no beat may
  be stored past the show's end.
- **Spots.** Source units become canvas pixels through the grid's steps per
  unit, counted as 22.5-inch steps and converted to the field's own step size.
  The canvas keeps the source's y direction.
- **Moves.** Each page with movement gets one move that takes everyone who
  changes spot, or walks a drawn path, to the page's spots. A drawn path becomes
  the marcher's (or item's) route, and a follow-the-leader group of marchers
  becomes one follow-the-leader trail; see
  [`docs/motion-model.md`](docs/motion-model.md) §5.
- **New Show only: field, field picture and audio.** When a show is started
  from a drill, the wizard's field is preset from the grid (`fieldForDrill` in
  `drillShowAssets.ts`): the template whose width and hashes match within half
  a step and whose depth matches within 1.5 steps (a drill tool's 84-step-deep
  field is the app's 85.33-step template), preferring one in 22.5-inch steps,
  else a custom grid field at the drill's size. A grid with no usable size
  leaves the wizard's field as chosen. The user can still change it. The
  surface picture becomes the field picture, turned on, and the file's audio
  becomes the show's selected audio unless the wizard was given music.
- **Cues.** `DrillShow.changes` become cues (`planDrillCues.ts`): a change on
  count `c` lands on beat `c + 1`, the cue compile's count `c`: the state at
  count 0 too, on beat 1, since beat 0 (page 0's, with no length) has no count
  and a cue on it is dropped. Added to a show, the state at count 0 lands on
  the lead-in's first count. A change on the show's last count, one past the
  stored beats, lands on the last beat. A facing
  is a one-count turn; equipment with a known `carry` is cut on its count,
  unless the performer already holds that kind of thing (a switch from one
  horn to another has no cue: an Equipment value names only the kind);
  performers who change the same way on one count share a cue. A `.3dz`
  visual (`"visual <id>"`) has no cue, nor has equipment whose `carry` is
  unknown: each is a notice on its page.
- **Sections from instruments.** The 3D View draws a marcher's section's
  instrument unless an Equipment cue names another piece, so a performer's
  first `instrument` (at count 0 or later) sets its section
  (`drillInstruments.ts`): Flute, Clarinet, Bass Clarinet, Alto Sax, Tenor
  Sax, Bari Sax, Trumpet, Mellophone, Baritone, Trombone, Tuba, Snare, Tenors,
  Bass Drum, Flag, Rifle. A section the file names that OpenMarch knows is
  kept when it holds the same kind of thing (a named Euphonium holding a
  baritone id stays a Euphonium). A sabre has no section: a sabre player is
  in the Rifle section, and its count-0 sabre is an Equipment cue on count 0
  (a sabre isn't the Rifle section's usual equipment), so it is drawn with a
  sabre from count 0. A switch between flag, rifle and sabre is an
  Equipment cue on its count, and the 3D View draws the piece it names (file
  87's flags draw rifles from count 17). Adding to a show, a matched marcher
  keeps its section, and its count-0 equipment is always cued. A march style
  has no cue either.
- **Notices.** What the import cannot keep exactly is returned as a notice.
  Per move: `pause`, `pace`, `curve` and `merged` (a walk its route can't
  reproduce is stored as an exact path and raises none); per page,
  `animation` and `equipment` (changes no cue carries). When adding to an
  existing show: `added` (a performer the show did not have) and `absent` (a
  marcher the drill does not have, who holds). For the whole show:
  `sizeInferred` (one notice, counting the props whose size the file does not
  hold; none in the corpus now that `VIS2` sizes every prop),
  `pictureNotApplied` (each picture a prop wears, labeled by the first prop
  wearing it, with how many do, since items have no picture yet),
  `pictureUnused` (each other picture but the surface, labeled by its role
  and number), `styleNotApplied` (one notice counting the march style changes
  left out) and `notCarried` (each `DrillShow.notCarried` code).

## 5. Coordinate system & units

- Origin is the **center of the field**; coordinates are in field units (steps).
- **X**: positive toward the audience's right; the sample field spans ±50.
- **Y**: positive toward the **front** (audience) sideline; the sample spans
  ±26.25, so `maxY` (+26.25) is the **front** sideline and `minY` (−26.25) is the
  back. This is the **opposite** of OpenMarch — mixing the two flips the show
  front-to-back — so the importer treats the source's _largest_ sideline value as
  the front (`sourceFrontSidelineUnits`).

OpenMarch, by contrast, uses canvas pixels with a top-left origin and measures
steps from the _center-front_ point, with Y trending negative toward the back
(top of the canvas).

The importer converts by the source grid's **true step size**, anchored on the
shared physical reference both tools agree on — the center of the front sideline
(the source's `maxY`):

- `xSteps = point.x * grid.stepsPerUnitX`
- `stepsFromCenterFront = (point.y - frontSidelineUnits) * grid.stepsPerUnitY`
  where `frontSidelineUnits = max(sidelinesY)`

See `toCanvas` in `apps/desktop/src/drillImport/planDrillImport.ts`. A marcher therefore
keeps its real step distance from the front sideline and the 50, so hashes land
exactly on their step counts and the back sideline falls at its true depth — it
is **not** stretched to match a differently-sized field template. (An affine
rectangle fit was tried first; it smeared coordinates by 1–3 steps whenever the
source and OpenMarch modeled the same field with slightly different numbers, e.g.
an 84-step-deep source grid onto OpenMarch's 85.33-step HS template.)

The importer places the drill on the field of the show it imports into
(`importDrill.ts` reads that show's field properties). Only the New Show flow
picks a field from the grid, as a preset the user can change (§4, "OpenMarch
import mapping").

## 6. Reader entry points

The package entry (`src/index.ts`) exports what the desktop importer uses, plus
the `.om` writer:

- `parseDrillPackage(buffer)` — unzip; read `package.ini`'s picture layers;
  parse the document; take the audio, the surface and every other picture with
  its role (§1, §2.7).
- `parseDrlDocument` and `followGroups` — the `.drl` reader (`FORMAT-DRL.md`).
- `drillPathToExactPath` — the drawn path to exact path conversion.
- `drillShowToOm(show)` — write a `DrillShow` as an OpenMarch `.om` show, with
  what `.om` has no field for in its `extras`
  ([`docs/motion-model.md`](docs/motion-model.md) §5).
- `frontSidelineUnits`, `backSidelineUnits`, `audioOffsetSecondsFromSync` and
  the `DrillShow` types.

Everything else, such as `parseDrillDocument` (the chunk stream into the
normalized model) and `fitMove` (the motion fitter), is reached from its module.

Inside `parseDrillDocument`, in the order it runs:

- `readGrid` (`document.ts`) — the `GRD1` tokens into `DrillGrid` (§2.5).
- `readCast`, `readSetList` (`document.ts`) — `CST7` and `PTB7` (§2.3, §2.4).
- `readPalette` (`appearance.ts`), `readContinuity` (`continuity.ts`),
  `readFieldObjects` (`text.ts`) — `COLR`, `COM2` and `PRP8` (§2.7, §2.9).
- `readSettings`, `readPictureSlots` (`settings.ts`) — `VIS2` and `PLS2`
  (§2.10); `settingsAtStart` and `propFacts` (`settingsModel.ts`) make the
  file-sized props.
- `src/crypto.ts` — the fixed-key AES-CBC coordinate-block decoder (Web Crypto,
  so it runs in both Node and the Electron renderer).
- `discoverMarkers` (`props.ts`) — props and supplemental performers (§2.6).
- `findShowEnd` (`document.ts`) and `buildSets` — the sets, with an `END` set
  when the show moves after its last set (§4).
- `mergeRigidProps` (`propGroups.ts`), `fillPaths`, `fillFollowGroups`
  (`src/motion/`) — merged props, drawn paths and follow-the-leader groups
  ([`docs/motion-model.md`](docs/motion-model.md)).
- `buildContinuity` (`continuity.ts`) — phrases tied to performers and sets.
- `settingsChanges` (`settingsModel.ts`, called from `package.ts`) — facing,
  equipment, visuals and march style into `DrillShow.changes` (§2.10.5).

`readPictureLayers` (`appearance.ts`) reads `package.ini` for
`parseDrillPackage`. The normalized output model (`DrillShow`) is defined in
`src/types.ts`. On the desktop side, `planDrillImport` and `fieldForDrill`
(`apps/desktop/src/drillImport/`) are where a `DrillShow` becomes a show (§4).

When an import fails or produces a wrong result, start at
[`docs/diagnosing-import-failures.md`](docs/diagnosing-import-failures.md)
rather than re-deriving the triage process — it covers the parser-vs-DB split
and the `dist/` vs `src/` gotcha.

## 7. Known mapping gaps & future work

The reader keeps what the file holds; these are the places where the file
lacks something, or OpenMarch has nowhere to put it. Rates are from the local
corpus of 88 files.

### What arrives

- **Motion.** Every count's position (§2.6) is fitted to the simplest drawn
  path that plays back within 1/100 of a step, and follow-the-leader groups are
  found from the motion. The app imports them as routes and trails; the `.om`
  writer writes exact paths. Limits are in
  [`docs/motion-model.md`](docs/motion-model.md) §7.
- **The show's end.** Shows run to their last frame, with an `END` set when
  someone still moves after the last named set (§4).
- **Props.** Placed objects arrive as props (classified by group, §2.6, and
  item 4 below), and so does every marker whose `VIS2` model is a shape,
  cast members included (§2.10.5). The file gives each such prop's width,
  height and depth, its shape id and the picture it wears. A prop whose facing
  at the start is not toward the audience starts turned that way
  (`propAngle`). The app makes each prop an item at that size and rotation; a
  prop wearing a picture the package holds is a generated box model wearing it,
  or for a round prop a cylinder; a sphere, dome, cone, pyramid, prism, tube,
  standing circle, ramp or stairs is a generated model of that shape, with its
  picture or without; and eight pit props wear a built-in front ensemble model
  (items 1 and 2). The `.om`
  extras carry each prop's size and its source, shape id, picture, parts,
  starting angle and turn, and each performer's worn picture (`wornImages`).
- **Facing, equipment, visuals and march style.** From `VIS2` (§2.10.5) into
  `DrillShow.changes`, equipment with its `instrument` (Answer F). The app
  makes cues of the facings and of equipment an Equipment cue carries (flag,
  rifle and sabre among them), and gives each marcher its instrument's section
  (a sabre player is in the Rifle section, with a sabre cue; a baton twirler
  the Twirler section and a drum major the Drum Major section, with no cue);
  equipment no cue carries (a baton, an air blade) is named in a notice; the
  `.om` extras carry every change, `instrument` included.
- **Colors.** Every marker's color, from `COLR` and byte 41 (§2.7). The app
  keeps them as section colors when a whole section shares one, and as the
  item's color for a prop.
- **Pictures and audio.** The surface becomes the field picture and the audio
  the show's music when a show is started from a drill. Every other picture
  is in `DrillShow.images` with its layer.
- **Continuity.** `COM2` phrases go to page notes when tied to one move, else
  to the marchers' notes (§4).
- **Text boxes.** All `PRP8` text arrives as page notes (§2.9).

### What does not

1. **Prop sizes only where `VIS2` has them.** Every sized `VIS2` record is
   on a shape model (1 205 records), and every prop in the corpus now takes
   its size from the file (§2.10.5). The order width, height, depth comes from
   one example (I). No corpus file reaches the inferred-size path: the 13
   files without `VIS2` have no frames and cannot be imported. A file with
   props but no `VIS2` would infer a merged prop's box from its markers and
   give a single-marker prop a default box; the import says so once
   (`sizeInferred`).

   **Shape ids: the catalog.** Each shape id is one row of a catalog in the
   desktop importer (`DRILL_PROP_CATALOG`, `drillPropShapes.ts`), so a call is
   changed or undone by editing that one row. **Every id is confirmed**
   (2026-11-29): the source application's own asset index, installed with it,
   lists each prop id with a name, a group and a default size. The catalog
   takes only those facts (which number is which kind of object, and its
   default size); its labels are our own generic wording, and every model the
   import draws is our own. The ids fall in four bands:

   | band  | type        | what the index holds                                                                                                                               |
   | ----- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
   | 120xx | shape props | 2D and 3D geometric shapes, 12001–12018; resizable, nearly always pictured                                                                         |
   | 122xx | pit props   | front ensemble instruments and accessories, 12201–12214, whole front ensemble layouts 12220–12223, a grand piano 12224; fixed size, never pictured |
   | 124xx | structure   | stages, podiums, arches, ramps, stairs, bleachers, wagons and benches, 12401–12423; resizable, rarely pictured                                     |
   | 130xx | custom      | add-ons installed on one machine, from 13001; they may differ from one installation to another                                                     |

   12000, 12200, 12400 and 13000 are "no prop" entries, and the 10000s are
   another, older list of the pit props that no file uses as a shape model;
   neither has a row. No custom id has one either: 13001 is whatever that
   installation added first, so every 130xx id is a "custom prop" by its band.

   Each row gives the type, a plain label, the base shape the import builds
   (`base`), how the file's size applies (`size`), where a picture goes
   (`picture`), whether it is drawn as its real shape (`drawsRealShape`), and
   the index's default size (`defaultSize`, width × height × depth, in yards
   like the file's sizes: a box is 0.914 yd). Notes on the rows:
   - **builds.** `box`, `panel` (a box the file gives no depth: a thin
     standing sheet, given a quarter step of depth) and `floor` (no height: a
     floor item) all build the same block, or the same picture box (item 2);
     the word says what the prop is. `cylinder`: a circle outline, raised into
     a cylinder in the 3D View, or a generated cylinder wearing its picture
     (on its top for one as thin as a floor piece, cut to the circle: the
     floor circle). The column's diameter is its width (the depth is made the
     same). `disc`, `sphere`, `dome`, `cone`, `pyramid3`, `pyramid4`,
     `prism`, `lyingPrism`, `tube`, `ramp` and `stairs` are models the import
     generates (`drillPropGeometry.ts`), sized from the file's width, height
     and depth, with or without a picture (item 2); their 2D outline is a
     circle for the round ones (sphere, dome, cone, tube) and a rectangle for
     the rest. `pit/<name>`: the item names the app's built-in front ensemble
     model in `items.model`, as equipment from the Front ensemble panel does;
     it draws at the model's own real size, and its 2D shape is the model's silhouette. No schema or IPC change:
     `items.model` takes a `pit/` id for any item kind. It stays a prop, not
     equipment, so it has no playing spot: performers stand at it where the
     drill puts them.
   - **Which way a ramp and stairs rise (I).** Neither the file nor the index
     says. The import has a ramp rise toward the back, away from the audience,
     at angle 0, low edge at the front: an inference, one line to change
     (`SLOPE_RISES_TOWARD`, `drillPropShapes.ts`). Stairs rise along their
     longer side (the depth on a tie), their treads spanning the shorter one,
     with one step per 7 in (0.178 m) of height, at least one: in one file
     two stairs 9 ft wide, 6 ft tall and 4.5 ft deep sit end to end along
     their width with a performer at the seam, and rising over the width is a
     34 degree slope where rising over the depth is 53. Stairs deeper than
     wide rise toward the back like a ramp. Stairs wider than deep rise toward
     the audience's right at angle 0 (`STAIRS_RISE_TOWARD`), the way that lifts
     that file's two stairs, turned 135 and -45 degrees, toward the seam
     between them: an inference from that one file, one line to change. A tube is drawn upright, its wall
     15% of its radius (our choice).
   - **size.** `file`: as the file gives it. `diameter`: the width is the
     diameter. `own`: the item keeps the file's footprint for its outline, but
     the model draws at its own size (a pit prop's size cannot change in the
     source either).
   - **picture.** `faces` and `wrap` as item 2. `none`: the source never puts
     a picture on a pit prop, so one a file names is not put on and is
     reported (`pictureNotApplied`). The corpus has none.
   - **Built-in models** dress a pit id whose index size, read as yards like
     the file's (§2.10.2), or whose one size seen in the files, is within 0.3 m (1 ft)
     on every side of a built-in's and is the same instrument: 12202
     `concert-bass-36`, 12203 `gong-32`, 12204 `marimba-4.3`, 12205
     `xylophone-3.5`, 12208 `vibraphone-3.0`, 12209 `synth-61`, 12212
     `chimes`, 12214 `drum-set-cage`. 12211, a pedal glockenspiel, keeps the
     xylophone as a stand-in: the built-in glockenspiel is 0.35 m (1.1 ft)
     narrower than it. 12207 (a timpani set) fits no single built-in: the
     timpani models are single drums. 12201 (a rack) is over the tolerance in
     height against the nearest rack model. The speakers, subwoofer, grand
     piano and the whole front ensemble layouts have no built-in. All of
     these stay blocks.
   - **Built-in podiums** dress 12406 and 12418, whose decks the names put at
     4 ft and 6 ft: `podium-tower-4ft` and `podium-rolling-6ft`. Matched by
     deck height, not by the outside size the pit props go by, since rails and
     stairs differ. They come in as equipment, at the built-in's own size, so
     a performer on one stands on its deck facing the band. The source's
     podiums resize and the built-ins don't, so one more than 0.3 m from its
     index size on any side stays a block. So does one that more than one
     performer comes within 0.3 m (1 ft) of, or that someone only walks past:
     everyone that near is stood on the deck. A dark one is the black
     built-in. One whose record gives no angle and that starts behind the
     middle of the field is turned to face it. A later turn is reported, as
     any prop's is, not made. A picture on a built-in podium is reported, not
     put on.
   - **Not drawn yet:** the tori, the pi shape, the torus knot, the arches,
     the interior room, tunnel, bleachers, quarter pipe, wagons, benches,
     tiered podiums (no built-in has tiers), the railed ramps and ramp
     bridges
     are blocks: what they are is known, their shape is not generated.
   - **Not in the catalog:** an id falls back by its band: 120xx a box
     wearing any picture ("unknown shape"), 122xx a block with no picture,
     124xx a box wearing any picture, 130xx a "custom prop", any other id a
     box. A prop with no shape id (a `.drl` prop) is a box and no stand-in.
   - **Stand-ins are said once, by kind.** Every prop not drawn as its real
     shape (a block, or a built-in of something similar), or that has no row,
     came in as a stand-in; the import says once how many, naming the
     commonest few kinds (`propsStandIn`, one notice per kind, counted as one
     notice about the whole show).
   - **Sizes (I).** The index's default sizes are in yards like the file's
     sizes: a prop the files hold at its default holds the index's numbers
     (12204 holds 2.372 × 1.18 × 0.912), sizes designers typed are round in
     yards and feet, and the instruments match real ones read as yards (the
     marimba 2.17 m wide, the vibraphone 1.46 m).

   Corpus (2026-11-29, 88 files; 1,172 props in 74): 1,039 props on rows drawn
   as their real shape, 133 stand-ins, none on a fallback. Real shapes: 12001 160, 12003 556,
   12004 8, 12005 4, 12006 210, 12008 7, 12009 9, 12404 9, 12409 20, and 56
   props dressed as their own built-in models (marimba 24, vibraphone 16,
   xylophone 8, drum set 8; 12211's 8 wear the xylophone as stand-ins);
   stand-ins: 12201 8, 12207 8, 12211 8, 12220 9, 12221 38, 12222 14, 12401
   28, 12410 4, 13001 16. 49 props in 29 picture-and-size groups got a
   generated shape (19 of the groups plain, with no picture), every one valid
   glTF and taken by the model import; 234 props are round (circles) in 45
   files. The corpus holds none of the ids the files had not shown before.

2. **A prop's picture is a box, a cylinder or a generated shape wearing it.**
   `VIS2` names the picture a prop wears (§2.7, §2.10) and the reader keeps it
   as `propImage`. The import makes each picture, at each size and shape props
   wear it, a model of that size wearing the picture and stores it as a show
   asset; each such prop's item names it. A generated shape (item 1) wears it
   as `drillPropGeometry.ts` says (a sphere wrapped round, a standing circle on
   both faces cut to the circle, a ramp on its slope), as a solid body like the
   cylinder's below, and is made plain in the prop's color when it wears no
   picture, since a block is not its shape; a box or a cylinder wearing none
   stays a block. A box wears it on the front and back of a prop that
   stands up and on top of a floor piece; a picture with see-through parts is
   cut out. A round prop (item 1) that stands up is a cylinder of the file's
   diameter and height wearing the picture wrapped once around its side, its
   ends meeting at the back, with caps; a round floor piece wears it on top.
   Its 2D outline is the circle of the file's diameter. The cylinder is a solid
   body under its picture: a see-through part shows the body, in the prop's own
   color when the file gives it one, else the caps' gray, so nothing on a round
   prop is see-through (the picture is filled with that color before it is
   wrapped, and props of one picture and size but two colors get two models).
   The solid body is inferred, **not confirmed**; a hollow tube seen through is
   one line away (`ROUND_PROP_BODY`, `drillPropShapes.ts`). Corpus: 37 round
   models for 210 props, each valid glTF.
   The picture's longer side is shrunk to 2 048 pixels, then the model
   import shrinks it to 1 024 (the stored size), with a 256-pixel copy for
   far views. A prop whose picture cannot be decoded or made into a model
   stays a plain box and is reported (`pictureNotApplied`), as is a prop
   added to a show that already has it (the show's own prop is kept). Every
   other picture, one no prop wears or a fabric, ground or floor-cover one, is
   reported (`pictureUnused`); the `.om` extras keep the owner by name. The
   picture a performer wears (`PLS2` kind 2, a uniform or costume by
   inference) is read (`wornImage` and `"picture"` changes, kept in the `.om`
   extras) but not imported, and is not called an unused prop picture, whether
   performers or supplemental performers wear it. The import says once how many
   performers wear one (`performerPictures`; 750 performers in 32 files),
   counting performers only: supplemental performers are left out of the show,
   so they are not in the number, and a picture only they wear is reported
   nowhere. A later change of a prop's model, size or picture is
   not carried: only the start is read (§2.10.5). Nor is a later facing: a prop
   the file turns keeps its starting facing, and the import says how many do
   (`propTurnNotApplied`).
3. **No floor-cover box.** `CVR1` is `u32 0` in every file (§2.7), and the one
   floor-cover picture in the corpus is in a file with no frames.
4. **Rigid props merge only when they move or turn.** A prop placed as several
   markers merges into one prop when the markers keep their distances and the
   group moves more than 0.8 step or turns more than 1°. No group in the local
   files does, so every prop there arrives as its separate markers, and no
   prop turns. A still object stays several small props.
5. **A prop's turn inside a page is eased, not per count.** The app stores one
   rotation per page, eased over the move, so a prop that turns at an even
   rate, or unevenly, within a page does not follow its counts there; nothing
   reports it. Turns during the closing hold are
   not written. On the show's last page with no closing hold, the turn
   finishes one count early (§4).
6. **Continuity ties to a set by count range in most phrases.** 71% of the
   phrases the reader keeps lie inside one move and land on its page; the
   rest span several moves, or lie outside every move, and go to each named
   marcher's notes. A phrase that names only props, or only performers
   without a marcher, and has no set, is dropped. A phrase that names only
   performers the plan does not have (supplemental performers, say) is
   dropped with no notice. When a drill is added after an existing show,
   continuity with no set for marchers the show already has is not written:
   only the marchers the drill adds get their notes. The phrase mask is not
   read.
7. **Files with no sets.** 16 of the 88 files read with no sets, 13 of them
   with no frames. They cannot be imported or written as a show; the importer
   stops with an error.
8. **Shapes, type-4 objects and other content.** `PRP8` shapes (17 files) and
   type-4 objects (a fixed box past the front sideline, 4 files, §2.9), and a
   non-empty `PRP1` text (3 files), are named in `notCarried` and reported
   once each.
9. **Facing, visuals and march style are carried with open points.** Facing
   comes from `VIS2` (§2.10), not the 69-byte `PG15` record, which zeroes it.
   Which raw value faces the audience and which way is the audience's right
   are likely, not settled (Answer A); file 87's half turns are unexplained.
   The counts a turn takes are not kept. Visuals arrive as ids
   (`"visual <id>"`) with no cue; march styles (c10, the owner's single or
   double time) are carried in `changes` with no cue (`styleNotApplied`). A
   facing under a mode that follows travel is resolved once, at the count it
   lands on, from that move's set-to-set direction; it does not follow later
   turns in the path. The 578 deltas that change only the facing mode emit
   nothing.
10. **No linkage or type.** No field names the marker a follower walks behind;
    tuple 0 says which markers one action formed and in what order. The
    69-byte record's marker type is zeroed, but a `VIS2` shape model marks a
    prop. A lone marker with no shape model is classified on position alone,
    which works on the files measured so far with a narrow margin: a reference
    tick drawn outside a sideline hugs it (1 step past), a staged prop sits
    further out (3 steps), and only those ~2 steps separate them. A named test
    in `props.test.ts` marks that boundary.
11. **Stable source ids → re-import / merge (needs a schema change).** The
    source gives each performer and set a stable `u64` id, used only as join
    keys. OpenMarch marchers have no place for an external id, so a re-import
    cannot merge with edits made since. An optional `external_id` on
    `marchers` (and likely `pages`) would allow it.
12. **Show title barely used.** `PRF3` yields the title; the app only offers it
    as the new show's name when none is typed, and the `.om` writer stores it
    as `info.title`. The rest of `PRF3` is unparsed (§2.2).
13. **Set names have no column.** They go on the first line of the page's notes
    (§4). Generated page numbers match the source's own set numbering, so only
    the measure range moves to the notes.
14. **Timing has no measures.** Beats come from `SYNC` (or 120 bpm), but no
    tempo or measure map exists in the file; measures would have to be
    inferred. `RMAP` is not one (§2.7).
15. **Appearance beyond color.** The 3D figurines, uniforms and instruments
    are built into the source app; the file carries only a selection (the
    `VIS2` model and equipment ids, from the `TxD1` catalog, §2.7, §2.10),
    never geometry. The figure model is not carried. `PTU1` (per-set note
    flags, not per performer) and `TLL2` timeline tracks are not read.

### Marker classification

Each page frame mixes cast performers, props and reference geometry. Cast
comes from `CST7`, less the cast members whose `VIS2` model is a shape, which
are props (§2.10.5); a non-cast marker with a shape model and a size is a prop
where it stands on the field or where a still prop can, and an `s` one always.
Other non-cast markers are classified by **symbol** (`s` vs `X`),
**movement** across the set frames and the final frame, and position for still
props. The position tests (on a sideline/endline, in the yard-number band near
a sideline, near field center, interior prop) are in real steps against the
grid's own landmarks (`src/coords.ts`, shared with the importer), so they hold
for any field size, unit or grid. A sideline ends at the endlines and an endline
at the sidelines, each a step past the corner, so a prop staged beside the field
and level with a line is not on it. Reference ticks can share coordinates with
real markers on a single frame; they are dropped by stable id and still
position even when overlapping.

The position tests are only the first pass. **The verdict is then taken for the
whole group** (the tuple-0 id on the marker's first frame, §2.6): if any marker
in a group reads as a prop, all of them are. Position alone provably cannot
decide — a prop in one show and a reference dot in another sit at
byte-identical coordinates, and a placed platform line can run its middle unit
across field center and its far end past the sideline band. Groups where
nothing reads as a prop (sideline ticks, yard-number arcs, center dots) are
dropped whole.

Two position tests were measured against real props rather than assumed:

- The **yard-number band** reaches 16 steps from center, not 24: the widest
  reference tick in that band sits at 14 steps, while a prop parked on the 35
  sits at 24. It applies only on the field (plus the line itself), since the
  band is painted on the surface.
- **Props are not confined to the field interior.** Backdrops, scrims and pit
  equipment stand off the field, in practice past the front sideline, so a
  marker up to 6 steps past a line still qualifies. The old rule required
  props to sit 10 steps inside the sidelines, which dropped every staged prop.
  A marker with a shape model and a size is not held to the 6 steps (§2.10.5).

Measured together: one export went from 7 of 11 props to 11 of 11, with no
change to the other export. Front ensemble performers listed in `CST7` import
with their drill labels; performers only present in page frames (`s`, not
cast) import as supplemental performers with generated labels, which the app
leaves out and the `.om` writer keeps.
