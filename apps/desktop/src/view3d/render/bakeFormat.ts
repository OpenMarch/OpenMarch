// cspell:ignore glsl texel texels xyzw
/**
 * The bake's row format (performer-behavior.md section 8.3): the one place
 * that knows how a pose sample is stored in the bake texture. Everything
 * that writes or reads the bake (`channelBake.ts`, `composer.ts`'s GPU
 * pass, `composeMath.ts` on the CPU, the room budget) goes through here,
 * so a change of format is a change of this file.
 *
 * Format {@link BAKE_FORMAT}, `rgba32f-4x4`:
 *
 * - The texture is RGBA, 32-bit float.
 * - A row is one pose sample: every bone's skinning matrix, bone after bone.
 * - A bone is a 4×4 matrix in four texels, a column each (column-major, as
 *   three.js and GLSL keep them).
 * - Rows wrap into columns of `rowsPerColumn` rows, each column a row of
 *   bones wide. How tall a column may be and how wide the texture are the
 *   device's ({@link bakeLimits}): from 2,048 to {@link MAX_TEXTURE}.
 * - The leg turn's per-row data (`writeTurnData`) sits in the root bone's
 *   matrix's fourth row, which no vertex uses: the `w` of its first three
 *   texels.
 * - A hand bone's fourth row is its hand's shape (`core/marchers/hand.ts`):
 *   close, roll and tilt, and 1 plus the lift, so a matrix with none is a
 *   flat hand. The compose pass carries the row through untouched.
 *
 * The bake is a per-session cache: never saved, rebuilt from the GLB clips
 * each time the 3D View opens, so the format can change without a file
 * migration. Pure: no three.js at run time.
 *
 * On the CPU the bake keeps either all its texels (when the CPU composes,
 * `composer.ts`'s fallback) or an excerpt of a few bones
 * ({@link bakeExcerpt}): the texture's own copy goes once it's uploaded
 * ({@link releaseAfterUpload}).
 */
import type * as THREE from "three";

/** This format's tag, carried on every `ChannelBake`. */
export const BAKE_FORMAT = "rgba32f-4x4";
export type BakeFormat = typeof BAKE_FORMAT;

/** Floats in a texel (RGBA). */
export const TEXEL_FLOATS = 4;
/** Texels a bone takes in a row: a matrix column each. */
export const TEXELS_PER_BONE = 4;
/** Floats a bone takes in a row: its 4×4 matrix. */
export const BONE_FLOATS = TEXEL_FLOATS * TEXELS_PER_BONE;

/** Texture width (and height) every WebGL2 system supports. */
export const MIN_TEXTURE = 2048;

/** The widest (and tallest) the bake's texture gets, whatever the device allows. */
export const MAX_TEXTURE = 4096;

/**
 * Rows a column holds when no renderer is at hand (tests, the 2D figures'
 * bake, scripts): what every WebGL2 system supports. The 3D View sizes its
 * columns to the device instead ({@link bakeLimits}).
 */
export const MAX_ROWS_PER_COLUMN = MIN_TEXTURE;

const MiB = 1024 * 1024;

/**
 * The most memory the bake's texture may take on each platform before
 * built direction changes run out of room (`Performers.tsx`): past it a
 * change isn't built and its performers swap on the count. The texture's
 * size limit still applies under it. The rows every show needs (the clips
 * it plays, the holds) are baked whatever this says.
 *
 * - `desktop` (Electron): 256 MiB. A 4,096-texel GPU's widest texture is
 *   252 MiB (42 columns of 4,096 rows), enough for every change on a
 *   178-performer show (about 125,000 rows, 183 MiB).
 * - `web`, which iPads use: 160 MiB. A tab's GPU memory is shared with the
 *   whole system there, and Safari reloads a page that takes too much.
 *   Before the CPU copy was dropped, the web build held a 129 MB texture
 *   and a 129 MB copy of it for a big show; 160 MiB and a 25 MB excerpt
 *   (about 46 MB for a show with a flag, whose silks read 5 more bones) stay
 *   under that. Not yet measured on an iPad.
 */
