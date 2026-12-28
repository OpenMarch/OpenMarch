import { hasContent, readPalette } from "./appearance";
import { BinaryReader, BinaryReaderError } from "./binaryReader";
import {
    buildContinuity,
    readContinuity,
    type ContinuityPhrase,
} from "./continuity";
import { decodeCoordinateBlock } from "./crypto";
import type {
    DrillAudioSync,
    DrillContinuity,
    DrillFieldBorder,
    DrillGrid,
    DrillPerformer,
    DrillPoint,
    DrillSet,
    DrillTracks,
} from "./types";
import { parseDrillLabel } from "./label";
import { fillPaths } from "./motion/fillPaths";
import { fillFollowGroups } from "./motion/followTheLeader";
import { mergeRigidProps } from "./propGroups";
import { discoverMarkers, type CoordinateRecord } from "./props";
import {
    readPictureSlots,
    readSettings,
    type PictureSlot,
    type SettingsRecord,
} from "./settings";
import {
    markersTurningLater,
    propFacts,
    settingsAtStart,
    wornImageOf,
} from "./settingsModel";
import { readAudioSync } from "./sync";
import { readFieldObjects, type DrillFieldText } from "./text";

/** Number of characters describing a single performer in a coordinate block. */
const RECORD_LENGTH = 39;
/** Size in bytes of a per-performer entry in a page's binary record table. */
const PAGE_RECORD_BYTES = 69;

const MAGIC = "3DJV";

/** A drill document from an older version of its app, whose cast and frames this reader can't read */
export class OlderDrillFormatError extends Error {
    constructor() {
        super(
            "This drill was saved by an older version of its app. Open it there, save it again and import the new file.",
        );
        this.name = "OlderDrillFormatError";
    }
}

/**
 * Result of walking the drill document. Coordinates for each set are keyed by
 * performer id and expressed in the source tool's field units.
 */
export interface DrillDocument {
    title?: string;
    performers: DrillPerformer[];
    props: DrillPerformer[];
    supplemental: DrillPerformer[];
    sets: DrillSet[];
    /** The number the source prints for the first set, less any letter. See {@link firstSetNumber}. */
    firstSetNumber?: number;
    /** The first set's letter, when it has one. See {@link firstSetLetter}. */
    firstSetLetter?: string;
    field: DrillFieldBorder;
    grid: DrillGrid;
    /**
     * Show-level production notes (a closing credit / thank-you block). Authors
     * conventionally type these into the final set's note after a blank line;
     * this is that trailing block, split out from the set's own move note.
     */
    productionNotes?: string;
    /** Total number of counts (page frames) in the show. */
    totalCounts: number;
    /**
     * Frames after the last set in which everyone holds within 0.1 step of
     * their final spot, up to where the file's count timing ends (at most 8
     * with none): the show's closing hold. Undefined when the show ends on its
     * last set. See {@link findShowEnd}.
     */
    trailingCounts?: number;
    /** Per-count audio timestamps from `SYNC`, when present. */
    audioSync?: DrillAudioSync;
    /** Every kept marker's position at every count. Only readers with per-count data fill it. */
    tracks?: DrillTracks;
    /** Degrees each merged prop has turned since count 0, per count. See {@link mergeRigidProps}. */
    propTurns?: Record<string, (number | null)[]>;
    /** The show's palette as CSS rgb() strings, in file order. */
    palette?: string[];
    /** Written move instructions and who they are for. */
    continuity?: DrillContinuity[];
    /** Fixed codes for things the file holds that are not carried, e.g. "FAB1". */
    notCarried?: string[];
    /**
     * The per-marker settings, one entry per `VIS2` chunk the reader could read, in count order:
     * the count of the page frame the chunk follows. Absent when the file has none.
     */
    settings?: { count: number; records: SettingsRecord[] }[];
    /** The `PLS2` picture slots the settings' picture slot numbers point into. */
    pictureSlots?: PictureSlot[];
}

/**
 * Chunks the reader does not carry, in the order {@link DrillDocument.notCarried} names them. A
 * file names one only when the chunk holds something ({@link hasContent}). `PLS2` is never named:
 * its pictures are carried as the package's images, and only its slot and kind numbers are not.
 */
const NOT_CARRIED_CHUNKS = ["FAB1", "PRP1", "CVR1"] as const;

/** Sentinel grid used when a document lacks a readable `GRD1` chunk. */
const EMPTY_GRID: DrillGrid = {
    border: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    stepsPerUnitX: 1,
    stepsPerUnitY: 1,
    stepInches: 22.5,
    sidelinesY: [],
    hashesY: [],
    yardLinesX: [],
    measurementSystem: "imperial",
};

interface ParsedSet {
    id: string;
    name: string;
    /** Cumulative count at which the set is reached. */
    cumulativeCount: number;
    notes?: string;
    /**
     * The source's own subset marker: when true, *this* set is a labeled subset
     * (a hold/continuation like `12A`). Read from the record trailer; see
     * {@link readSetList} and {@link buildSets}.
     */
    isSubset: boolean;
    /**
     * The marker byte itself: `0` for none. On the first set it is which letter (`1` A, `2` B); a
     * later lettered set holds `1` whatever its letter.
     */
    letter: number;
}

/**
 * Parses the binary drill document (the inner file of an interchange package)
 * into a normalized model.
 */
export async function parseDrillDocument(
    bytes: Uint8Array,
): Promise<DrillDocument> {
    return (await parseDrill(bytes)).document;
}

/**
 * Every page frame's decoded marker records, one entry per count. Reads the
 * same frames {@link parseDrillDocument} does; for tests and diagnostics that
 * look at the records themselves.
 */
export async function readDrillPageFrames(
    bytes: Uint8Array,
): Promise<{ records: ReadonlyMap<string, CoordinateRecord> }[]> {
    return (await parseDrill(bytes)).pages;
}

