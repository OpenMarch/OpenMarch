/**
 * A drill prop's picture as a model: a box the prop's size wearing the picture, written as a GLB
 * by hand (one mesh, one embedded image) so it needs no canvas or three.js and the model import
 * (`showAssets/modelImport`) can take it as it takes a picked file.
 *
 * The box is in the stored model's axes (`ModelSidecar`): meters, +Y up, the origin on the ground
 * at the middle of its footprint, the front toward the audience (+Z). A prop that stands up shows
 * the picture on its front and back, stretched to the face; a floor piece shows it on its top. The
 * other faces are plain gray. The box is never thinner than the 3D View's thinnest block, so a
 * floor piece's picture sits above the field rather than in its plane.
 *
 * A picture with see-through parts is cut out (`alphaMode: "MASK"`): a pixel under half opaque
 * isn't drawn, in the model and in the import's distant copy alike, whatever color the file
 * stores under it. A cut-out prop that stands up has no gray sides or top, which would frame the
 * see-through parts: only its two picture faces and its bottom, which faces the ground so no one
 * sees it, but keeps the model from above (the 2D outline) the whole footprint.
 */
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";

export interface PictureBoxInput {
    /** Meters along x (the prop's width), z (depth) and y (height) */
    width: number;
    depth: number;
    height: number;
    /** A floor piece: the picture goes on its top, not its front and back */
    floor: boolean;
    picture: {
        bytes: Uint8Array;
        mimeType: "image/png" | "image/jpeg";
        /** The picture has see-through parts, to be cut out */
        cutout?: boolean;
    };
}

/** A color as a picture stores it: sRGB, each 0–255 */
export interface RgbColor {
    r: number;
    g: number;
    b: number;
}

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

/** Triangles with a normal and a picture position per corner, counter-clockwise from outside */
export interface TriangleMesh {
    positions: Vec3[];
    normals: Vec3[];
    uvs: Vec2[];
    /** Three corners per triangle, indices into the lists above */
    indices: number[];
}

/** One quad's corners, clockwise seen from outside (top left first on a pictured face) */
interface Quad {
    corners: Vec3[];
    normal: Vec3;
    uvs: Vec2[];
}

/** The sides' color, linear RGBA */
const PLAIN_GRAY = [0.5, 0.5, 0.5, 1];

/** An sRGB channel (0–1) as glTF's linear color factors take it */
const toLinear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

/** A linear channel (0–1) as sRGB */
const toSrgb = (c: number) =>
    c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

/** The sides' gray as a picture stores it, to fill a picture's see-through parts with */
export const PLAIN_GRAY_SRGB: RgbColor = (() => {
    const v = Math.round(toSrgb(PLAIN_GRAY[0]!) * 255);
    return { r: v, g: v, b: v };
})();

/** `color` as glTF's linear RGBA color factor, opaque */
const linearFactor = ({ r, g, b }: RgbColor) => [
    ...[r, g, b].map((c) => toLinear(c / 255)),
    1,
];

/** The picture stretched over a face: top left, top right, bottom right, bottom left */
const PICTURE_UVS: Vec2[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
];
/**
 * The back face wears the picture the same way by x as the front (its left at -x), so from behind
 * it reads mirrored, as a print on a see-through sheet would. Listed from the back face's own top
 * left as seen from behind, which is at +x.
 */
const BACK_UVS: Vec2[] = [
    [1, 0],
    [0, 0],
    [0, 1],
    [1, 1],
];
const NO_UVS: Vec2[] = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
];

const quad = (corners: Vec3[], normal: Vec3, uvs = NO_UVS): Quad => ({
    corners,
    normal,
    uvs,
});

/** The faces of a box reaching ±x, 0 to y and ±z; the pictured ones take their uvs */
function boxFaces(x: number, y: number, z: number) {
    // Seen from above with the audience below: the picture's top toward the back
    const top = (uvs?: Vec2[]) =>
        quad(
            [
                [-x, y, -z],
                [x, y, -z],
                [x, y, z],
                [-x, y, z],
            ],
            [0, 1, 0],
            uvs,
        );
    const front = (uvs?: Vec2[]) =>
        quad(
            [
                [-x, y, z],
                [x, y, z],
                [x, 0, z],
                [-x, 0, z],
            ],
            [0, 0, 1],
            uvs,
        );
    const back = (uvs?: Vec2[]) =>
        quad(
            [
                [x, y, -z],
                [-x, y, -z],
                [-x, 0, -z],
                [x, 0, -z],
            ],
            [0, 0, -1],
            uvs,
        );
    const sides = [
        quad(
            [
                [x, y, z],
                [x, y, -z],
                [x, 0, -z],
                [x, 0, z],
            ],
            [1, 0, 0],
        ),
        quad(
            [
                [-x, y, -z],
                [-x, y, z],
                [-x, 0, z],
                [-x, 0, -z],
            ],
            [-1, 0, 0],
        ),
    ];
    const bottom = quad(
        [
            [-x, 0, z],
            [x, 0, z],
            [x, 0, -z],
            [-x, 0, -z],
        ],
        [0, -1, 0],
    );
    return { top, front, back, sides, bottom };
}

