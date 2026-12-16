import { BinaryReader } from "./binaryReader";

/**
 * A block of text the designer placed on the field, next to the formation it
 * describes ("HOLD", "Turn to face the side", "Flags swing one rank at a time…").
 */
export interface DrillFieldText {
    /** Stable source id for the text object. */
    id: string;
    /** The count whose formation the text annotates. */
    count: number;
    text: string;
}

/** Object type tags inside a `PRP8` chunk. */
const SHAPE_OBJECT = 1;
const TEXT_OBJECT = 2;
const TYPE4_OBJECT = 4;

/** A shape's kind byte: two corners, or a point list (3: open line, 4: closed polygon). */
const RECTANGLE_SHAPE = 0;
const LINE_SHAPE = 3;
const POLYGON_SHAPE = 4;

/** `u64 id`, common to every object. */
const ID_BYTES = 8;
/** A text box's four `f32` bounds. */
const BOX_BYTES = 16;
/** Flag bytes between a text object's bounds and its length-prefixed string. */
const TEXT_FLAG_BYTES = 4;
/** A rectangle shape's two corners, `4×f32`. */
const CORNER_BYTES = 16;
/** One point of a line or polygon, `f32 x, f32 y`. */
const POINT_BYTES = 8;
/** After a shape's points: `u8 flag, 9 bytes, u64 link`. */
const SHAPE_TRAILER_BYTES = 18;
/** A type-4 object after its type byte (46 bytes in all). */
const TYPE4_BODY_BYTES = 45;

/** What one `PRP8` chunk holds: its texts, and whether it has objects the reader does not carry. */
export interface FieldObjects {
    texts: DrillFieldText[];
    /** A type-1 object (a drawn rectangle, line or polygon) was read. */
    hasShapes: boolean;
    /** A type-4 object was read. */
    hasType4: boolean;
}

/**
 * `PRP8`: `u16 count`, then that many objects, each led by a type byte
 * (layout in FORMAT.md §2.9):
 * - `2`, a text box: `u64 id, 4×f32 bounds, 4 flags, u16 len, text`;
 * - `1`, a drawn shape: `u64 id, u8 kind`, then `4×f32` corners (kind 0) or
 *   `u16 n, n × (f32 x, f32 y)` (kind 3 line, 4 polygon), then 18 bytes;
 * - `4`, a fixed 46-byte object.
 * Only the texts are kept; shapes and type-4 objects are stepped over.
 *
 * The chunks are interleaved with the page frames rather than carrying a count
 * of their own: a `PRP8` appears in the stream directly after the frame it
 * belongs to, so the caller passes how many frames it has already read. That
 * lands each text on the formation it was placed beside — which is how the
 * holds in Show R line up with its subset pages, `"Subset for drums."`
 * included.
 *
 * Stops early rather than misreading at an unknown object type or shape kind,
 * keeping what it read before.
 */
export function readFieldObjects(
    payload: Uint8Array,
    count: number,
): FieldObjects {
    const out: FieldObjects = { texts: [], hasShapes: false, hasType4: false };
    const reader = new BinaryReader(payload);
    if (reader.remaining < 2) return out;
    const objectCount = reader.u16();

    for (let i = 0; i < objectCount; i++) {
        if (reader.remaining < 1) break;
        const type = reader.slice(1)[0]!;

        if (type === TEXT_OBJECT) {
            if (reader.remaining < ID_BYTES + BOX_BYTES + TEXT_FLAG_BYTES + 2) {
                break;
            }
            const id = reader.u64String();
            reader.skip(BOX_BYTES);
            reader.skip(TEXT_FLAG_BYTES);
            const length = reader.u16();
            if (length > reader.remaining) break;
            const text = reader.utf8(length).trim();
            if (text.length > 0) out.texts.push({ id, count, text });
            continue;
        }

        if (type === SHAPE_OBJECT) {
            const length = shapeLength(reader);
            if (length === undefined || length > reader.remaining) break;
            reader.skip(length);
            out.hasShapes = true;
            continue;
        }

        if (type === TYPE4_OBJECT) {
            if (reader.remaining < TYPE4_BODY_BYTES) break;
            reader.skip(TYPE4_BODY_BYTES);
            out.hasType4 = true;
            continue;
        }

        break;
    }

    return out;
}

/**
 * Bytes left in the shape object at the reader (just after its type byte), or
 * undefined for an unknown kind or a point count past the payload. Does not
 * move the reader.
 */
function shapeLength(reader: BinaryReader): number | undefined {
    const start = reader.position;
    if (reader.remaining < ID_BYTES + 1) return undefined;
    reader.skip(ID_BYTES);
    const kind = reader.slice(1)[0]!;
    let points: number | undefined;
    if (kind === RECTANGLE_SHAPE) {
        points = CORNER_BYTES;
    } else if (
        (kind === LINE_SHAPE || kind === POLYGON_SHAPE) &&
        reader.remaining >= 2
    ) {
        points = 2 + reader.u16() * POINT_BYTES;
    }
    reader.seek(start);
    if (points === undefined) return undefined;
    return ID_BYTES + 1 + points + SHAPE_TRAILER_BYTES;
}