async function parseDrill(
    bytes: Uint8Array,
): Promise<{ document: DrillDocument; pages: PageFrame[] }> {
    const reader = new BinaryReader(bytes);
    if (reader.remaining < 4 || reader.ascii(4) !== MAGIC) {
        throw new Error("Not a recognized drill document");
    }
    reader.seek(0);

    let title: string | undefined;
    let performers: DrillPerformer[] = [];
    let setListPayload: Uint8Array | undefined;
    let grid: DrillGrid = EMPTY_GRID;
    let audioSync: DrillAudioSync | undefined;
    // Older documents' frames (PG11) hold plain positions, so come already read
    const rawPages: (RawPageFrame | PageFrame)[] = [];
    const fieldText: DrillFieldText[] = [];
    let hasShapes = false;
    let hasType4 = false;
    let palette: string[] | undefined;
    const phrases: ContinuityPhrase[] = [];
    const chunksNotCarried = new Set<string>();
    const settings: { count: number; records: SettingsRecord[] }[] = [];
    let settingsRejected = false;
    let pictureSlots: PictureSlot[] | undefined;
    // An older document's cast and frames (CST6, PAGE), which this reader doesn't read
    let olderFormat = false;

    while (reader.remaining >= 4) {
        const tag = reader.ascii(4);

        if (tag === "END.") break;

        if (tag === "PG15") {
            rawPages.push(readPageFrame(reader));
            continue;
        }
        if (tag === "PG11") {
            rawPages.push(readPlainPageFrame(reader));
            continue;
        }
        if (tag === "SEL2") {
            skipChunk(reader);
            continue;
        }

        // Every other chunk is `tag + i32 length + payload`.
        if (reader.remaining < 4) break;
        const length = reader.i32();
        if (length < 0 || length > reader.remaining) break;
        const payload = reader.slice(length);

        switch (tag) {
            case "PRF3":
                title = readTitle(payload);
                break;
            case "CST7":
                performers = readCast(payload);
                break;
            case "PTB7":
                // Read once the frames are counted: they bound the set counts
                setListPayload = payload;
                break;
            case "GRD1":
                grid = readGrid(payload, reader.position - length) ?? grid;
                break;
            case "SYNC":
                audioSync = readAudioSync(payload) ?? audioSync;
                break;
            case "COLR":
                palette = readPalette(payload);
                break;
            case "COM2":
                phrases.push(...readContinuity(payload));
                break;
            case "FAB1":
            case "PRP1":
            case "CVR1":
                if (hasContent(payload)) chunksNotCarried.add(tag);
                break;
            case "VIS2": {
                // Follows the page frame of the count it applies to, as PRP8 does
                const records = readSettings(payload);
                if (records) {
                    settings.push({
                        count: Math.max(0, rawPages.length - 1),
                        records,
                    });
                } else {
                    settingsRejected = true;
                }
                break;
            }
            case "PLS2":
                pictureSlots = readPictureSlots(payload);
                break;
            case "PRP8": {
                // Interleaved with the page frames: the chunk follows the frame
                // it annotates, so the last frame read is that formation.
                const objects = readFieldObjects(payload, rawPages.length - 1);
                fieldText.push(...objects.texts);
                hasShapes ||= objects.hasShapes;
                hasType4 ||= objects.hasType4;
                break;
            }
            case "CST6":
            case "PAGE":
                olderFormat = true;
                break;
            default:
                // Unhandled chunk (playlist, editor state, etc.).
                // Page frames (PG15) are often interleaved with PRP8/SEL2/VIS2, so
                // we must not stop after the first page — keep scanning to END.
                break;
        }
    }

    // Half of it in the older format is no show either: a cast with no spots, or spots with no cast
    if (olderFormat && (performers.length === 0 || rawPages.length === 0))
        throw new OlderDrillFormatError();
    const pages = await Promise.all(
        rawPages.map((frame) =>
            "block" in frame ? decodePageFrame(frame) : frame,
        ),
    );
    const parsedSets = setListPayload
        ? readSetList(setListPayload, pages.length)
        : [];
    const castIds = new Set(performers.map((p) => p.id));
    // A marker whose settings give it a shape model and a size is a prop, cast or not
    const facts = shapePropFacts(settings, pictureSlots ?? [], grid);
    const castProps = performers.filter((p) => facts.has(p.id));
    performers = performers.filter((p) => !facts.has(p.id));
    const boundaries = deriveSetStartCounts(parsedSets, pages.length);
    // The show runs to its final frame (see findShowEnd), so discovery samples
    // it too: a prop that moves, or first appears, after the last named set
    const lastFrame = pages.length - 1;
    const { props, supplemental } = discoverMarkers(
        pages,
        castIds,
        grid,
        lastFrame >= 0 && boundaries.at(-1) !== lastFrame
            ? [...boundaries, lastFrame]
            : boundaries,
        new Set([...facts.keys()].filter((id) => !castIds.has(id))),
    );
    const markerIds = new Set([
        ...castIds,
        ...props.map((p) => p.id),
        ...supplemental.map((p) => p.id),
    ]);
    const tracks = buildTracks(pages, markerIds);
    const showEnd =
        parsedSets.length > 0 && pages.length > 0
            ? findShowEnd(
                  tracks,
                  grid,
                  boundaries.at(-1)!,
                  pages.length,
                  audioSync?.timestamps.length ?? 0,
              )
            : {};
    const sets = buildSets(
        parsedSets,
        pages,
        markerIds,
        fieldText,
        showEnd.endCount,
    );
    for (const prop of props) Object.assign(prop, facts.get(prop.id));
    // Markers placed as one rigid object become one prop, before its centroid track is fitted.
    // A cast member that is a prop keeps its own label, so it is added after the renumbering
    const propTurns = mergeRigidProps(
        props,
        sets,
        tracks,
        firstRecords(pages, props),
        grid,
    );
    for (const prop of castProps) Object.assign(prop, facts.get(prop.id));
    props.push(...castProps);
    // After the added END set, so its move is fitted too
    fillPaths(sets, tracks, grid);
    // Only performers walk a follow-the-leader; props never join one
    const performerTracks: DrillTracks = {};
    for (const { id } of [...performers, ...supplemental]) {
        if (tracks[id]) performerTracks[id] = tracks[id];
    }
    fillFollowGroups(sets, performerTracks, grid);
    const productionNotes = extractProductionNotes(sets);
    // The picture each performer wears at the start, as a prop's is named
    const start = settingsAtStart(settings);
    for (const p of [...performers, ...supplemental]) {
        const image = wornImageOf(start.get(p.id), pictureSlots ?? []);
        if (image !== undefined) p.wornImage = image;
    }
    const kept = [...performers, ...supplemental, ...props];
    if (palette) colorMarkers(kept, pages, palette);
    // A cast member that is a prop is not one the continuity is for
    const continuity = buildContinuity(
        phrases,
        kept.filter((marker) => !castProps.includes(marker)),
        sets,
    );
    const notCarried = [
        ...(hasShapes ? ["shapes"] : []),
        ...(hasType4 ? ["PRP8 type 4"] : []),
        ...NOT_CARRIED_CHUNKS.filter((tag) => chunksNotCarried.has(tag)),
        ...(settingsRejected ? ["VIS2"] : []),
    ];
    const document: DrillDocument = {
        title,
        performers,
        props,
        supplemental,
        sets,
        firstSetNumber: setListPayload
            ? firstSetNumber(setListPayload, parsedSets)
            : undefined,
        firstSetLetter: firstSetLetter(parsedSets),
        field: grid.border,
        grid,
        productionNotes,
        totalCounts: pages.length,
        trailingCounts: showEnd.trailingCounts,
        audioSync,
        tracks,
        propTurns: Object.keys(propTurns).length > 0 ? propTurns : undefined,
        palette,
        continuity: continuity.length > 0 ? continuity : undefined,
        notCarried: notCarried.length > 0 ? notCarried : undefined,
        ...(settings.length > 0 ? { settings } : {}),
        ...(pictureSlots ? { pictureSlots } : {}),
    };
    return { document, pages };
}

type ShapePropFacts = NonNullable<ReturnType<typeof propFacts>> &
    Pick<DrillPerformer, "propTurnsLater">;

/** Each marker whose settings at count 0 make it a prop the file sizes, by id: its prop facts. */
function shapePropFacts(
    settings: { count: number; records: SettingsRecord[] }[],
    slots: PictureSlot[],
    grid: DrillGrid,
): Map<string, ShapePropFacts> {
    const facts = new Map<string, ShapePropFacts>();
    const turning = markersTurningLater(settings);
    for (const [id, record] of settingsAtStart(settings)) {
        const fact = propFacts(record, slots, grid);
        if (fact)
            facts.set(id, {
                ...fact,
                ...(turning.has(id) ? { propTurnsLater: true } : {}),
            });
    }
    return facts;
}

/**
 * Sets each marker's color to `palette[byte 41]` of its record on the first frame that carries
 * it. A merged prop keeps its first marker's id, so it takes that marker's color. No color when
 * the marker is on no frame or its index is past the palette.
 */