/** Quads as triangles: each quad's corners take its normal */
const meshOfQuads = (quads: Quad[]): TriangleMesh => ({
    positions: quads.flatMap((q) => q.corners),
    normals: quads.flatMap((q) => q.corners.map(() => q.normal)),
    uvs: quads.flatMap((q) => q.uvs),
    indices: quads.flatMap((_, i) => {
        // Counter-clockwise seen from outside, as glTF's front faces are
        const o = i * 4;
        return [o, o + 2, o + 1, o, o + 3, o + 2];
    }),
});

function quadsOf({ width, depth, height, floor, picture }: PictureBoxInput): {
    pictured: Quad[];
    plain: Quad[];
} {
    const { top, front, back, sides, bottom } = boxFaces(
        width / 2,
        Math.max(height, MIN_PROP_HEIGHT),
        depth / 2,
    );
    if (floor)
        return {
            pictured: [top(PICTURE_UVS)],
            plain: [front(), back(), ...sides, bottom],
        };
    return {
        pictured: [front(PICTURE_UVS), back(BACK_UVS)],
        plain: picture.cutout ? [bottom] : [...sides, top(), bottom],
    };
}

/** Bytes padded to a multiple of four with `fill` */
function padded(bytes: Uint8Array, fill: number): Uint8Array {
    const length = Math.ceil(bytes.length / 4) * 4;
    if (length === bytes.length) return bytes;
    const out = new Uint8Array(length).fill(fill);
    out.set(bytes);
    return out;
}

const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;

const bytesOf = (a: Float32Array | Uint16Array) =>
    new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/** The buffer views, accessors and binary chunk of one GLB as they are added */
class GlbParts {
    readonly bufferViews: Record<string, unknown>[] = [];
    readonly accessors: Record<string, unknown>[] = [];
    private readonly chunks: Uint8Array[] = [];
    private length = 0;

    /** A buffer view of `bytes`, starting on a four-byte boundary; returns its index */
    view(bytes: Uint8Array, target?: number): number {
        this.bufferViews.push({
            buffer: 0,
            byteOffset: this.length,
            byteLength: bytes.length,
            ...(target === undefined ? {} : { target }),
        });
        const chunk = padded(bytes, 0);
        this.chunks.push(chunk);
        this.length += chunk.length;
        return this.bufferViews.length - 1;
    }

    /** An accessor over a new view of `array`; returns its index */
    accessor(
        array: Float32Array | Uint16Array,
        type: "SCALAR" | "VEC2" | "VEC3",
        extra: Record<string, unknown> = {},
    ): number {
        const isIndex = array instanceof Uint16Array;
        const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
        this.accessors.push({
            bufferView: this.view(
                bytesOf(array),
                isIndex ? ELEMENT_ARRAY_BUFFER : ARRAY_BUFFER,
            ),
            componentType: isIndex ? UNSIGNED_SHORT : FLOAT,
            count: array.length / width,
            type,
            ...extra,
        });
        return this.accessors.length - 1;
    }

    /** One primitive drawing `mesh` with `material` */
    primitive(mesh: TriangleMesh, material: number) {
        const corners = mesh.positions;
        const positions = new Float32Array(corners.flat());
        const axis = (pick: (...v: number[]) => number) =>
            [0, 1, 2].map((a) => pick(...corners.map((c) => c[a]!)));
        return {
            attributes: {
                POSITION: this.accessor(positions, "VEC3", {
                    // As stored: the validator checks the bounds against the floats
                    min: [...new Float32Array(axis(Math.min))],
                    max: [...new Float32Array(axis(Math.max))],
                }),
                NORMAL: this.accessor(
                    new Float32Array(mesh.normals.flat()),
                    "VEC3",
                ),
                TEXCOORD_0: this.accessor(
                    new Float32Array(mesh.uvs.flat()),
                    "VEC2",
                ),
            },
            indices: this.accessor(new Uint16Array(mesh.indices), "SCALAR"),
            material,
        };
    }

