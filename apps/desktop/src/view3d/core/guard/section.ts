/**
 * A guard piece's cross-section, for telling which side of it a hand is on
 * and taking a hand round it: at `z` meters up the piece's +Z, the body
 * runs from `bottom` to `top` along its +Y and `half` either side in X.
 * Taken off the piece's model (`instruments/guard.ts`), simply: a box.
 * Pure: no three.js.
 */
import {
    FLAG6_POLE_RADIUS,
    RIFLE_STATIONS,
    SWING_FLAG,
    sectionAt,
} from "../instruments/guard";
import type { GuardFamilyId } from "./move";

export interface Section {
    top: number;
    bottom: number;
    half: number;
}
/** A piece's section at `z` meters up it from its origin. */
export type SectionAt = (z: number) => Section;

const round = (radius: number): SectionAt => {
    const section = { top: radius, bottom: -radius, half: radius };
    return () => section;
};
const [BUTT, MUZZLE] = [
    RIFLE_STATIONS[0].z,
    RIFLE_STATIONS[RIFLE_STATIONS.length - 1].z,
];

const SECTIONS: Record<GuardFamilyId, SectionAt> = {
    flag: round(FLAG6_POLE_RADIUS),
    // past an end the wood is as it is at that end
    rifle: (z) =>
        sectionAt(RIFLE_STATIONS, Math.min(MUZZLE, Math.max(BUTT, z))),
    // the blade at its widest (the sabre's lathe in guard.ts)
    sabre: round(0.0125),
    swingFlag: round(SWING_FLAG.radius),
    doubleSwingFlag: round(SWING_FLAG.radius),
};

/** The cross-section of `family`'s piece; null for a family that is not a guard piece. */
export const sectionOf = (family: string): SectionAt | null =>
    Object.hasOwn(SECTIONS, family) ? SECTIONS[family as GuardFamilyId] : null;