function colorMarkers(
    markers: DrillPerformer[],
    pages: PageFrame[],
    palette: string[],
): void {
    const records = firstRecords(pages, markers);
    for (const marker of markers) {
        const index = records.get(marker.id)?.colorIndex;
        const color = index === undefined ? undefined : palette[index];
        if (color) marker.color = color;
    }
}

/** Each marker's record on the first frame that carries it. */
function firstRecords(
    pages: PageFrame[],
    markers: DrillPerformer[],
): Map<string, CoordinateRecord> {
    const records = new Map<string, CoordinateRecord>();
    for (const page of pages) {
        for (const { id } of markers) {
            const record = page.records.get(id);
            if (record && !records.has(id)) records.set(id, record);
        }
    }
    return records;
}

/**
 * Splits a closing production note off the final set's note. The author's move
 * note and their show credit share the last set's single note field, separated
 * by a blank line; everything after the first blank line is treated as the
 * show-level note and removed from the set. Returns undefined when the last set
 * has no note or no blank-line split.
 */
function extractProductionNotes(sets: DrillSet[]): string | undefined {
    // The closing credit lives on the last set that actually has a note; a
    // trailing closing-hold page carries none, so skip past it.
    const last = [...sets].reverse().find((s) => s.notes);
    if (!last?.notes) return undefined;

    const blankLine = last.notes.match(/\n[ \t]*\n/);
    if (blankLine?.index === undefined) return undefined;

    const head = last.notes.slice(0, blankLine.index).trim();
    const tail = last.notes.slice(blankLine.index + blankLine[0].length).trim();
    if (!tail) return undefined;

    last.notes = head.length > 0 ? head : undefined;
    return tail;
}

interface PageFrame {
    /** marker id -> decoded coordinate record for this single count. */
    records: Map<string, CoordinateRecord>;
}

/** A page frame's performer count and still-encoded coordinate block. */
interface RawPageFrame {
    count: number;
    block: string;
    /**
     * The id and slot tuples of each marker's 69-byte record (§2.6), positionally
     * aligned with the coordinate block: entry `i` describes the same marker as
     * coordinate record `i`.
     */
    tuples: MarkerTuples[];
}

/** Tuples 0 and 1 of one marker's record, ids as 16 hex chars. */
interface MarkerTuples {
    formGroupId: string;
    formSlot: number;
    createGroupId: string;
    createSlot: number;
    /** Undefined when the record is cut short before byte 41. */
    colorIndex?: number;
}

/** Offsets of the two `(u64 id, u16 slot)` tuples read from a 69-byte marker record (§2.6). */
const FORM_ID_OFFSET = 0;
const FORM_SLOT_OFFSET = 8;
const CREATE_ID_OFFSET = 10;
const CREATE_SLOT_OFFSET = 18;
/** Byte 41: the marker's 0-based palette index (FORMAT.md §2.7). */
const COLOR_INDEX_OFFSET = 41;
/** Width of a tuple's id: all 8 bytes, as 16 hex characters. */
const TUPLE_ID_BYTES = 8;

function hexId(table: Uint8Array, start: number): string {
    let id = "";
    for (let b = 0; b < TUPLE_ID_BYTES; b++) {
        id += table[start + b]!.toString(16).padStart(2, "0");
    }
    return id;
}

/**
 * Reads tuples 0 and 1 (§2.6) and the palette index out of each entry of a page frame's binary marker
 * table. Markers one action formed share tuple 0's id on that frame;
 * {@link discoverMarkers} takes it from each marker's first frame, where a
 * placed object's markers share it, to classify the object as a whole instead
 * of marker by marker. Tuple 1 is nearly fixed per marker.
 *
 * The table is positionally aligned with the coordinate block — entry `i` and
 * coordinate record `i` are the same marker — so the ids need no join key.
 */
function readMarkerTuples(table: Uint8Array, count: number): MarkerTuples[] {
    const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
    const tuples: MarkerTuples[] = [];
    for (let i = 0; i < count; i++) {
        const at = i * PAGE_RECORD_BYTES;
        if (at + CREATE_SLOT_OFFSET + 2 > table.length) break;
        tuples.push({
            formGroupId: hexId(table, at + FORM_ID_OFFSET),
            formSlot: view.getUint16(at + FORM_SLOT_OFFSET),
            createGroupId: hexId(table, at + CREATE_ID_OFFSET),
            createSlot: view.getUint16(at + CREATE_SLOT_OFFSET),
            colorIndex: table[at + COLOR_INDEX_OFFSET],
        });
    }
    return tuples;
}

/** Skips a `tag + i32 length + payload` chunk; a negative or oversized length throws. */
function skipChunk(reader: BinaryReader): void {
    const length = reader.i32();
    reader.skip(length);
}

/**
 * A page frame is one count's worth of positions:
 * `i32 length, u16 stride, u16 count, count*69 record bytes, u16 blockLen, block`.
 * The declared length is unreliable (it overcounts the trailing block by two
 * bytes), so we advance strictly by the content we read.
 */
function readPageFrame(reader: BinaryReader): RawPageFrame {
    reader.i32(); // declared length (unreliable, ignored)
    reader.u16(); // record stride
    const count = reader.u16();
    const table = reader.slice(count * PAGE_RECORD_BYTES);
    const blockLength = reader.u16();
    const block = reader.ascii(blockLength);
    return { count, block, tuples: readMarkerTuples(table, count) };
}

/** Where a `PG11` record keeps what `PG15` spreads over its table and its block (FORMAT.md §2.6.1) */
const PLAIN_ID_OFFSET = 0;
const PLAIN_FORM_ID_OFFSET = 8;
const PLAIN_FORM_SLOT_OFFSET = 16;
const PLAIN_CREATE_ID_OFFSET = 18;
const PLAIN_CREATE_SLOT_OFFSET = 26;
const PLAIN_SYMBOL_OFFSET = 52;
const PLAIN_X_OFFSET = 53;
const PLAIN_Y_OFFSET = 57;

/**
 * `PG11`, the page frame of older documents: `i32 length, u16 stride, u16 count`, then `count`
 * records of `stride` bytes laid out as the source tool keeps a marker in memory, each with the
 * marker's id and its position as two `f32`. There is no coordinate block. Throws when the chunk
 * runs past the document or its records are too short to hold a position, as a cut-short `PG15`
 * does: reading on would import a show with its end missing.
 */
function readPlainPageFrame(reader: BinaryReader): PageFrame {
    const start = reader.position;
    const unreadable = () =>
        new BinaryReaderError("unreadable PG11 frame", start);
    const length = reader.i32();
    if (length < 4 || length > reader.remaining) throw unreadable();
    const payload = reader.slice(length);
    const view = new DataView(
        payload.buffer,
        payload.byteOffset,
        payload.byteLength,
    );
    const stride = view.getUint16(0);
    const count = view.getUint16(2);
    if (stride <= PLAIN_Y_OFFSET + 4 || 4 + stride * count > length)
        throw unreadable();
    const records = new Map<string, CoordinateRecord>();
    for (let i = 0; i < count; i++) {
        const at = 4 + i * stride;
        const x = view.getFloat32(at + PLAIN_X_OFFSET);
        const y = view.getFloat32(at + PLAIN_Y_OFFSET);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const id = String(view.getBigUint64(at + PLAIN_ID_OFFSET));
        records.set(id, {
            id,
            symbol: String.fromCharCode(payload[at + PLAIN_SYMBOL_OFFSET]!),
            point: { x, y },
            formGroupId: hexId(payload, at + PLAIN_FORM_ID_OFFSET),
            formSlot: view.getUint16(at + PLAIN_FORM_SLOT_OFFSET),
            createGroupId: hexId(payload, at + PLAIN_CREATE_ID_OFFSET),
            createSlot: view.getUint16(at + PLAIN_CREATE_SLOT_OFFSET),
        });
    }
    return { records };
}