export const BAKE_MEMORY_BUDGET = {
    desktop: 256 * MiB,
    web: 160 * MiB,
} as const;
export type BakePlatform = keyof typeof BAKE_MEMORY_BUDGET;

/** How big a bake may get on a device. */
export interface BakeLimits {
    /** Rows a column holds before the next column starts. */
    rowsPerColumn: number;
    /** The texture's widest, in texels. */
    maxWidth: number;
    /** The most bytes the texture may take for built changes to have room ({@link BAKE_MEMORY_BUDGET}). */
    maxBytes: number;
}

/** The limits every WebGL2 system meets, with no memory ceiling. */
export const BASE_LIMITS: Readonly<BakeLimits> = {
    rowsPerColumn: MAX_ROWS_PER_COLUMN,
    maxWidth: MAX_TEXTURE,
    maxBytes: Infinity,
};

/**
 * A device's bake limits from its renderer's `capabilities.maxTextureSize`:
 * columns as tall as the device allows, from 2,048 to {@link MAX_TEXTURE}
 * rows, a texture as wide, and the platform's memory budget.
 */
export function bakeLimits(
    maxTextureSize: number,
    platform: BakePlatform,
): BakeLimits {
    const side = Math.min(
        Math.max(Math.floor(maxTextureSize), MIN_TEXTURE),
        MAX_TEXTURE,
    );
    return {
        rowsPerColumn: side,
        maxWidth: side,
        maxBytes: BAKE_MEMORY_BUDGET[platform],
    };
}

/** Texels one row of `bones` bones takes: the width of a column. */
export const rowTexels = (bones: number) => bones * TEXELS_PER_BONE;

/** Bytes a full column of `bones` bones a row takes in the texture. */
export const columnBytes = (bones: number, rowsPerColumn: number) =>
    rowsPerColumn *
    rowTexels(bones) *
    TEXEL_FLOATS *
    Float32Array.BYTES_PER_ELEMENT;

/**
 * The most rows a bake with `bones` bones a row may hold: whole columns,
 * as many as fit both the texture's width and the memory budget.
 */
export function bakeCapacity(
    bones: number,
    limits: Partial<BakeLimits> = {},
): number {
    const { rowsPerColumn, maxWidth, maxBytes } = { ...BASE_LIMITS, ...limits };
    const columns = Math.min(
        Math.floor(maxWidth / rowTexels(bones)),
        Math.floor(maxBytes / columnBytes(bones, rowsPerColumn)),
    );
    return rowsPerColumn * Math.max(0, columns);
}

/**
 * The rows built direction changes may take (`LiveChanges.setRowBudget`):
 * what the bake may hold ({@link bakeCapacity}: the texture's size and the
 * memory budget) less the `others` rows everything else takes, and a column
 * to spare for edits. Never below 0.
 */
export function roomForBuiltChanges(
    bones: number,
    limits: BakeLimits,
    others: number,
): number {
    return Math.max(
        0,
        bakeCapacity(bones, limits) - others - limits.rowsPerColumn,
    );
}

/** How a bake's rows wrap: bones per row and rows per column. */
export interface BakeGrid {
    bones: number;
    rowsPerColumn: number;
}

/** A bake's texels on the CPU, as `bakeImage` gives them. */
export interface BakeImage {
    data: Float32Array;
    /** Texture width in texels. */
    width: number;
    rowsPerColumn: number;
}

/**
 * A few bones of every row of a bake, on the CPU, for the readers that need
 * only those once the texture's own copy is gone ({@link bakeExcerpt}).
 * The matrices are the texture's, float for float, less their fourth row,
 * which reads as 0, 0, 0, 1: a baked matrix's is that, but where the turn
 * data is (kept apart) and on a hand bone, whose shape an excerpt doesn't
 * have. Hands are drawn from the texture, never from an excerpt.
 */
export interface BakeExcerpt {
    /**
     * Row after row, `stride` floats a row: the kept bones' matrices, three
     * floats a column, then the row's turn data ({@link TURN_FIELDS}).
     */
    data: Float32Array;
    stride: number;
    /** The bone carrying the turn data; -1 when none does. */
    turnBone: number;
    /** Per bone of the bake: its place in a row of `data`, or -1 when not kept. */
    slot: Int16Array;
    kept: number;
}

