/**
 * Test-only: writes small `.3dj` drill documents and `.3dz` packages from a description, so the
 * reader runs in CI without a real show. It writes exactly what `document.ts` reads (FORMAT.md
 * §2.1–2.9, with §2.7 for `COLR`, `COM2`, `PLS2` and `package.ini`): the
 * chunks `PRF3`, `GRD1`, `CST7`, `COLR` when given, `PTB7`, one `PG15` per count, a `PRP8` after a
 * frame when given, a `VIS2` after a frame and one `VsD1` when settings are given
 * (`FORMAT.md` §2.10), `COM2`, `PLS2`, any extra chunks and `SYNC` when given, and `END.`. A package
 * with pictures also carries a `package.ini` naming each one's `[Files]` key. Bytes the reader
 * skips are zero.
 *
 * It proves the reader is consistent with this understanding of the format; real files are what
 * prove the understanding.
 */
import JSZip from "jszip";
import { encodeCoordinateBlock } from "../crypto";
import {
    SETTINGS_RECORD_BYTES,
    type PictureSlot,
    type SettingsRecord,
} from "../settings";

type P = { x: number; y: number };

export interface Synth3dMarker {
    /** Decimal, fits the 18-digit record field. */
    id: string;
    /**
     * Which record symbol is written: `s` for the cast and for a `supplemental` performer, `X`
     * for anything else. A `supplemental` performer is left out of the cast chunk, so the reader
     * keeps it as a performer the cast does not name (`show.supplemental`, labeled by the
     * reader). The reader keeps a non-cast `X` marker as a prop or drops it as reference geometry
     * by where it stands and whether it moves (`props.ts`), so a `prop` must be placed where a
     * prop can stand and a `reference` where reference geometry does.
     */
    kind: "cast" | "supplemental" | "prop" | "reference";
    /** Cast only, e.g. "T1". */
    label?: string;
    /**
     * Tuple 0 id (bytes 0-7 of the record): up to 16 hex chars, left-padded with zeros. Markers
     * placed together share it. Defaults to the marker's own id, so ungrouped markers never fall
     * into one group.
     */
    groupId?: string;
    /** Tuple 1 id (bytes 10-17): up to 16 hex chars, left-padded with zeros. Default all zero. */
    createGroupId?: string;
    /** Tuple 0 slot (u16 at byte 8). Default: its index among the markers sharing `groupId`, from 1. */
    slot?: number;
    /** Tuple 1 slot (u16 at byte 18). Default 0. */
    createSlot?: number;
    /** Byte 41 of the record: a 0-based index into the show's palette. Default 0. */
    colorIndex?: number;
    /** Cast only: the `CST7` name string (the source's section or instrument). Default empty. */
    sectionName?: string;
    /** One entry per count; null = absent that count. */
    track: (P | null)[];
}

export interface Synth3dSet {
    name: string;
    /** The count the set stands on. */
    count: number;
    isSubset?: boolean;
    /** The marker byte itself, in place of `isSubset`'s 1 */
    letter?: number;
    notes?: string;
}

/**
 * One object in a `PRP8` chunk (layout in FORMAT.md §2.9): a text box, a drawn shape
 * (rectangle by two corners, open line or closed polygon) or a type-4 object.
 */
export type Synth3dFieldObject =
    | { kind: "text"; text: string; box: [number, number, number, number] }
    | { kind: "rectangle"; corners: [number, number, number, number] }
    | { kind: "line" | "polygon"; points: [number, number][] }
    | { kind: "type4" };