/** Decrypts a page frame's coordinate block into per-marker records. */
async function decodePageFrame({
    count,
    block,
    tuples,
}: RawPageFrame): Promise<PageFrame> {
    const decoded = await decodeCoordinateBlock(block);
    const records = new Map<string, CoordinateRecord>();
    for (let i = 0; i < count; i++) {
        const start = i * RECORD_LENGTH;
        const record = decoded.slice(start, start + RECORD_LENGTH);
        if (record.length < RECORD_LENGTH) break;
        const symbol = record[0]!;
        const id = String(parseInt(record.slice(1, 19), 10));
        const x = parseFloat(record.slice(19, 29));
        const y = parseFloat(record.slice(29, 39));
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        // The marker table is positionally aligned with this block, so entry i
        // describes this same marker.
        records.set(id, { id, symbol, point: { x, y }, ...tuples[i] });
    }
    return { records };
}

/** `PRF3`: `u16 titleLen, title, ...`. */
function readTitle(payload: Uint8Array): string | undefined {
    const reader = new BinaryReader(payload);
    const length = reader.u16();
    if (length === 0 || length > reader.remaining) return undefined;
    return reader.utf8(length) || undefined;
}

/**
 * `CST7`: `u16 count`, then per performer: `u64 id, u32 labelLen, label,
 * u16 nameLen, name, 6 reserved bytes`. `name` is the performer's
 * instrument/section label assigned by the source tool (e.g. "Piccolo",
 * "Guard"), kept as `section` when it is not empty. Older exports always have
 * `nameLen === 0`, making this a strict generalization of the previous flat
 * "8 reserved bytes" reading, not a breaking change.
 */
export function readCast(payload: Uint8Array): DrillPerformer[] {
    const reader = new BinaryReader(payload);
    const count = reader.u16();
    const performers: DrillPerformer[] = [];
    for (let i = 0; i < count && reader.remaining > 0; i++) {
        const id = reader.u64String();
        const labelLength = reader.u32();
        const label = reader.ascii(labelLength);
        const nameLength = reader.u16();
        const section = reader.utf8(nameLength);
        reader.skip(6);
        const parsed = parseDrillLabel(label);
        performers.push({
            id,
            label,
            drill_prefix: parsed.drill_prefix,
            drill_order: parsed.drill_order,
            ...(section ? { section } : {}),
        });
    }
    if (performers.length < count) {
        console.warn(
            `readCast: expected ${count} performers from CST7 but only recovered ${performers.length}; the record layout may have drifted further.`,
        );
    }
    return dedupeBareNumericLabels(performers);
}

/**
 * Disambiguates performers whose label carried no section prefix at all
 * ({@link parseDrillLabel}'s `drill_prefix: "-"` case). Some exporters number
 * performers with bare digits — several sections each restarting their own
 * numbering at 1 is common — so distinct performers can legitimately share the
 * same digits. Every performer still needs a unique `(drill_prefix,
 * drill_order)` pair downstream: OpenMarch's `marchers` table enforces that
 * uniqueness, and a batch import of a colliding cast fails entirely.
 *
 * Performers that don't collide keep the plain `"-"` prefix. Performers that
 * do collide on the same numeral get `"1-", "2-", "3-", ...` (1-based, in file
 * order) in place of `"-"`; `drill_order` is left as the original numeral so
 * the true source number stays visible in every case.
 */
function dedupeBareNumericLabels(
    performers: DrillPerformer[],
): DrillPerformer[] {
    const groups = new Map<number, number>();
    for (const p of performers) {
        if (p.drill_prefix !== "-") continue;
        groups.set(p.drill_order, (groups.get(p.drill_order) ?? 0) + 1);
    }

    const seen = new Map<number, number>();
    return performers.map((p) => {
        if (p.drill_prefix !== "-" || (groups.get(p.drill_order) ?? 0) <= 1) {
            return p;
        }
        const index = (seen.get(p.drill_order) ?? 0) + 1;
        seen.set(p.drill_order, index);
        return { ...p, drill_prefix: `${index}-` };
    });
}

/**
 * A candidate byte layout for a `PTB7` set record. The record shape is
 * consistent within a file but drifts between exporter builds, so we detect it
 * per file instead of hard-coding one (see {@link readSetList}).
 */
interface SetLayout {
    /** Reserved bytes between the cumulative count and the title length. */
    skip: number;
    /**
     * Width of the title length prefix: always a u16. A one-byte prefix after
     * `skip` reserved bytes reads the same as a u16 after `skip - 1` (titles are
     * at most 64 bytes, and the reserved bytes are zero), so it adds no shape
     * except a one-byte length straight after the count. No export uses that,
     * and allowing it let a u32 note length swallow a short name's u16 length
     * and the name: `"1"` read as an empty name with the note `"1"`.
     */
    title: 2;
    /** Width of the move-note length prefix. */
    note1: 1 | 2 | 4;
    /** Width of the secondary-note length prefix; 0 when the field is absent. */
    note2: 0 | 1 | 2 | 4;
    /**
     * Further note slots beyond the second, each prefixed like `note2`. Exports
     * carry up to five (`PTU1` names them `Note 1`…`Note 5`); most sets fill only
     * the first one or two, so the extra slots are usually empty.
     */
    extraNotes: number;
    /** Reserved bytes after the notes. */
    trailer: number;
}

/**
 * The subset marker sits a fixed distance from a record's end (5 bytes),
 * regardless of how the reserved bytes are split between `skip` and `trailer`.
 * Reading it from the end makes detection robust to that ambiguity.
 */
const SUBSET_MARKER_FROM_END = 5;

const PRINTABLE = /^[\x20-\x7e]*$/;
/** Control bytes that never appear in human-authored notes (tab/LF/CR allowed). */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0e-\x1f]/;

/**
 * The number of the page the show opens on, as the source numbers its sets: `PTB7`'s first `u16`.
 * A drill in parts starts each part where the last one left off, whether or not its sets are
 * named, so this is the only place the number always is. When the first set is lettered (`43A`)
 * the field holds the number after it (`44`), so one is taken off. When no record sits on count 0
 * the opening page is one the reader adds before the first set, so one is taken off there too.
 * Shows start on a set 0 or a set 1 as their designer likes; 0 is a number like any other.
 * Undefined when there are no sets.
 */
export function firstSetNumber(
    payload: Uint8Array,
    parsedSets: readonly Pick<ParsedSet, "letter" | "cumulativeCount">[],
): number | undefined {
    const first = parsedSets[0];
    if (!first || payload.length < 2) return undefined;
    const number = new BinaryReader(payload).u16();
    const before = isLetter(first.letter) || first.cumulativeCount !== 0;
    return before ? Math.max(0, number - 1) : number;
}

/**
 * The letter of the page the show opens on (`A` for `43A`): a part that starts where the last one
 * left off can start on a lettered set. When no record sits on count 0 the opening page is one the
 * reader adds before the first set, so it has the letter before (`A` when the first set is `43B`,
 * none when it is `43A`). Undefined when it has none.
 */