    /** The GLB file: the JSON chunk with `json`'s buffer, then the binary chunk */
    glb(json: Record<string, unknown>): Uint8Array {
        const jsonChunk = padded(
            new TextEncoder().encode(
                JSON.stringify({
                    ...json,
                    accessors: this.accessors,
                    bufferViews: this.bufferViews,
                    buffers: [{ byteLength: this.length }],
                }),
            ),
            0x20,
        );
        const total = 12 + 8 + jsonChunk.length + 8 + this.length;
        const out = new Uint8Array(total);
        const data = new DataView(out.buffer);
        data.setUint32(0, 0x46546c67, true); // "glTF"
        data.setUint32(4, 2, true);
        data.setUint32(8, total, true);
        data.setUint32(12, jsonChunk.length, true);
        data.setUint32(16, 0x4e4f534a, true); // "JSON"
        out.set(jsonChunk, 20);
        let at = 20 + jsonChunk.length;
        data.setUint32(at, this.length, true);
        data.setUint32(at + 4, 0x004e4942, true); // "BIN"
        at += 8;
        for (const chunk of this.chunks) {
            out.set(chunk, at);
            at += chunk.length;
        }
        return out;
    }
}

const material = (
    pbr: Record<string, unknown>,
    extra: Record<string, unknown> = {},
) => ({
    pbrMetallicRoughness: { ...pbr, metallicFactor: 0, roughnessFactor: 1 },
    ...extra,
});

/** The GLB of the box `input` describes (see the module comment). */
export function pictureBoxGlb(input: PictureBoxInput): Uint8Array {
    const { pictured, plain } = quadsOf(input);
    return pictureModelGlb(
        meshOfQuads(pictured),
        meshOfQuads(plain),
        input.picture,
    );
}

/**
 * A GLB of one mesh in two parts: `pictured` wearing `picture` (cut out when it says so) and
 * `plain` in `plainColor`, gray when left out. The picture is embedded once. `seenFromInside`
 * makes the pictured part double-sided, so its inside shows through a cut-out (three.js lights
 * it with the normal turned round); without it the file is as it always was.
 */
export function pictureModelGlb(
    pictured: TriangleMesh,
    plain: TriangleMesh,
    picture: PictureBoxInput["picture"],
    {
        plainColor,
        seenFromInside = false,
    }: { plainColor?: RgbColor; seenFromInside?: boolean } = {},
): Uint8Array {
    const parts = new GlbParts();
    // A shape with no plain part (a sphere) has no plain primitive: glTF has no empty one
    const primitives = [
        parts.primitive(pictured, 0),
        ...(plain.indices.length > 0 ? [parts.primitive(plain, 1)] : []),
    ];
    const materials = [
        material(
            { baseColorTexture: { index: 0 } },
            {
                // glTF's default cutoff, 0.5
                ...(picture.cutout ? { alphaMode: "MASK" } : {}),
                ...(seenFromInside ? { doubleSided: true } : {}),
            },
        ),
        material({
            baseColorFactor: plainColor ? linearFactor(plainColor) : PLAIN_GRAY,
        }),
    ];
    const image = parts.view(picture.bytes);
    const CLAMP_TO_EDGE = 33071;
    return parts.glb({
        asset: { version: "2.0", generator: "OpenMarch drill import" },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives }],
        materials,
        textures: [{ source: 0, sampler: 0 }],
        samplers: [{ wrapS: CLAMP_TO_EDGE, wrapT: CLAMP_TO_EDGE }],
        images: [{ bufferView: image, mimeType: picture.mimeType }],
    });
}

/** A GLB of one plain mesh in `color`, gray when left out: a generated shape with no picture */
export function plainModelGlb(
    mesh: TriangleMesh,
    color?: RgbColor,
): Uint8Array {
    const parts = new GlbParts();
    const primitive = parts.primitive(mesh, 0);
    return parts.glb({
        asset: { version: "2.0", generator: "OpenMarch drill import" },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [primitive] }],
        materials: [
            material({
                baseColorFactor: color ? linearFactor(color) : PLAIN_GRAY,
            }),
        ],
    });
}
