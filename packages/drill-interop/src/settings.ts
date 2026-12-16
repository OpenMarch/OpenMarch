import { baseName } from "./appearance";

/**
 * Per-marker settings: the `VIS2` chunks, their default record `VsD1`, and the picture slot list
 * `PLS2` they point into. Layouts and how each was measured are in `FORMAT.md` §2.10. This
 * module only reads the bytes; what a value means is decided elsewhere.
 *
 * A `VIS2` chunk follows the page frame of the count it applies to, as `PRP8` does. Its payload is
 * `u16 n`, then `n` × `{u64 markerId, u8 len (75), len bytes}`. The first chunk holds a full record
 * for every marker; later ones hold deltas for the markers that change at that count.
 */

/** One marker's settings in one VIS2 chunk. A field is undefined when the record leaves it unchanged. */
export interface SettingsRecord {
    /** Decimal, the same string form `document.ts` gives the marker's `PG15` and `CST7` id. */
    markerId: string;
    /** c0; 0 = unchanged. */
    model?: number;
    /** c2. */
    visual?: number;
    /** c4, signed; 127 = unset → undefined. */
    visualCounts?: number;
    /** c7, c8. */
    equipment?: { category: number; id: number };
    /** c10. */
    style?: number;
    /** c12. */
    styleCounts?: number;
    /** c13–14, c15–16 as two u16. */
    facingMode?: [number, number];
    /** c17, radians; FLT_MAX = unchanged. */
    facing?: number;
    /** c21. */
    facingCounts?: number;
    /** c31; 0 = none. */
    pictureSlot?: number;
    /** c32, yards (thousandths / 1000); all -1000 → undefined. */
    size?: { a: number; b: number; c: number };
    /** c44. */
    sizeCounts?: number;
}

/** A model id at or above this is a shape prop from the built-in list; 1000–1011 are figures. */
export const SHAPE_MODEL_MIN = 12000;

/** PLS2: slot number → picture base name and kind. */
export interface PictureSlot {
    slot: number;
    name: string;
    kind: number;
}

/** Bytes in one `VIS2` record body (every record in the corpus). */
export const SETTINGS_RECORD_BYTES = 75;
/** A counts byte that sets nothing. */
const COUNTS_UNSET = 127;
/** A size component that is not set, in thousandths of a yard. */
const SIZE_UNSET = -1000;
/** `FLT_MAX` as read back from an `f32`: a facing the record leaves unchanged. */
const FACING_UNCHANGED = 3.4e38;

/** Field offsets in the record body. */
const C = {
    model: 0,
    visual: 2,
    visualCounts: 4,
    /** 8000 or 8002 in every full record, 0 in every delta (measured). */
    kind: 5,
    category: 7,
    equipment: 8,
    style: 10,
    styleCounts: 12,
    facingMode: 13,
    facing: 17,
    facingCounts: 21,
    picture: 31,
    size: 32,
    sizeCounts: 44,
} as const;

/**
 * Reads a `VIS2` payload. Null when a record's `len` is not 75, when the records overrun the
 * payload, or when bytes remain after the last record: the chunk is not laid out as measured.
 */
export function readSettings(payload: Uint8Array): SettingsRecord[] | null {
    if (payload.length < 2) return null;
    const view = new DataView(
        payload.buffer,
        payload.byteOffset,
        payload.byteLength,
    );
    const count = view.getUint16(0);
    const records: SettingsRecord[] = [];
    let at = 2;
    for (let i = 0; i < count; i++) {
        if (at + 9 > payload.length) return null;
        const markerId = view.getBigUint64(at).toString();
        const length = payload[at + 8]!;
        at += 9;
        if (length !== SETTINGS_RECORD_BYTES) return null;
        if (at + length > payload.length) return null;
        records.push({ markerId, ...readRecord(view, at) });
        at += length;
    }
    return at === payload.length ? records : null;
}

/**
 * One record body at `at`. A full record (its c5 is set) states every group. In a delta each
 * group has its own "unchanged" value, measured over a private local corpus: model 0; visual
 * 0 with counts 127; equipment category and id both 0; style 0 with counts 127; facing mode 0, 0;
 * facing `FLT_MAX`; picture slot 0. Size never changes in a delta; it reads as in a full record.
 */
function readRecord(
    view: DataView,
    at: number,
): Omit<SettingsRecord, "markerId"> {
    const u8 = (c: number) => view.getUint8(at + c);
    const u16 = (c: number) => view.getUint16(at + c);
    const counts = (c: number) => {
        const v = view.getInt8(at + c);
        return v === COUNTS_UNSET ? undefined : v;
    };
    const full = u16(C.kind) !== 0;
    const record: Omit<SettingsRecord, "markerId"> = {};

    const model = u16(C.model);
    if (model !== 0) record.model = model;

    const visual = u16(C.visual);
    const visualCounts = counts(C.visualCounts);
    if (full || visual !== 0 || visualCounts !== undefined) {
        record.visual = visual;
    }
    if (visualCounts !== undefined) record.visualCounts = visualCounts;

    const category = u8(C.category);
    const equipment = u16(C.equipment);
    if (full || category !== 0 || equipment !== 0) {
        record.equipment = { category, id: equipment };
    }

    const style = u16(C.style);
    const styleCounts = counts(C.styleCounts);
    if (full || style !== 0 || styleCounts !== undefined) record.style = style;
    if (styleCounts !== undefined) record.styleCounts = styleCounts;

    const mode: [number, number] = [u16(C.facingMode), u16(C.facingMode + 2)];
    if (full || mode[0] !== 0 || mode[1] !== 0) record.facingMode = mode;

    const facing = view.getFloat32(at + C.facing);
    if (Number.isFinite(facing) && facing < FACING_UNCHANGED) {
        record.facing = facing;
    }
    const facingCounts = counts(C.facingCounts);
    if (facingCounts !== undefined) record.facingCounts = facingCounts;

    const picture = u8(C.picture);
    if (picture !== 0) record.pictureSlot = picture;

    const size = [0, 4, 8].map((o) => view.getInt32(at + C.size + o));
    if (!size.every((v) => v === SIZE_UNSET)) {
        const [a, b, c] = size.map((v) => v / 1000) as [number, number, number];
        record.size = { a, b, c };
    }
    const sizeCounts = counts(C.sizeCounts);
    if (sizeCounts !== undefined) record.sizeCounts = sizeCounts;

    return record;
}

/**
 * Reads a `PLS2` payload: `u16 n`, then per slot `u16 len, len × u16 UTF-16BE path, u16 slot,
 * u16 kind`. Returns the slots with a path, in file order, each named by its path's base name.
 * Stops at an entry that runs past the payload, keeping the slots before it.
 */
export function readPictureSlots(payload: Uint8Array): PictureSlot[] {
    if (payload.length < 2) return [];
    const view = new DataView(
        payload.buffer,
        payload.byteOffset,
        payload.byteLength,
    );
    const count = view.getUint16(0);
    const slots: PictureSlot[] = [];
    let at = 2;
    for (let i = 0; i < count; i++) {
        if (at + 2 > payload.length) break;
        const units = view.getUint16(at);
        at += 2;
        if (at + units * 2 + 4 > payload.length) break;
        let path = "";
        for (let k = 0; k < units; k++) {
            path += String.fromCharCode(view.getUint16(at + k * 2));
        }
        at += units * 2;
        const slot = view.getUint16(at);
        const kind = view.getUint16(at + 2);
        at += 4;
        if (path !== "") slots.push({ slot, name: baseName(path), kind });
    }
    return slots;
}