export function firstSetLetter(
    parsedSets: readonly Pick<ParsedSet, "letter" | "cumulativeCount">[],
): string | undefined {
    const first = parsedSets[0];
    if (!first || !isLetter(first.letter)) return undefined;
    const letter = first.letter - (first.cumulativeCount === 0 ? 0 : 1);
    return letter > 0 ? String.fromCharCode(64 + letter) : undefined;
}

/**
 * Whether a marker byte can be a letter. In a set list whose records' shape is only nearly right
 * the byte can be one of a note's characters instead. Those are all past 26 but a tab or a line
 * break, which would read as I, J or M: such a letter isn't believed, since a first set that far
 * along in letters is far rarer than a note with a line break.
 */
const isLetter = (marker: number) =>
    marker >= 1 && marker <= 26 && ![9, 10, 13].includes(marker);

/**
 * `PTB7`: `u16 firstSetNumber, u16 count`, then `count` set records:
 * `u64 id, u16 cumulativeCount, skip, titleLen, title, note1Len, note1,
 *  [note2Len, note2], trailer`.
 *
 * The record shape drifts between exporter builds — and occasionally
 * *within* a single file (a draft that starts with one shape and switches when
 * the first measure-range title appears). Nothing in the header identifies the
 * shape. Detection is two-stage:
 *
 * 1. **Uniform tiling** — try every shape in a small grid; keep the one that
 *    reads the most records / recovers the most text. A complete tiling (all
 *    `count` records, payload consumed) wins immediately.
 * 2. **Resume + adapt** — if the best shape dies mid-file, replay it for the
 *    head and, from the failure point, pick a fresh shape per remaining record
 *    (preferring continuity, requiring the successor's cumulative count to stay
 *    monotonic). The resume is kept only when it finishes the file or recovers
 *    more real text than the uniform head alone.
 *
 * The reserved bytes before the title are zero in every export seen, and a
 * shape whose skip covers a non-zero byte is rejected: that is how a short
 * title's length and text get skipped and its note read as the name.
 *
 * The subset marker is the byte {@link SUBSET_MARKER_FROM_END} bytes before each
 * record's end: `1` means the *next* set is a labeled subset (a hold like
 * `12A`). Reading it from the record end is invariant to the skip/trailer split.
 *
 * Nameless sets are kept: some exports label every set only by its note.
 *
 * `frameCount`, when known, breaks ties between shapes that recover the same
 * text: one whose counts all fall on a frame beats one that reads a count past
 * the last frame (see {@link tieBreak}).
 */
export function readSetList(
    payload: Uint8Array,
    frameCount?: number,
): ParsedSet[] {
    const reader = new BinaryReader(payload);
    if (reader.remaining < 4) return [];
    reader.u16(); // the first set's number (see firstSetNumber)
    const count = reader.u16();
    if (count <= 0 || count > 10_000) return [];
    const body = payload.subarray(reader.position);

    let best: { result: TileResult; layout: SetLayout } | undefined;
    let bestEmpty: TileResult | undefined;
    let anyText = false;
    for (const layout of layoutCandidates()) {
        const r = tileSetRecords(body, count, layout);
        if (!r) continue;
        if (r.score > 0) anyText = true;
        if (
            !best ||
            rank(r) > rank(best.result) ||
            (rank(r) === rank(best.result) &&
                tieBreak(r.sets, frameCount) >
                    tieBreak(best.result.sets, frameCount))
        ) {
            best = { result: r, layout };
        }
        if (
            r.complete &&
            (!bestEmpty ||
                r.parsed > bestEmpty.parsed ||
                (r.parsed === bestEmpty.parsed &&
                    tieBreak(r.sets, frameCount) >
                        tieBreak(bestEmpty.sets, frameCount)))
        ) {
            bestEmpty = r;
        }
    }
    if (!best) return [];

    // Some shows carry no set titles or notes at all, so every tiling scores
    // zero and `rank` cannot prefer a complete one (a zero-score "complete"
    // tiling is normally a truncated payload being eaten as empty records).
    // When *nothing* anywhere recovered text, that ambiguity is absent: take the
    // tiling that actually consumes the payload.
    if (!anyText && bestEmpty) return bestEmpty.sets;

    if (best.result.complete) return best.result.sets;

    // Mid-file shape switch: keep the best uniform head, then adapt the tail.
    // Only trust the resume when it finishes the file or recovers more real text
    // — otherwise a truncated payload's leftover bytes can fake empty records.
    const adapted = resumeAfterTile(body, count, best.layout);
    if (
        adapted &&
        rank(adapted) > rank(best.result) &&
        (adapted.complete || adapted.score > best.result.score)
    ) {
        return adapted.sets;
    }
    return best.result.sets;
}

/** Every shape the detector tries for a single `PTB7` record. */
function* layoutCandidates(): Generator<SetLayout> {
    for (let skip = 0; skip <= 10; skip++)
        for (const title of [2] as const)
            for (const note1 of [4, 2, 1] as const)
                for (const note2 of [2, 4, 1, 0] as const)
                    // `PTU1` names five note slots; a record can carry any
                    // number of the later ones, usually empty.
                    for (
                        let extraNotes = 0;
                        extraNotes <= (note2 ? 3 : 0);
                        extraNotes++
                    )
                        // Trailers below 8 only appear in misaligned fakes; real
                        // exports use ~12–16 reserved bytes after the notes.
                        for (let trailer = 8; trailer <= 20; trailer++)
                            yield {
                                skip,
                                title,
                                note1,
                                note2,
                                extraNotes,
                                trailer,
                            };
}

interface TileResult {
    sets: ParsedSet[];
    /** Records parsed before running out of payload. */
    parsed: number;
    /** Whole payload consumed as exactly `count` records. */
    complete: boolean;
    /** Weighted length of the genuine names/notes recovered. */
    score: number;
}

/**
 * Ranks a tiling for layout selection. A complete tiling that recovered real
 * text beats everything; complete tilings that recovered nothing are treated as
 * suspicious (trailer=0 layouts can fake-consume a truncated payload as many
 * empty records). Otherwise more records win, then more recovered text.
 */
function rank(r: TileResult): number {
    if (r.complete && r.score > 0) return 1e12 + r.parsed * 1e6 + r.score;
    if (r.complete) return r.parsed * 1e3 + r.score;
    // Among partial tilings, recovered text is the stronger signal: a misaligned
    // shape with small records can always tile *more* records out of the same
    // bytes, but only the right one reads set names back out of them.
    return r.score * 1e6 + r.parsed;
}

/**
 * Orders shapes that recover the same text. Wrongly framed shapes read their counts
 * out of id or reserved bytes. First, a shape whose counts all fall on a frame
 * (when the frame count is known) beats one that reads a count past the last
 * frame: a wrongly framed count is often one id byte times 256. Then, a shape whose
 * counts advance more often wins: a set list moves through the show, while a
 * wrongly framed count read from zero bytes stalls (an empty record before a short
 * name can be framed so the next set's count reads 0).
 */
function tieBreak(sets: ParsedSet[], frameCount: number | undefined): number {
    const fits =
        frameCount === undefined ||
        sets.every((s) => s.cumulativeCount < frameCount);
    let advances = 0;
    for (let i = 1; i < sets.length; i++) {
        if (sets[i]!.cumulativeCount > sets[i - 1]!.cumulativeCount) {
            advances++;
        }
    }
    return (fits ? 1e6 : 0) + advances;
}

const meaningful = (s: string) =>
    s.length > 0 && PRINTABLE.test(s) && /[A-Za-z0-9]/.test(s);

