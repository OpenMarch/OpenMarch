/**
 * A round drill prop's picture as a model: a cylinder the prop's size wearing the picture, written
 * by hand as the box is (`pictureBoxGlb.ts`), for the props `drillPropShapes.ts` calls round.
 *
 * The cylinder is in the stored model's axes: meters, +Y up, the origin on the ground at the
 * middle of its footprint, the front toward the audience (+Z). Its width and depth are its
 * diameters (equal for a round prop). A prop that stands up wears the picture wrapped once
 * around its side, stretched to the height, the right way up and read from outside: the picture's
 * middle at the front, its left on the audience's left, its two ends meeting at the back. The side is
 * {@link SEGMENTS} flat strips with smooth normals, so it shades round. The top and bottom are
 * plain. A floor piece (as thin as `isFloorProp` says) wears the picture on its top instead,
 * its top toward the back as the box's floor piece does, and is never thinner than the 3D View's
 * thinnest block. A diameter or height that is too small or not a number is the least one.
 *
 * Its body is a solid in the prop's own color, else gray: the caps, and what shows through a
 * picture's see-through parts, which `drillPropPictures.ts` fills with that color before the
 * picture comes here (`ROUND_PROP_BODY` in `drillPropShapes.ts`). A picture that comes still
 * see-through (a hollow round prop) is cut out (`alphaMode: "MASK"`), as on the box: a standing
 * one's side shows from inside too and it has no lid, which would frame the see-through parts; a
 * floor piece keeps its whole cylinder, the picture on top.
 */
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";
import { MIN_PROP_DEPTH_M } from "./drillPropShapes";
import {
    pictureModelGlb,
    type PictureBoxInput,
    type RgbColor,
    type TriangleMesh,
    type Vec2,
    type Vec3,
} from "./pictureBoxGlb";
import { atLeast, joined, rim, SEGMENTS } from "./meshParts";

export interface PictureCylinderInput extends PictureBoxInput {
    /** The body's color (the caps'), gray when left out */
    body?: RgbColor;
}

/** The side's normal at a rim point: straight out from the axis (across the ellipse) */
function sideNormal(x: number, z: number, rx: number, rz: number): Vec3 {
    const nx = x / (rx * rx);
    const nz = z / (rz * rz);
    const length = Math.hypot(nx, nz) || 1;
    return [nx / length, 0, nz / length];
}

const emptyMesh = (): TriangleMesh => ({
    positions: [],
    normals: [],
    uvs: [],
    indices: [],
});

/**
 * The side, from the ground to `y`: a column of corners at each step round, the first and last
 * at the back, so the picture's two ends meet there
 */
function side(rx: number, rz: number, y: number, pictured: boolean) {
    const mesh = emptyMesh();
    for (let k = 0; k <= SEGMENTS; k++) {
        const u = k / SEGMENTS;
        const [x, z] = rim(u, rx, rz);
        const normal = sideNormal(x, z, rx, rz);
        // The picture's top at the top, its bottom on the ground
        mesh.positions.push([x, y, z], [x, 0, z]);
        mesh.normals.push(normal, normal);
        mesh.uvs.push(pictured ? [u, 0] : [0, 0], pictured ? [u, 1] : [0, 0]);
    }
    for (let k = 0; k < SEGMENTS; k++) {
        // Top left, top right, bottom right, bottom left as seen from outside
        const [tl, bl, tr, br] = [2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 3];
        // Counter-clockwise seen from outside, as glTF's front faces are
        mesh.indices.push(tl, br, tr, tl, bl, br);
    }
    return mesh;
}

/**
 * A cap at height `y`, facing up or down. A pictured one wears the picture as the box's top does:
 * seen from above with the audience below, the picture's top toward the back.
 */
function cap(
    rx: number,
    rz: number,
    y: number,
    up: boolean,
    pictured: boolean,
): TriangleMesh {
    const normal: Vec3 = [0, up ? 1 : -1, 0];
    const uvOf = (x: number, z: number): Vec2 =>
        pictured ? [(x / rx + 1) / 2, (z / rz + 1) / 2] : [0, 0];
    const mesh = emptyMesh();
    mesh.positions.push([0, y, 0]);
    mesh.normals.push(normal);
    mesh.uvs.push(uvOf(0, 0));
    for (let k = 0; k < SEGMENTS; k++) {
        const [x, z] = rim(k / SEGMENTS, rx, rz);
        mesh.positions.push([x, y, z]);
        mesh.normals.push(normal);
        mesh.uvs.push(uvOf(x, z));
    }
    for (let k = 0; k < SEGMENTS; k++) {
        const a = 1 + k;
        const b = 1 + ((k + 1) % SEGMENTS);
        // Going round the rim turns counter-clockwise seen from above
        mesh.indices.push(...(up ? [0, a, b] : [0, b, a]));
    }
    return mesh;
}

/** The GLB of the cylinder `input` describes (see the module comment). */
export function pictureCylinderGlb(input: PictureCylinderInput): Uint8Array {
    const rx = atLeast(input.width, MIN_PROP_DEPTH_M) / 2;
    const rz = atLeast(input.depth, MIN_PROP_DEPTH_M) / 2;
    const y = atLeast(input.height, MIN_PROP_HEIGHT);
    const bottom = cap(rx, rz, 0, false, false);
    const colors = { plainColor: input.body };
    if (input.floor)
        return pictureModelGlb(
            cap(rx, rz, y, true, true),
            joined(side(rx, rz, y, false), bottom),
            input.picture,
            colors,
        );
    if (input.picture.cutout)
        return pictureModelGlb(side(rx, rz, y, true), bottom, input.picture, {
            ...colors,
            seenFromInside: true,
        });
    return pictureModelGlb(
        side(rx, rz, y, true),
        joined(cap(rx, rz, y, true, false), bottom),
        input.picture,
        colors,
    );
}