/** What the CPU reads a bake from: all its texels, or an excerpt. */
export type BakeSource = BakeImage | BakeExcerpt;

const isExcerpt = (src: BakeSource): src is BakeExcerpt =>
    (src as BakeExcerpt).slot !== undefined;

/** The texel (x, y) holding bone `bone`'s first matrix column in row `row`. */
export function rowTexel(
    grid: BakeGrid,
    row: number,
    bone: number,
): [x: number, y: number] {
    const col = Math.floor(row / grid.rowsPerColumn);
    return [
        col * rowTexels(grid.bones) + bone * TEXELS_PER_BONE,
        row - col * grid.rowsPerColumn,
    ];
}

/** Bone `bone` of row `row`, `bones` to a row, as an offset into `img.data`. */
export function boneOffset(
    img: Pick<BakeImage, "width" | "rowsPerColumn">,
    bones: number,
    row: number,
    bone: number,
): number {
    const col = Math.floor(row / img.rowsPerColumn);
    return (
        ((row - col * img.rowsPerColumn) * img.width +
            col * rowTexels(bones) +
            bone * TEXELS_PER_BONE) *
        TEXEL_FLOATS
    );
}

/** The texels of a bake `width` × `height`, zeroed. */
export const newBakeData = (width: number, height: number) =>
    new Float32Array(width * height * TEXEL_FLOATS);

/** The bake's texture over `data` (from {@link newBakeData}), marked for upload. */
export function bakeTexture(
    three: Pick<typeof THREE, "DataTexture" | "RGBAFormat" | "FloatType">,
    data: Float32Array,
    width: number,
    height: number,
): THREE.DataTexture {
    const texture = new three.DataTexture(
        data,
        width,
        height,
        three.RGBAFormat,
        three.FloatType,
    );
    texture.needsUpdate = true;
    return texture;
}

/** A bake's texels from its texture, for reading on the CPU. */
export function bakeImage(bake: {
    format: BakeFormat;
    texture: THREE.DataTexture;
    rowsPerColumn: number;
}): BakeImage {
    if (bake.format !== BAKE_FORMAT)
        throw new Error(`bakeImage: a ${bake.format as string} bake`);
    const img = bake.texture.image as {
        data: Float32Array | null;
        width: number;
    };
    if (!img.data)
        throw new Error(
            "bakeImage: the texels went to the GPU (releaseAfterUpload); read the bake's excerpt",
        );
    return {
        data: img.data,
        width: img.width,
        rowsPerColumn: bake.rowsPerColumn,
    };
}

/** Floats a bone takes in a row of an excerpt: its matrix less the fourth row. */
const KEPT_FLOATS = 12;

/**
 * Bones `keep` of the first `rows` rows of `img`, `bones` to a row, copied
 * out: what CPU readers keep once the texture's copy is released. `turnBone`
 * is the bone carrying the turn data, if any.
 */
export function bakeExcerpt(
    img: BakeImage,
    bones: number,
    rows: number,
    keep: readonly number[],
    turnBone: number | null,
): BakeExcerpt {
    const slot = new Int16Array(bones).fill(-1);
    keep.forEach((bone, i) => (slot[bone] = i));
    const stride =
        keep.length * KEPT_FLOATS +
        (turnBone === null ? 0 : TURN_FIELDS.length);
    const excerpt: BakeExcerpt = {
        data: new Float32Array(rows * stride),
        stride,
        turnBone: turnBone ?? -1,
        slot,
        kept: keep.length,
    };
    copyToExcerpt(excerpt, 0, img, bones, rows);
    return excerpt;
}