interface ParsedRecord {
    set: ParsedSet;
    cumulativeCount: number;
    end: number;
    score: number;
    layout: SetLayout;
}

/**
 * Tries to read one set record at `start` under `layout`. Returns undefined when
 * the shape misaligns. `allowTruncatedTrailer` is true only for the final record.
 */
function parseOneRecord(
    body: Uint8Array,
    start: number,
    lastCum: number,
    layout: SetLayout,
    allowTruncatedTrailer: boolean,
): ParsedRecord | undefined {
    const reader = new BinaryReader(body);
    reader.seek(start);
    const readLen = (w: 1 | 2 | 4): number =>
        w === 1 ? reader.slice(1)[0]! : w === 2 ? reader.u16() : reader.u32();

    if (reader.remaining < 10 + layout.skip) return undefined;
    const id = reader.u64String();
    const cumulativeCount = reader.u16();
    if (cumulativeCount < lastCum || cumulativeCount > 10_000) return undefined;
    // The pre-title bytes are reserved and always zero. A shape whose skip runs
    // over non-zero bytes has skipped real fields: with a title of three
    // characters or fewer, a skip of 3 + 2 + title + 2 lands on the low half of
    // the note's u32 length, and reads the note as the title. Names outscore
    // notes, so without this check that misreading wins.
    if (reader.slice(layout.skip).some((b) => b !== 0)) return undefined;

    if (reader.remaining < layout.title) return undefined;
    const titleLength = readLen(layout.title);
    if (titleLength > 64 || titleLength > reader.remaining) return undefined;
    const name = reader.ascii(titleLength);
    if (!PRINTABLE.test(name)) return undefined;

    if (reader.remaining < layout.note1) return undefined;
    const note1Length = readLen(layout.note1);
    if (note1Length > reader.remaining) return undefined;
    const note1 = reader.utf8(note1Length);
    if (note1Length > 0 && CONTROL.test(note1)) return undefined;

    const laterNotes: string[] = [];
    if (layout.note2) {
        for (let slot = 0; slot <= layout.extraNotes; slot++) {
            if (reader.remaining < layout.note2) return undefined;
            const noteLength = readLen(layout.note2);
            if (noteLength > reader.remaining) return undefined;
            const note = reader.utf8(noteLength);
            if (noteLength > 0 && CONTROL.test(note)) return undefined;
            laterNotes.push(note);
        }
    }

    let letter = 0;
    if (reader.remaining < layout.trailer) {
        if (!allowTruncatedTrailer) return undefined;
    } else {
        reader.slice(layout.trailer);
        const end = reader.position;
        if (end >= SUBSET_MARKER_FROM_END)
            letter = body[end - SUBSET_MARKER_FROM_END]!;
    }

    let score = 0;
    if (meaningful(name)) score += name.length * 10;
    if (meaningful(note1)) score += note1.length;
    for (const note of laterNotes) if (meaningful(note)) score += note.length;

    const notes = [note1, ...laterNotes]
        .filter((n) => n.length > 0)
        .join("\n\n");
    // Every record becomes a page, including a leading count-0 anchor: it is the
    // opening formation, and OpenMarch's own first page.
    const set = {
        id,
        name,
        cumulativeCount,
        notes: notes || undefined,
        isSubset: letter === 1,
        letter,
    };
    return { set, cumulativeCount, end: reader.position, score, layout };
}

/** Peek the cumulative count of the record that would start at `pos`, if any. */
function peekCum(body: Uint8Array, pos: number): number | undefined {
    if (pos + 10 > body.length) return undefined;
    return (body[pos + 8]! << 8) | body[pos + 9]!;
}

/**
 * Attempts to parse the `PTB7` body as `count` records under one
 * {@link SetLayout}. Returns the records parsed (possibly a truncated head) with
 * completeness and a text score, or `undefined` when the layout misaligns on the
 * very first record.
 */
function tileSetRecords(
    body: Uint8Array,
    count: number,
    layout: SetLayout,
): TileResult | undefined {
    const sets: ParsedSet[] = [];
    let score = 0;
    let lastCum = -1;
    let parsed = 0;
    let pos = 0;

    for (let i = 0; i < count; i++) {
        const rec = parseOneRecord(body, pos, lastCum, layout, i === count - 1);
        if (!rec) {
            return parsed === 0
                ? undefined
                : { sets, parsed, complete: false, score };
        }
        pos = rec.end;
        lastCum = rec.cumulativeCount;
        score += rec.score;
        parsed++;
        sets.push(rec.set);
    }

    return { sets, parsed, complete: body.length - pos <= 2, score };
}

/** Extra weight for a record that reuses the layout of the record before it. */
const CONTINUITY_BONUS = 4;
/**
 * Replays `headLayout` until it fails, then searches for a per-record layout
 * assignment over the remaining records.
 *
 * Records that carry a real title can be framed differently from their empty
 * neighbors (two reserved bytes move from the record's tail to its head), and
 * the file switches back afterwards — so this is a per-record variation, not a
 * one-way mid-file switch.
 *
 * Choosing greedily does not work: consecutive empty records admit many layouts
 * whose end offsets differ by a byte or two, all scoring zero, and picking the
 * wrong one only becomes visible several records later. The search therefore
 * treats "consumes the whole payload in exactly `count` records" as the
 * acceptance test, backtracking when a prefix leads nowhere, and among the
 * assignments that survive prefers the one recovering the most text (with a nudge
 * toward keeping the layout stable between adjacent records).
 */
function resumeAfterTile(
    body: Uint8Array,
    count: number,
    headLayout: SetLayout,
): TileResult | undefined {
    const head: ParsedRecord[] = [];
    let lastCum = -1;
    let pos = 0;

    for (let i = 0; i < count; i++) {
        const rec = parseOneRecord(
            body,
            pos,
            lastCum,
            headLayout,
            i === count - 1,
        );
        if (!rec) break;
        head.push(rec);
        pos = rec.end;
        lastCum = rec.cumulativeCount;
    }

    const tail = searchRecords(body, count, head.length, pos, lastCum);
    const records = tail ? [...head, ...tail] : head;
    const sets = records.map((r) => r.set);
    const score = records.reduce((total, r) => total + r.score, 0);
    const end = records.length ? records[records.length - 1]!.end : 0;
    return {
        sets,
        parsed: records.length,
        complete: records.length === count && body.length - end <= 2,
        score,
    };
}

/**
 * Finds the highest-scoring way to read records `from`..`count - 1` starting at
 * `pos` such that the payload ends up fully consumed. Returns undefined when no
 * assignment does. Memoized on the search state, so the branching over layouts
 * stays bounded even on long set lists.
 */
function searchRecords(
    body: Uint8Array,
    count: number,
    from: number,
    pos: number,
    lastCum: number,
): ParsedRecord[] | undefined {
    const memo = new Map<string, ParsedRecord[] | undefined>();

    const walk = (
        i: number,
        at: number,
        cum: number,
        prev: SetLayout | undefined,
    ): ParsedRecord[] | undefined => {
        if (i === count) return body.length - at <= 2 ? [] : undefined;

        const key = `${i}:${at}:${cum}`;
        const cached = memo.get(key);
        if (cached !== undefined || memo.has(key)) {
            // Cached without the continuity nudge; it only breaks ties.
            return cached;
        }

        let best: ParsedRecord[] | undefined;
        let bestScore = -1;
        for (const rec of candidateRecords(body, at, cum, i === count - 1)) {
            const rest = walk(i + 1, rec.end, rec.cumulativeCount, rec.layout);
            if (!rest) continue;
            const continuity =
                prev && sameLayout(prev, rec.layout) ? CONTINUITY_BONUS : 0;
            const total =
                rec.score +
                continuity +
                rest.reduce((sum, r) => sum + r.score, 0);
            if (total > bestScore) {
                bestScore = total;
                best = [rec, ...rest];
            }
        }
        memo.set(key, best);
        return best;
    };

    return walk(from, pos, lastCum, undefined);
}

