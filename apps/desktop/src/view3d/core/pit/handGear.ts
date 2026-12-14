/**
 * What a front ensemble player holds while playing (owner, 2026-12-13), by the instrument's gear
 * (`PitGear` in `catalog.ts`): a keyboard mallet in each hand, a birch shaft and a round yarn
 * head, or a hickory drum stick in each hand, tapering to a bead tip. Each leaves the fist
 * forward and a little in and down, so a mallet's head rests just above the bars. Built in the
 * body's frame (class 1.00) at the playing pose (`PIT_PLAYING` in `instruments/holds.ts`), each
 * riding its own hand, so they follow the hands wherever the arms are. Pure: no three.js.
 */
import { PIT_PLAYING, type ArmTargets } from "../instruments/holds";
import {
    PART_BLACK,
    PART_WOOD,
    colorPieces,
    cylinder,
    frameAt,
    smoothLathe,
    transformPiece,
    type Piece,
    type Vec3,
} from "../instruments/mesh";

/** sRGB: the birch shaft and the dark yarn head. */
export const MALLET_SHAFT_COLOR = 0xd8b98c;
export const MALLET_HEAD_COLOR = 0x2c2f3a;
/** sRGB: a drum stick's hickory. */
export const STICK_COLOR = 0xe2c596;

/** Where the shaft passes through the fist: this far up the fingers from the wrist. */
const GRIP = 0.065;
/** The shaft behind the fist, and the head's center ahead of it (m). */
const BUTT = 0.05;
const REACH = 0.33;
const SHAFT_RADIUS = 0.0045;
/** A medium yarn marimba mallet's head: about 1.3 inches across. */
export const MALLET_HEAD_RADIUS = 0.017;
/** The right mallet's way out of the fist: ahead, a little in and down. The left is its mirror. */
const ALONG_R: Vec3 = [0.12, -0.18, 1];

const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
};
const at = (p: Vec3, d: Vec3, k: number): Vec3 => [
    p[0] + d[0] * k,
    p[1] + d[1] * k,
    p[2] + d[2] * k,
];

/** A mallet's grip, head center and direction, in the body's frame at the playing pose. */
export function malletLine(side: "left" | "right"): {
    grip: Vec3;
    head: Vec3;
    along: Vec3;
} {
    const arm: ArmTargets =
        side === "right" ? PIT_PLAYING.right : PIT_PLAYING.left;
    const grip = at(arm.wrist, arm.fingers, GRIP);
    const along = unit(
        side === "right" ? ALONG_R : [-ALONG_R[0], ALONG_R[1], ALONG_R[2]],
    );
    return { grip, head: at(grip, along, REACH), along };
}

/** One hand's mallet: the shaft and the head, riding that hand. */
function mallet(side: "left" | "right", segments: number): Piece[] {
    const { grip, head, along } = malletLine(side);
    const shaft = cylinder(
        SHAFT_RADIUS,
        at(grip, along, -BUTT),
        at(head, along, -MALLET_HEAD_RADIUS * 0.6),
        segments,
        PART_WOOD,
    );
    const rings = segments;
    const profile: [number, number][] = [];
    for (let i = 0; i <= rings; i++) {
        const t = (i / rings) * Math.PI;
        profile.push([
            Math.max(MALLET_HEAD_RADIUS * Math.sin(t), 0.0001),
            -MALLET_HEAD_RADIUS * Math.cos(t),
        ]);
    }
    const ball = transformPiece(
        smoothLathe(profile, segments + 2, PART_BLACK),
        frameAt(head, along, [0, 1, 0]),
    );
    const bone = side === "right" ? "handR" : "handL";
    return colorPieces([shaft, ball], (part) =>
        part === PART_WOOD ? MALLET_SHAFT_COLOR : MALLET_HEAD_COLOR,
    ).map((p) => ({ ...p, bone }));
}

/** Both mallets, each riding its hand. */
export function pitMallets(): Piece[] {
    return [...mallet("right", 8), ...mallet("left", 8)];
}

/** A drum stick's length (a 5A: 16 inches), and how much of it is behind the fist. */
export const STICK_LENGTH = 0.406;
const STICK_BUTT = 0.11;

/**
 * One hand's drum stick, along the mallet's line: a hickory 5A, round at the butt, tapering
 * from about two thirds of the way along to a small bead tip.
 */
function stick(side: "left" | "right", segments: number): Piece[] {
    const { grip, along } = malletLine(side);
    const r = 0.0073;
    // (radius, distance along from the butt)
    const profile: [number, number][] = [
        [0.0001, 0],
        [r * 0.85, 0.0005],
        [r, 0.004],
        [r, STICK_LENGTH * 0.66],
        [0.0035, STICK_LENGTH - 0.022],
        [0.0026, STICK_LENGTH - 0.012],
        [0.0045, STICK_LENGTH - 0.007],
        [0.0035, STICK_LENGTH - 0.0015],
        [0.0001, STICK_LENGTH],
    ];
    const butt = at(grip, along, -STICK_BUTT);
    const piece = transformPiece(
        smoothLathe(profile, segments, PART_WOOD),
        frameAt(butt, along, [0, 1, 0]),
    );
    const bone = side === "right" ? "handR" : "handL";
    return colorPieces([piece], () => STICK_COLOR).map((p) => ({
        ...p,
        bone,
    }));
}

/** Both drum sticks, each riding its hand. */
export function pitSticks(): Piece[] {
    return [...stick("right", 8), ...stick("left", 8)];
}