/** The first `rows` rows of `img` into `excerpt`, from its row `start` on. */
export function copyToExcerpt(
    excerpt: BakeExcerpt,
    start: number,
    img: BakeImage,
    bones: number,
    rows: number,
): void {
    const { data, slot, kept, stride, turnBone } = excerpt;
    for (let row = 0; row < rows; row++) {
        const to = (start + row) * stride;
        for (let bone = 0; bone < bones; bone++) {
            if (slot[bone] < 0) continue;
            const from = boneOffset(img, bones, row, bone);
            const o = to + slot[bone] * KEPT_FLOATS;
            for (let c = 0; c < 4; c++)
                for (let k = 0; k < 3; k++)
                    data[o + c * 3 + k] = img.data[from + c * TEXEL_FLOATS + k];
        }
        if (turnBone < 0) continue;
        for (let k = 0; k < TURN_FIELDS.length; k++)
            data[to + kept * KEPT_FLOATS + k] = readTurnData(
                img,
                bones,
                row,
                turnBone,
                k,
            );
    }
}

/** Where bone `bone` of row `row` starts in `src.data`. */
function keptOffset(src: BakeExcerpt, row: number, bone: number): number {
    const s = src.slot[bone];
    if (s < 0) throw new Error(`bake excerpt: bone ${bone} isn't kept`);
    return row * src.stride + s * KEPT_FLOATS;
}

/**
 * Lets the texture's texels go once they're uploaded, so only the GPU holds
 * them. A later upload (a restored WebGL context) only allocates the
 * texture, blank: bake again then.
 */
export function releaseAfterUpload(texture: THREE.DataTexture): void {
    texture.onUpdate = () => {
        texture.onUpdate = null;
        const { width, height } = texture.image;
        texture.image = {
            data: null as unknown as Float32Array,
            width,
            height,
        };
        texture.source.dataReady = false;
    };
}

/** Writes bone `bone`'s matrix (16 column-major floats) into row `row`. */
export function writeBone(
    img: BakeImage,
    bones: number,
    row: number,
    bone: number,
    elements: ArrayLike<number>,
): void {
    img.data.set(elements, boneOffset(img, bones, row, bone));
}

/** Bone `bone`'s matrix in row `row`: a view of its 16 column-major floats. */
export function readBone(
    img: BakeImage,
    bones: number,
    row: number,
    bone: number,
): Float32Array {
    const o = boneOffset(img, bones, row, bone);
    return img.data.subarray(o, o + BONE_FLOATS);
}

/**
 * Entry `k` (column-major, 0 to 15) of bone `bone`'s matrix in row `row`;
 * not the fourth row's, which an excerpt doesn't keep.
 */
export function boneElement(
    src: BakeSource,
    bones: number,
    row: number,
    bone: number,
    k: number,
): number {
    if (!isExcerpt(src)) return src.data[boneOffset(src, bones, row, bone) + k];
    return src.data[keptOffset(src, row, bone) + (k >> 2) * 3 + (k & 3)];
}

/**
 * Bone `bone` between rows `a` and `b`: `(1 - f) · a + f · b`, into `into`
 * (16 column-major floats). From an excerpt the turn bone's fourth row is
 * that of any other bone, not the turn data.
 */
export function lerpBone(
    src: BakeSource,
    bones: number,
    a: number,
    b: number,
    f: number,
    bone: number,
    into: Float32Array,
): Float32Array {
    const { data } = src;
    const g = 1 - f;
    if (isExcerpt(src)) {
        const oa = keptOffset(src, a, bone),
            ob = keptOffset(src, b, bone);
        for (let c = 0; c < 4; c++) {
            const i = c * 4,
                k = c * 3;
            into[i] = g * data[oa + k] + f * data[ob + k];
            into[i + 1] = g * data[oa + k + 1] + f * data[ob + k + 1];
            into[i + 2] = g * data[oa + k + 2] + f * data[ob + k + 2];
            into[i + 3] = 0;
        }
        // as the full matrices blend it, rounding and all
        into[15] = g + f;
        return into;
    }
    const oa = boneOffset(src, bones, a, bone),
        ob = boneOffset(src, bones, b, bone);
    for (let k = 0; k < BONE_FLOATS; k++)
        into[k] = g * data[oa + k] + f * data[ob + k];
    return into;
}