/**
 * Every distinct way to read one record at `pos`, keyed by where it ends: layouts
 * that agree on the end offset are interchangeable for the walk, so only the
 * best-scoring one of each is kept.
 */
function candidateRecords(
    body: Uint8Array,
    pos: number,
    lastCum: number,
    last: boolean,
): ParsedRecord[] {
    const byEnd = new Map<number, ParsedRecord>();
    for (const layout of layoutCandidates()) {
        const rec = parseOneRecord(body, pos, lastCum, layout, last);
        if (!rec) continue;
        if (!last) {
            const nextCum = peekCum(body, rec.end);
            if (
                nextCum === undefined ||
                nextCum < rec.cumulativeCount ||
                nextCum > 10_000
            )
                continue;
        }
        const existing = byEnd.get(rec.end);
        if (!existing || rec.score > existing.score) byEnd.set(rec.end, rec);
    }
    return [...byEnd.values()];
}

function sameLayout(a: SetLayout, b: SetLayout): boolean {
    return (
        a.skip === b.skip &&
        a.title === b.title &&
        a.note1 === b.note1 &&
        a.note2 === b.note2 &&
        a.extraNotes === b.extraNotes &&
        a.trailer === b.trailer
    );
}

const NUM = String.raw`(-?\d+(?:\.\d+)?)`;

/**
 * `GRD1`: a count-prefixed list of length-prefixed ASCII tokens describing the
 * grid. We read the tokens needed to convert coordinates into real steps and to
 * reconstruct the field:
 *
 * - `BORD minX minY maxX maxY` — the field rectangle (source units).
 * - `GRID hStep hUnit vStep vUnit …` — the drill's own steps per unit on each axis (8 per 5
 *   yards on a football field, often 6 per 5 indoors).
 * - `HZMJ y` — horizontal major line (a sideline, or any labeled line on an indoor floor).
 * - `HZHS y` — hash line.
 * - `VTMJ x` — vertical major line (a yard line).
 * - `UNIT a b` — measurement system (0 = imperial, non-zero = metric).
 * - `CTITL path` — the grid template file the drill was designed on.
 * - `SRFC path` — the field-surface image.
 */
function readGrid(payload: Uint8Array, offset: number): DrillGrid | undefined {
    const text = new BinaryReader(payload).ascii(payload.length);

    const border = matchBorder(text);
    if (!border) return undefined;

    const unit = text.match(new RegExp(`UNIT\\s+${NUM}`));
    const measurementSystem =
        unit && parseFloat(unit[1]!) !== 0 ? "metric" : "imperial";

    const grid = text.match(
        new RegExp(`GRID\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}`),
    );
    // The drill's own steps per unit; with no GRID token the units are taken for steps
    const ownX = grid ? ratio(grid[1]!, grid[2]!) : 1;
    const ownY = grid ? ratio(grid[3]!, grid[4]!) : 1;
    // Everything after reading works in steps, so a scale far from any real field (the sample is
    // 1.6) would blow distances up or down by orders of magnitude: the file is damaged.
    for (const scale of [ownX, ownY]) {
        if (!isPlausibleScale(scale))
            throw new BinaryReaderError(`Bad grid scale ${scale}`, offset);
    }
    // A unit is a yard (a meter on a metric grid) whatever the step: `GRID` only says how many
    // steps the designer counts in one, 8 per 5 yards on a football field and often 6 per 5 on
    // an indoor floor. Distances become eight-to-five steps through the unit's real length.
    const unitInches = grid ? UNIT_INCHES[measurementSystem] : null;
    const stepsPerUnit = (own: number) =>
        unitInches === null ? own : unitInches / EIGHT_TO_FIVE_INCHES;

    return {
        border,
        stepsPerUnitX: stepsPerUnit(ownX),
        stepsPerUnitY: stepsPerUnit(ownY),
        stepInches:
            unitInches === null ? EIGHT_TO_FIVE_INCHES : unitInches / ownX,
        sidelinesY: collectValues(text, "HZMJ"),
        hashesY: collectValues(text, "HZHS"),
        yardLinesX: collectValues(text, "VTMJ"),
        measurementSystem,
        templateName: baseName(matchPath(text, "CTITL")),
        surfaceImageName: matchPath(text, "SRFC")?.split(/[\\/]/).pop(),
    };
}

function matchBorder(text: string): DrillFieldBorder | undefined {
    const match = text.match(
        new RegExp(`BORD\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}`),
    );
    if (!match) return undefined;
    return {
        minX: parseFloat(match[1]!),
        minY: parseFloat(match[2]!),
        maxX: parseFloat(match[3]!),
        maxY: parseFloat(match[4]!),
    };
}

const EIGHT_TO_FIVE_INCHES = 22.5;
/** A source unit's real length: a yard, or a meter on a metric grid */
const UNIT_INCHES = { imperial: 36, metric: 1000 / 25.4 } as const;

/** Steps per source unit a real grid can have: real files sit near 1.6 (8 to 5 per yard). */
const MIN_STEPS_PER_UNIT = 0.01;
const MAX_STEPS_PER_UNIT = 100;

function isPlausibleScale(scale: number): boolean {
    return (
        Number.isFinite(scale) &&
        scale >= MIN_STEPS_PER_UNIT &&
        scale <= MAX_STEPS_PER_UNIT
    );
}

/** Ratio of two numeric strings, guarding against a zero/invalid denominator. */
function ratio(numerator: string, denominator: string): number {
    const d = parseFloat(denominator);
    return d !== 0 ? parseFloat(numerator) / d : 1;
}

/** All leading numeric values for a repeated single-value token (e.g. `HZMJ`). */
function collectValues(text: string, token: string): number[] {
    const values: number[] = [];
    const pattern = new RegExp(`${token}\\s+${NUM}`, "g");
    for (const match of text.matchAll(pattern)) {
        values.push(parseFloat(match[1]!));
    }
    return values;
}

/**
 * The path argument of a token whose value is an unquoted file path. Tokens are
 * separated by control bytes, so a run of printable ASCII captures the whole
 * path and stops at the next token's length/separator byte.
 */
function matchPath(text: string, token: string): string | undefined {
    // eslint-disable-next-line no-control-regex
    const match = text.match(new RegExp(`${token}[\\x20-\\x7e]+`));
    if (!match) return undefined;
    const value = match[0].slice(token.length).trim();
    return value || undefined;
}

/** The file's base name without extension, e.g. `".../default.grd"` -> `"default"`. */
function baseName(path: string | undefined): string | undefined {
    if (!path) return undefined;
    const file = path.split(/[\\/]/).pop() ?? path;
    return file.replace(/\.[^.]+$/, "") || undefined;
}