export interface Synth3dShow {
    title?: string;
    markers: Synth3dMarker[];
    sets: Synth3dSet[];
    /**
     * `PTB7`'s first field: the first set's number, or the one after it when that's lettered.
     * Default: the number the first set's name starts with, else 1.
     */
    setNumber?: number;
    /** The drill's own steps per yard on each axis (`GRID`); default 1.6 both, eight-to-five. */
    stepsPerUnit?: { x: number; y: number };
    /** `GRD1`'s tokens as given, in place of the high-school field's (and `stepsPerUnit`). */
    gridTokens?: string[];
    /** Write each count as an older document's `PG11` frame, positions inline, in place of `PG15`. */
    plainFrames?: boolean;
    syncTimestamps?: number[];
    /**
     * Frames written after the last set's count. Every marker's track that ends sooner is
     * extended to cover them with its final entry, so a marker holds unless its own track says
     * otherwise.
     */
    trailingFrames?: number;
    /** `PRP8` chunks, each written straight after the page frame of count `afterFrame`. */
    fieldObjects?: { afterFrame: number; objects: Synth3dFieldObject[] }[];
    /** `COLR`: red, green, blue per color, each 0–255. */
    palette?: [number, number, number][];
    /** `COM2` phrases. */
    continuity?: Synth3dPhrase[];
    /**
     * Pictures zipped beside the document, in zip order. When any is given the package also
     * carries a `package.ini` whose `[Files]` section lists each under its `filesKey`, and a
     * `PLS2` chunk lists those under `props`.
     */
    images?: Synth3dImage[];
    /** Chunks written as given before `SYNC`, e.g. `FAB1`, `PRP1`, `CVR1`. */
    extraChunks?: { tag: string; payload: Uint8Array }[];
    /**
     * `VIS2` chunks, each written straight after the page frame of `count` (after any `PRP8`
     * there). A record that gives `model` is written full, any other as a delta; see
     * {@link settingsChunk}. When any is given a `VsD1` default record is written too.
     */
    settings?: { count: number; records: Partial<SettingsRecord>[] }[];
    /**
     * `PLS2` as given, in place of the list made from {@link images}. A slot with an empty
     * `name` is written with an empty path.
     */
    pictureSlots?: PictureSlot[];
}

/** One `COM2` phrase: a count range, a symbol mask, the instruction and the marker ids it names. */
export interface Synth3dPhrase {
    firstCount: number;
    lastCount: number;
    /** Default one `X` per marker. */
    mask?: string;
    text: string;
    /** Decimal marker ids. */
    markerIds: string[];
}

export interface Synth3dImage {
    /** Base name in the zip and in `package.ini`. */
    name: string;
    /** The `package.ini` `[Files]` key that lists it, e.g. `props`; none leaves it unlisted. */
    filesKey?: string;
    /** Absent: listed in `package.ini` but left out of the zip. */
    bytes?: Uint8Array;
}

/** Bytes per marker in a page frame's binary table. */
const MARKER_RECORD_BYTES = 69;
/** Offsets of the two `(u64 id, u16 slot)` tuples this writer fills in that record. */
const FORM_ID_OFFSET = 0;
const FORM_SLOT_OFFSET = 8;
const CREATE_ID_OFFSET = 10;
const CREATE_SLOT_OFFSET = 18;
/** The record's palette index byte. */
const COLOR_INDEX_OFFSET = 41;
/** Characters per marker in a decoded coordinate block. */
const COORD_FIELD = 10;

class ByteWriter {
    private readonly parts: Uint8Array[] = [];

    bytes(b: Uint8Array) {
        this.parts.push(b);
    }
    u8(v: number) {
        this.bytes(Uint8Array.of(v));
    }
    u16(v: number) {
        const b = new Uint8Array(2);
        new DataView(b.buffer).setUint16(0, v);
        this.bytes(b);
    }
    i32(v: number) {
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, v);
        this.bytes(b);
    }
    u32(v: number) {
        const b = new Uint8Array(4);
        new DataView(b.buffer).setUint32(0, v);
        this.bytes(b);
    }
    u64(decimal: string) {
        const b = new Uint8Array(8);
        new DataView(b.buffer).setBigUint64(0, BigInt(decimal));
        this.bytes(b);
    }
    f32(v: number) {
        const b = new Uint8Array(4);
        new DataView(b.buffer).setFloat32(0, v);
        this.bytes(b);
    }
    f64(v: number) {
        const b = new Uint8Array(8);
        new DataView(b.buffer).setFloat64(0, v);
        this.bytes(b);
    }
    zeros(n: number) {
        this.bytes(new Uint8Array(n));
    }
    ascii(s: string) {
        this.bytes(Uint8Array.from(s, (c) => c.charCodeAt(0)));
    }
    /** A tag followed by `i32 length` and the payload. */
    chunk(tag: string, payload: Uint8Array) {
        this.ascii(tag);
        this.i32(payload.length);
        this.bytes(payload);
    }
    toBytes(): Uint8Array {
        const out = new Uint8Array(
            this.parts.reduce((n, p) => n + p.length, 0),
        );
        let at = 0;
        for (const p of this.parts) {
            out.set(p, at);
            at += p.length;
        }
        return out;
    }
}