/** The lane of each texel holding the turn data: `w`, the matrix's fourth row. */
const TURN_LANE = 3;

/** The turn data's fields, in order. */
export const TURN_FIELDS = ["x", "z", "yaw"] as const;

/**
 * Writes row `row`'s leg-turn data into the root bone `root`'s matrix: the
 * upper body's column (`x`, `z`) and the hip line's yaw.
 */
export function writeTurnData(
    img: BakeImage,
    bones: number,
    row: number,
    root: number,
    x: number,
    z: number,
    yaw: number,
): void {
    const o = boneOffset(img, bones, row, root) + TURN_LANE;
    img.data[o] = x;
    img.data[o + TEXEL_FLOATS] = z;
    img.data[o + 2 * TEXEL_FLOATS] = yaw;
}

/** Field `k` of row `row`'s leg-turn data ({@link TURN_FIELDS}): x, z, yaw. */
export function readTurnData(
    src: BakeSource,
    bones: number,
    row: number,
    root: number,
    k: number,
): number {
    if (!isExcerpt(src))
        return src.data[
            boneOffset(src, bones, row, root) + k * TEXEL_FLOATS + TURN_LANE
        ];
    if (root !== src.turnBone)
        throw new Error(`bake excerpt: bone ${root} has no turn data kept`);
    return src.data[row * src.stride + src.kept * KEPT_FLOATS + k];
}

/**
 * Writes the shape of the hand on bone `hand` (`HandShape`: close, roll,
 * tilt, lift) into its matrix's fourth row in row `row`.
 */
export function writeHandShape(
    img: BakeImage,
    bones: number,
    row: number,
    hand: number,
    [close, roll, tilt, lift]: readonly [number, number, number, number],
): void {
    const o = boneOffset(img, bones, row, hand) + TURN_LANE;
    img.data[o] = close;
    img.data[o + TEXEL_FLOATS] = roll;
    img.data[o + 2 * TEXEL_FLOATS] = tilt;
    img.data[o + 3 * TEXEL_FLOATS] = 1 + lift;
}

/** The uniforms {@link BAKE_GLSL} reads, but `uTurnRoot` (the compose setup's). */
export function bakeUniforms(bake: {
    texture: THREE.Texture;
    rowsPerColumn: number;
    bones: number;
}) {
    return {
        uAnim: { value: bake.texture },
        uRowsPerColumn: { value: bake.rowsPerColumn },
        uBones: { value: bake.bones },
    };
}

const fetchTexel = (k: number) =>
    `texelFetch(uAnim, ivec2(x${k ? ` + ${k}` : ""}, at.y), 0)`;
const LANE = "xyzw"[TURN_LANE];

/**
 * The bake's reads in GLSL, from the same constants as the functions
 * above: `bakedRow(row)` where a row starts, `bakedBone(bone, at)` a bone's
 * matrix there, `sampleBone` a bone between two rows, and `turnData(at)`
 * the leg turn's data (x, z, yaw). Declare `uAnim` (sampler2D) and
 * `uRowsPerColumn`, `uBones`, `uTurnRoot` (int) before it.
 */
export const BAKE_GLSL = /* glsl */ `ivec2 bakedRow(int row) {
  int col = row / uRowsPerColumn;
  return ivec2(col * uBones * ${TEXELS_PER_BONE}, row - col * uRowsPerColumn);
}
mat4 bakedBone(int bone, ivec2 at) {
  int x = at.x + bone * ${TEXELS_PER_BONE};
  return mat4(${fetchTexel(0)}, ${fetchTexel(1)},
              ${fetchTexel(2)}, ${fetchTexel(3)});
}
mat4 sampleBone(int bone, ivec2 a, ivec2 b, float f) {
  return (1.0 - f) * bakedBone(bone, a) + f * bakedBone(bone, b);
}
vec3 turnData(ivec2 at) {
  int x = at.x + uTurnRoot * ${TEXELS_PER_BONE};
  return vec3(${fetchTexel(0)}.${LANE}, ${fetchTexel(1)}.${LANE},
              ${fetchTexel(2)}.${LANE});
}
`;