/**
 * Turns parsed set records into pages.
 *
 * A record's formation stands on its own `cumulativeCount`, and its note and
 * measure range describe how the show *arrives* there — so a page runs from the
 * previous record's count to its own, and shows the formation at the end. The
 * opening formation (count 0) is a zero-count page; when no record sits on
 * count 0, one is synthesized so the first real set keeps its counts.
 *
 * The trailer flag marks the record it sits on as a subset, so it is read
 * directly rather than off the previous record. Both readings are confirmed by
 * the on-field text (§2.9): every flagged record in Show R has a `"HOLD"`
 * box on its own count, and the one reading `"Subset for drums."` sits on the
 * record flagged as a subset.
 *
 * `endCount`, when given, adds one set after the named ones: {@link END_SET_NAME}
 * on that count, a subset of the last one, for a move the show makes after its
 * last named set.
 */
function buildSets(
    parsedSets: ParsedSet[],
    pages: PageFrame[],
    markerIds: Set<string>,
    fieldText: DrillFieldText[] = [],
    endCount?: number,
): DrillSet[] {
    if (parsedSets.length === 0 || pages.length === 0) return [];

    // On-field text is placed beside a formation, so it belongs to the page that
    // stands on that count. Several boxes can annotate one formation.
    const textByCount = new Map<number, string[]>();
    for (const { count, text } of fieldText) {
        const existing = textByCount.get(count);
        if (existing) existing.push(text);
        else textByCount.set(count, [text]);
    }
    const notesFor = (count: number, own: string | undefined) =>
        [own, ...(textByCount.get(count) ?? [])]
            .filter((n) => n && n.length > 0)
            .join("\n\n") || undefined;

    const counts = deriveSetStartCounts(parsedSets, pages.length);
    const sets: DrillSet[] = [];

    // OpenMarch's first page is the opening formation, on count 0 with no
    // duration. Exports usually carry a record for it; when one does not, the
    // page is synthesized so the first real set is not flattened to zero counts.
    if (counts[0] !== 0) {
        sets.push({
            name: "",
            startCount: 0,
            counts: 0,
            isSubset: false,
            notes: notesFor(0, undefined),
            added: true,
            coordinates: pickCoordinates(pages, 0, markerIds),
        });
    }

    for (let i = 0; i < parsedSets.length; i++) {
        const parsed = parsedSets[i]!;
        const startCount = counts[i]!;
        const previous = i === 0 ? 0 : counts[i - 1]!;
        sets.push({
            name: parsed.name,
            startCount,
            // First page is permanently non-subset in OpenMarch (SQLite trigger).
            counts: sets.length === 0 ? 0 : startCount - previous,
            // Only the first set's marker counts letters: a later lettered set holds 1
            isSubset:
                sets.length > 0 &&
                (parsed.isSubset || (i === 0 && isLetter(parsed.letter))),
            notes: notesFor(startCount, parsed.notes),
            coordinates: pickCoordinates(pages, startCount, markerIds),
        });
    }

    if (endCount !== undefined) {
        sets.push({
            name: END_SET_NAME,
            startCount: endCount,
            counts: endCount - counts[counts.length - 1]!,
            // Lettered, as the closing hold is: the file has no number for it, and the next part
            // goes on from the last number the file does have
            isSubset: true,
            notes: notesFor(endCount, undefined),
            added: true,
            coordinates: pickCoordinates(pages, endCount, markerIds),
        });
    }

    return sets;
}

/** Name of the set added for a move after the last named set. */
const END_SET_NAME = "END";
/** A marker this close to its spot on the final frame, in steps, is holding. */
const SHOW_END_HOLD_STEPS = 0.1;

/** With no `SYNC`, the most counts of closing hold kept. */
const NO_SYNC_HOLD_COUNTS = 8;

/**
 * Where the show really ends. Exports keep writing frames after the last named
 * set, and in some files the show is still moving there. The hold starts on
 * {@link closingHoldStart}: when that is after `lastSetCount`, it becomes an
 * added set (`endCount`). The hold after it (or after the last set) is
 * `trailingCounts`, ending where the file's own count timing ends: counts after
 * the last `SYNC` timestamp (`timedCounts` of them, count 0 first) are not part
 * of the show, and with no `SYNC` the hold is at most
 * {@link NO_SYNC_HOLD_COUNTS}. Exports pad the frames to a round length (500 is
 * common) past the music, so the frames alone overstate the hold.
 */
function findShowEnd(
    tracks: DrillTracks,
    grid: DrillGrid,
    lastSetCount: number,
    frameCount: number,
    timedCounts: number,
): { endCount?: number; trailingCounts?: number } {
    const lastFrame = frameCount - 1;
    const holdStart = closingHoldStart(tracks, grid, lastSetCount, frameCount);
    const endCount = holdStart > lastSetCount ? holdStart : undefined;
    const holdFrom = endCount ?? lastSetCount;
    const holdEnd = Math.min(
        lastFrame,
        timedCounts > 0 ? timedCounts - 1 : holdFrom + NO_SYNC_HOLD_COUNTS,
    );
    const trailing = holdEnd - holdFrom;
    return { endCount, trailingCounts: trailing > 0 ? trailing : undefined };
}

/**
 * The first frame of the show's closing hold: the longest run of frames at the
 * end in which every kept marker is within {@link SHOW_END_HOLD_STEPS} steps of
 * its own spot on the final frame, looking no further back than
 * `lastSetCount`. Measured against the final frame, not frame to frame, so slow
 * creep that adds up past the tolerance is a move. A marker with no record on
 * a frame is not compared on that frame (nor at all, when the final frame lacks
 * it). Exported for the show-end diagnostic.
 */
export function closingHoldStart(
    tracks: DrillTracks,
    grid: DrillGrid,
    lastSetCount: number,
    frameCount: number,
): number {
    const lastFrame = frameCount - 1;
    const finals = Object.values(tracks).flatMap((track) => {
        const final = track[lastFrame];
        return final ? [{ track, final }] : [];
    });
    const holds = (frame: number) =>
        finals.every(({ track, final }) => {
            const at = track[frame];
            if (!at) return true;
            const steps = Math.hypot(
                (at.x - final.x) * grid.stepsPerUnitX,
                (at.y - final.y) * grid.stepsPerUnitY,
            );
            return steps <= SHOW_END_HOLD_STEPS;
        });
    let holdStart = lastFrame;
    while (holdStart > lastSetCount && holds(holdStart - 1)) holdStart--;
    return holdStart;
}

/**
 * Every kept marker's position on every page frame, one entry per count. A
 * frame with no record for the marker gives `null` at that count.
 */
function buildTracks(pages: PageFrame[], markerIds: Set<string>): DrillTracks {
    const tracks: DrillTracks = {};
    for (const id of markerIds) {
        tracks[id] = pages.map((frame) => frame.records.get(id)?.point ?? null);
    }
    return tracks;
}

function pickCoordinates(
    pages: PageFrame[],
    count: number,
    markerIds: Set<string>,
): Record<string, DrillPoint> {
    const frame = pages[Math.min(count, pages.length - 1)]!;
    const coordinates: Record<string, DrillPoint> = {};
    for (const [id, record] of frame.records) {
        if (markerIds.has(id)) coordinates[id] = record.point;
    }
    return coordinates;
}

/**
 * The count each set's formation stands on: its own `cumulativeCount`, clamped
 * to the frames actually present. The last of them is where the named sets end;
 * {@link findShowEnd} reads the frames after it.
 */
function deriveSetStartCounts(
    parsedSets: ParsedSet[],
    pageCount: number,
): number[] {
    return parsedSets.map((set) =>
        Math.min(set.cumulativeCount, pageCount - 1),
    );
}