function payload(write: (w: ByteWriter) => void): Uint8Array {
    const w = new ByteWriter();
    write(w);
    return w.toBytes();
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/**
 * A coordinate as the source writes it: right-aligned in 10 characters with as many decimals as
 * fit (8 below 10 in size, 7 below 100, one fewer when negative).
 */
function coordinateField(v: number): string {
    for (let decimals = 8; decimals >= 0; decimals--) {
        let text = v.toFixed(decimals);
        if (Number(text) === 0) text = (0).toFixed(decimals); // never "-0.000…"
        if (text.length <= COORD_FIELD) return text.padStart(COORD_FIELD);
    }
    throw new Error(`coordinate ${v} does not fit ${COORD_FIELD} characters`);
}

/** A group id as 16 hex characters: shorter values are left-padded with zeros. */
function hexId16(id: string): string {
    if (!/^[0-9a-f]{1,16}$/i.test(id)) {
        throw new Error(`group id ${id} is not 1 to 16 hex characters`);
    }
    return id.padStart(16, "0");
}

function groupIdOf(marker: Synth3dMarker): string {
    return hexId16(marker.groupId ?? BigInt(marker.id).toString(16));
}

/** Writes 16 hex characters as 8 bytes at `at`. */
function putId(table: Uint8Array, at: number, hex: string): void {
    for (let b = 0; b < 8; b++) {
        table[at + b] = parseInt(hex.slice(b * 2, b * 2 + 2), 16);
    }
}

/** A marker's tuple 0 slot: its own, or its index among the markers sharing its group, from 1. */
function slotOf(show: Synth3dShow, marker: Synth3dMarker): number {
    if (marker.slot !== undefined) return marker.slot;
    const group = groupIdOf(marker);
    return (
        show.markers.filter((m) => groupIdOf(m) === group).indexOf(marker) + 1
    );
}

/** `PRF3`: `u16 titleLen, title`. The tail the reader skips is left out. */
const title = (show: Synth3dShow) =>
    payload((w) => {
        const bytes = utf8(show.title ?? "");
        w.u16(bytes.length);
        w.bytes(bytes);
    });

/** `GRD1`: `u16 count`, then `u16 len + ASCII` tokens, on a standard high-school field. */
const grid = (show: Synth3dShow) =>
    payload((w) => {
        const spu = show.stepsPerUnit ?? { x: 1.6, y: 1.6 };
        const tokens = show.gridTokens ?? [
            "UNIT 0 0",
            `GRID ${spu.x} 1 ${spu.y} 1`,
            "BORD -50 -26.25 50 26.25",
            "HZMJ -26.25",
            "HZMJ 26.25",
            "HZHS -8.75",
            "HZHS 8.75",
        ];
        if (!show.gridTokens)
            for (let x = -50; x <= 50; x += 5) tokens.push(`VTMJ ${x}`);
        w.u16(tokens.length);
        for (const token of tokens) {
            w.u16(token.length);
            w.ascii(token);
        }
    });

/** `CST7`: `u16 count`, then `u64 id, u32 labelLen, label, u16 nameLen, name, 6 reserved`. */
const cast = (show: Synth3dShow) =>
    payload((w) => {
        const members = show.markers.filter((m) => m.kind === "cast");
        w.u16(members.length);
        for (const m of members) {
            w.u64(m.id);
            w.u32(m.label?.length ?? 0);
            w.ascii(m.label ?? "");
            const name = utf8(m.sectionName ?? "");
            w.u16(name.length);
            w.bytes(name);
            w.zeros(6);
        }
    });

/** `COLR`: `u16 n`, then `n` colors of three `u32` (red, green, blue). */
export const paletteChunk = (palette: [number, number, number][]) =>
    payload((w) => {
        w.u16(palette.length);
        for (const color of palette) color.forEach((v) => w.u32(v));
    });

/**
 * `COM2`: `u16 phraseCount`, then per phrase `u16 firstCount, u16 lastCount, u16 maskLen, mask,
 * u16 textLen, UTF-8 text, u16 n, n × u64 marker id`.
 */
export const continuityChunk = (phrases: Synth3dPhrase[]) =>
    payload((w) => {
        w.u16(phrases.length);
        for (const phrase of phrases) {
            w.u16(phrase.firstCount);
            w.u16(phrase.lastCount);
            const mask = utf8(
                phrase.mask ?? "X".repeat(phrase.markerIds.length),
            );
            w.u16(mask.length);
            w.bytes(mask);
            const text = utf8(phrase.text);
            w.u16(text.length);
            w.bytes(text);
            w.u16(phrase.markerIds.length);
            for (const id of phrase.markerIds) w.u64(id);
        }
    });

/**
 * `PLS2`: `u16 n`, then per picture `u16 len, len × u16 UTF-16BE path, u16 slot, u16 kind`. Paths
 * are made up; an empty name writes an empty path.
 */
export const pictureSlotsChunk = (slots: PictureSlot[]) =>
    payload((w) => {
        w.u16(slots.length);
        for (const { slot, name, kind } of slots) {
            const path = name === "" ? "" : `C:\\pictures\\${name}`;
            w.u16(path.length);
            for (const c of path) w.u16(c.charCodeAt(0));
            w.u16(slot);
            w.u16(kind);
        }
    });

/** `PLS2` for the package's prop pictures: slots run from 1 and every kind is 1. */
const pictureList = (names: string[]) =>
    pictureSlotsChunk(names.map((name, i) => ({ slot: i + 1, name, kind: 1 })));

/** A counts byte that sets nothing. */
const COUNTS_UNSET = 127;
/** `FLT_MAX`: a delta's unchanged facing. */
const FLT_MAX = 3.4028234663852886e38;
/** c5 of a full record (a delta holds 0 there). */
const FULL_RECORD_KIND = 8002;
/** A full record's facing mode bytes, `01 01 01 02`, as two u16. */
const DEFAULT_FACING_MODE: [number, number] = [0x0101, 0x0102];

/**
 * One `VIS2` record body (75 bytes, `FORMAT.md` §2.10). With `model` it is a full record:
 * groups not given take the `VsD1` defaults (visual 0, equipment 1/1, style 0, facing mode
 * `01 01 01 02`, facing 0, no picture, no size). Without it, a delta: groups not given are
 * written as unchanged (0 and counts 127, `FLT_MAX` facing). Sizes are yards, written in
 * thousandths; no size writes -1000 three times.
 */
function settingsRecord(r: Partial<SettingsRecord>): Uint8Array {
    const full = r.model !== undefined;
    const body = new Uint8Array(SETTINGS_RECORD_BYTES);
    const v = new DataView(body.buffer);
    const counts = (at: number, n: number | undefined) =>
        v.setInt8(at, n ?? COUNTS_UNSET);
    v.setUint16(0, r.model ?? 0);
    v.setUint16(2, r.visual ?? 0);
    counts(4, r.visualCounts);
    v.setUint16(5, full ? FULL_RECORD_KIND : 0);
    const equipment =
        r.equipment ?? (full ? { category: 1, id: 1 } : undefined);
    v.setUint8(7, equipment?.category ?? 0);
    v.setUint16(8, equipment?.id ?? 0);
    v.setUint16(10, r.style ?? 0);
    counts(12, r.styleCounts);
    const mode = r.facingMode ?? (full ? DEFAULT_FACING_MODE : [0, 0]);
    v.setUint16(13, mode[0]);
    v.setUint16(15, mode[1]);
    v.setFloat32(17, r.facing ?? (full ? 0 : FLT_MAX));
    counts(21, r.facingCounts);
    counts(28, undefined);
    v.setUint8(31, r.pictureSlot ?? 0);
    const size = r.size ? [r.size.a, r.size.b, r.size.c] : [-1, -1, -1];
    size.forEach((yards, i) =>
        v.setInt32(32 + i * 4, Math.round(yards * 1000)),
    );
    counts(44, r.sizeCounts);
    return body;
}

/** `VIS2`: `u16 n`, then per record `u64 markerId, u8 len (75), body` ({@link settingsRecord}). */
export const settingsChunk = (records: Partial<SettingsRecord>[]) =>
    payload((w) => {
        w.u16(records.length);
        for (const record of records) {
            if (record.markerId === undefined) {
                throw new Error("a settings record needs a markerId");
            }
            w.u64(record.markerId);
            w.u8(SETTINGS_RECORD_BYTES);
            w.bytes(settingsRecord(record));
        }
    });

/** `VsD1`: `u8 45`, then c0–c44 of a full record holding the defaults (model 1000). */
const defaultSettings = () =>
    payload((w) => {
        w.u8(45);
        w.bytes(settingsRecord({ model: 1000 }).subarray(0, 45));
    });

/** `package.ini` with a `[Files]` section: each key's base names joined by `;`. */
function packageIni(images: Synth3dImage[]): string {
    const byKey = new Map<string, string[]>();
    for (const { name, filesKey } of images) {
        if (!filesKey) continue;
        byKey.set(filesKey, [...(byKey.get(filesKey) ?? []), name]);
    }
    const lines = ["[Files]"];
    for (const [key, names] of byKey) lines.push(`${key}=${names.join(";")}`);
    return lines.join("\r\n") + "\r\n";
}

/**
 * `PTB7`: `u16 firstSetNumber, u16 count`, then per set the most common shape (FORMAT.md §2.4): `u64 id,
 * u16 count, 3 reserved, u16 titleLen, title, u32 noteLen, note, u16 note2Len (0), 14 reserved`
 * with the subset flag 5 bytes before the record's end.
 *
 * Refused: a nameless set in a list that has notes. The reader cannot frame it reliably. A
 * nameless set's note is byte for byte a name behind 4 more reserved bytes, and a nameless set
 * without a note is all zeros, which lets the record after it shift until that record's note
 * reads as its name. Any other set list reads back.
 */
const SET_SKIP = 3;
const leadingNumber = (name: string | undefined) => {
    const n = parseInt(name ?? "", 10);
    return Number.isNaN(n) ? 1 : n;
};
const SET_TRAILER = 14;
const SUBSET_FROM_END = 5;
const setList = (show: Synth3dShow) =>
    payload((w) => {
        if (
            show.sets.some((s) => s.name === "") &&
            show.sets.some((s) => s.notes)
        ) {
            throw new Error(
                "a nameless set in a list with notes: the reader cannot frame it",
            );
        }
        w.u16(show.setNumber ?? leadingNumber(show.sets[0]?.name));
        w.u16(show.sets.length);
        show.sets.forEach((set, i) => {
            w.u64(String(i + 1));
            w.u16(set.count);
            w.zeros(SET_SKIP);
            const name = utf8(set.name);
            w.u16(name.length);
            w.bytes(name);
            const note = utf8(set.notes ?? "");
            w.u32(note.length);
            w.bytes(note);
            w.u16(0);
            const trailer = new Uint8Array(SET_TRAILER);
            trailer[SET_TRAILER - SUBSET_FROM_END] =
                set.letter ?? (set.isSubset ? 1 : 0);
            w.bytes(trailer);
        });
    });

/**
 * `PG15` for one count: `i32 declaredLength, u16 stride, u16 count, count × 69-byte table,
 * u16 blockLen, block`. The table is zero but for each marker's two id/slot tuples; the block holds the
 * same markers in the same order as 39-character records. The declared length overcounts by two,
 * as the source's does.
 */
async function pageFrame(
    w: ByteWriter,
    show: Synth3dShow,
    count: number,
): Promise<void> {
    const present = show.markers.filter((m) => m.track[count] != null);
    const table = new Uint8Array(present.length * MARKER_RECORD_BYTES);
    let plain = "";
    present.forEach((m, i) => {
        const at = i * MARKER_RECORD_BYTES;
        const view = new DataView(table.buffer);
        putId(table, at + FORM_ID_OFFSET, groupIdOf(m));
        view.setUint16(at + FORM_SLOT_OFFSET, slotOf(show, m));
        putId(table, at + CREATE_ID_OFFSET, hexId16(m.createGroupId ?? "0"));
        view.setUint16(at + CREATE_SLOT_OFFSET, m.createSlot ?? 0);
        table[at + COLOR_INDEX_OFFSET] = m.colorIndex ?? 0;
        const p = m.track[count]!;
        plain +=
            (m.kind === "cast" || m.kind === "supplemental" ? "s" : "X") +
            m.id.padStart(18, "0") +
            coordinateField(p.x) +
            coordinateField(p.y);
    });
    const block = await encodeCoordinateBlock(plain);
    w.ascii("PG15");
    w.i32(2 + 2 + table.length + 2 + block.length + 2);
    w.u16(MARKER_RECORD_BYTES);
    w.u16(present.length);
    w.bytes(table);
    w.u16(block.length);
    w.ascii(block);
}

/**
 * `PG11` for one count: `i32 length, u16 stride, u16 count`, then a 69-byte record per marker as
 * the source keeps one in memory: `u64 id`, tuple 0 at 8, tuple 1 at 18, the symbol at 52 and
 * the position as two `f32` at 53 and 57. No coordinate block.
 */
function plainPageFrame(w: ByteWriter, show: Synth3dShow, count: number): void {
    const present = show.markers.filter((m) => m.track[count] != null);
    const table = new Uint8Array(present.length * MARKER_RECORD_BYTES);
    const view = new DataView(table.buffer);
    present.forEach((m, i) => {
        const at = i * MARKER_RECORD_BYTES;
        putId(table, at, BigInt(m.id).toString(16).padStart(16, "0"));
        putId(table, at + 8, groupIdOf(m));
        view.setUint16(at + 16, slotOf(show, m));
        putId(table, at + 18, hexId16(m.createGroupId ?? "0"));
        view.setUint16(at + 26, m.createSlot ?? 0);
        table[at + 47] = 2;
        table[at + 52] = (
            m.kind === "cast" || m.kind === "supplemental" ? "s" : "X"
        ).charCodeAt(0);
        const p = m.track[count]!;
        view.setFloat32(at + 53, p.x);
        view.setFloat32(at + 57, p.y);
    });
    w.ascii("PG11");
    w.i32(2 + 2 + table.length);
    w.u16(MARKER_RECORD_BYTES);
    w.u16(present.length);
    w.bytes(table);
}

/** `PRP8` object type bytes. */
const SHAPE_OBJECT = 1;
const TEXT_OBJECT = 2;
const TYPE4_OBJECT = 4;
/** A shape's kind byte, after its id. */
const SHAPE_KIND = { rectangle: 0, line: 3, polygon: 4 } as const;
/** A u64 with every bit set: a shape's unset link, and the constant `u64` in a type-4 object. */
const ALL_ONES = "18446744073709551615";
/** First object id written; each object after it takes the next. */
const FIRST_FIELD_OBJECT_ID = 9000;

/**
 * `PRP8`: `u16 count`, then the objects (FORMAT.md §2.9):
 * - text: `u8 2, u64 id, 4×f32 box, 4 flag bytes, u16 len, UTF-8 text`;
 * - shape: `u8 1, u64 id, u8 kind`, then `4×f32` corners for a rectangle or `u16 n, n × (f32 x,
 *   f32 y)` for a line or polygon, then `u8 flag (1), 9 zero bytes, u64 link (all ones)`;
 * - type 4: 46 bytes, `u8 4, u64 id, 2 bytes, u64 (all ones), 4×f32, f32, 4 bytes, 3 bytes`, zero
 *   but for the type, id and all-ones `u64`.
 */
export const fieldObjectsChunk = (objects: Synth3dFieldObject[]) =>
    payload((w) => {
        w.u16(objects.length);
        objects.forEach((object, i) => {
            const id = String(FIRST_FIELD_OBJECT_ID + i);
            switch (object.kind) {
                case "text": {
                    w.u8(TEXT_OBJECT);
                    w.u64(id);
                    object.box.forEach((v) => w.f32(v));
                    w.zeros(4);
                    const text = utf8(object.text);
                    w.u16(text.length);
                    w.bytes(text);
                    return;
                }
                case "type4":
                    w.u8(TYPE4_OBJECT);
                    w.u64(id);
                    w.zeros(2);
                    w.u64(ALL_ONES);
                    w.zeros(16 + 4 + 4 + 3);
                    return;
                default:
                    w.u8(SHAPE_OBJECT);
                    w.u64(id);
                    w.u8(SHAPE_KIND[object.kind]);
                    if (object.kind === "rectangle") {
                        object.corners.forEach((v) => w.f32(v));
                    } else {
                        w.u16(object.points.length);
                        for (const [x, y] of object.points) {
                            w.f32(x);
                            w.f32(y);
                        }
                    }
                    w.u8(1);
                    w.zeros(9);
                    w.u64(ALL_ONES);
            }
        });
    });

/** `SYNC`: `u16 pathLen`, UTF-16BE path, `u16 count`, `count × f64`. */
const sync = (timestamps: number[]) =>
    payload((w) => {
        const path = "music.ogg";
        w.u16(path.length);
        for (const c of path) w.u16(c.charCodeAt(0));
        w.u16(timestamps.length);
        for (const t of timestamps) w.f64(t);
    });

/** `show` with every track extended by its final entry to reach {@link Synth3dShow.trailingFrames}. */
function withTrailingFrames(show: Synth3dShow): Synth3dShow {
    if (!show.trailingFrames) return show;
    const lastSet = Math.max(0, ...show.sets.map((s) => s.count));
    const length = Math.max(
        lastSet + 1 + show.trailingFrames,
        ...show.markers.map((m) => m.track.length),
    );
    return {
        ...show,
        markers: show.markers.map((m) => ({
            ...m,
            track: Array.from(
                { length },
                (_, count) =>
                    m.track[Math.min(count, m.track.length - 1)] ?? null,
            ),
        })),
    };
}

/** Writes `show` as a `.3dj` drill document. */
export async function writeThreeDj(source: Synth3dShow): Promise<Uint8Array> {
    const show = withTrailingFrames(source);
    const counts = Math.max(...show.markers.map((m) => m.track.length));
    const w = new ByteWriter();
    // `3DJV` header: u16 version, then reserved bytes (timestamps in real files)
    w.chunk(
        "3DJV",
        payload((h) => {
            h.u16(15);
            h.zeros(24);
        }),
    );
    w.chunk("PRF3", title(show));
    w.chunk("GRD1", grid(show));
    w.chunk("CST7", cast(show));
    if (show.palette) w.chunk("COLR", paletteChunk(show.palette));
    w.chunk("PTB7", setList(show));
    if (show.settings?.length) w.chunk("VsD1", defaultSettings());
    for (let count = 0; count < counts; count++) {
        if (show.plainFrames) plainPageFrame(w, show, count);
        else await pageFrame(w, show, count);
        for (const chunk of show.fieldObjects ?? []) {
            if (chunk.afterFrame === count) {
                w.chunk("PRP8", fieldObjectsChunk(chunk.objects));
            }
        }
        for (const chunk of show.settings ?? []) {
            if (chunk.count === count) {
                w.chunk("VIS2", settingsChunk(chunk.records));
            }
        }
    }
    if (show.continuity) w.chunk("COM2", continuityChunk(show.continuity));
    const propPictures = (show.images ?? []).filter(
        (image) => image.filesKey === "props",
    );
    if (show.pictureSlots) {
        w.chunk("PLS2", pictureSlotsChunk(show.pictureSlots));
    } else if (propPictures.length > 0) {
        w.chunk("PLS2", pictureList(propPictures.map((image) => image.name)));
    }
    for (const { tag, payload: bytes } of show.extraChunks ?? []) {
        w.chunk(tag, bytes);
    }
    if (show.syncTimestamps) w.chunk("SYNC", sync(show.syncTimestamps));
    w.ascii("END.");
    return w.toBytes();
}

/**
 * {@link writeThreeDj} zipped as `show.3dj`, the way a `.3dz` package carries it, followed by the
 * show's pictures and, when it has any, its `package.ini`.
 */
export async function writeThreeDz(show: Synth3dShow): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file("show.3dj", await writeThreeDj(show));
    for (const image of show.images ?? []) {
        if (image.bytes) zip.file(image.name, image.bytes);
    }
    if (show.images?.length) zip.file("package.ini", packageIni(show.images));
    return zip.generateAsync({ type: "uint8array" });
}
