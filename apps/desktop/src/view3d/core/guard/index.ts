/**
 * The color guard's families: each one's positions (as holds) and moves,
 * in a file of its own (`flag.ts`, `rifle.ts`, `sabre.ts`). This file joins
 * them into one registry; `holds.ts` also imports the three for its hold
 * tables. Positions are addressed by their Position cue value's id, without
 * the "builtin:" prefix. How to add a position or a move: docs/3d/guard/README.md.
 * Pure: no three.js.
 */
import { currentCueValueId } from "@openmarch/core";
import {
    hold,
    type Hold,
    type HoldFamily,
    type HoldState,
} from "../instruments/holds";
import { FLAG } from "./flag";
import type { GuardFamilyId, GuardMove } from "./move";
import { RIFLE } from "./rifle";
import { SABRE } from "./sabre";

export type { GuardFamilyId } from "./move";

export interface GuardFamily {
    /** Position cue value (no "builtin:" prefix) to its hold, e.g. "rifle.vertical". */
    positions: Readonly<Record<string, Hold>>;
    /** Toss and spin cue values (no "builtin:" prefix) to their moves. */
    moves: Readonly<Record<string, GuardMove>>;
    /** The position a HoldState of "up" means for this family; absent keeps today's table. */
    defaultPosition?: string;
}

export const GUARD_FAMILIES: Readonly<Record<GuardFamilyId, GuardFamily>> = {
    flag: FLAG,
    rifle: RIFLE,
    sabre: SABRE,
};

/** A hold by state, as today, or by guard position id. */
export type HoldRef = HoldState | `${GuardFamilyId}.${string}`;

/** Own keys only: "constructor" and the like are not families. */
const isGuardFamily = (family: string): family is GuardFamilyId =>
    Object.hasOwn(GUARD_FAMILIES, family);

/** Whether `ref` is a horn state rather than a guard position. */
export const isHoldState = (ref: HoldRef): ref is HoldState =>
    ref === "up" || ref === "carry" || ref === "trail";

/** The hold `ref` names in `family`; a position of another family gives the family's "up". */
export function holdOf(family: HoldFamily, ref: HoldRef): Hold {
    if (isHoldState(ref)) return hold(family, ref);
    const positions = isGuardFamily(family)
        ? GUARD_FAMILIES[family].positions
        : {};
    return Object.hasOwn(positions, ref) ? positions[ref] : hold(family, "up");
}

const BUILTIN = "builtin:";

/**
 * The guard position a Position cue value names, or null. A renamed
 * value's old id names the position under its new one
 * (`CUE_VALUE_ALIASES`): compile already gives the new id, and this covers
 * a value that reaches the 3D View another way.
 */
export function guardPositionOf(value: string | null): HoldRef | null {
    if (!value?.startsWith(BUILTIN)) return null;
    const id = currentCueValueId(value).slice(BUILTIN.length);
    const family = id.slice(0, id.indexOf("."));
    if (!isGuardFamily(family)) return null;
    return Object.hasOwn(GUARD_FAMILIES[family].positions, id)
        ? (id as HoldRef)
        : null;
}

/** The move with id `id` (its cue value without "builtin:", e.g. "rifle.toss"), or null. */
export function guardMoveById(id: string): GuardMove | null {
    const family = id.slice(0, id.indexOf("."));
    if (!isGuardFamily(family)) return null;
    const { moves } = GUARD_FAMILIES[family];
    return Object.hasOwn(moves, id) ? moves[id] : null;
}

/**
 * The move a Position cue value plays, or null: a position, or a toss or
 * spin with no move yet. A renamed value's old id plays the move under its
 * new one (`CUE_VALUE_ALIASES`), as `guardPositionOf` names positions.
 */
export function guardMoveOf(value: string | null): GuardMove | null {
    if (!value?.startsWith(BUILTIN)) return null;
    return guardMoveById(currentCueValueId(value).slice(BUILTIN.length));
}
