/**
 * How the built-in library writes its values, shared by `library.ts` and
 * the guard families' files beside this one.
 */
import type {
    CueSettingField,
    CueType,
    CueValue,
    PerformerCarry,
} from "../types";

/** A value that is lasting unless its cue says otherwise. */
export const lasting = (
    id: string,
    type: CueType,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    extra: Partial<CueValue> = {},
): CueValue => ({ id: `builtin:${id}`, type, name, label, fits, ...extra });

/** A Position value that changes over `transition` counts (1 is a snap). */
export const position = (
    id: string,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    extra: Partial<CueValue> = {},
): CueValue =>
    lasting(id, "position", name, label, fits, {
        defaultTransition: 1,
        ...extra,
    });

/**
 * A numbered toss's number, its whole turns in the air: 1 to 10 (owner,
 * 2026-12-12). The 3D View reads it as `turns` from the cue's settings,
 * through `cueSettingNumber`: the range lives here and nowhere else.
 */
export const TOSS_TURNS: Extract<CueSettingField, { kind: "number" }> = {
    key: "turns",
    kind: "number",
    default: 1,
    min: 1,
    max: 10,
    whole: true,
};

/**
 * A stored setting as the number its field allows: a number, or a string
 * that is one ("6"), kept inside the field's `min` and `max` and rounded
 * when the field is `whole`. Anything else is the field's default.
 */
export function cueSettingNumber(
    field: Extract<CueSettingField, { kind: "number" }>,
    stored: unknown,
): number {
    const text = typeof stored === "string" ? stored.trim() : null;
    const n =
        typeof stored === "number"
            ? stored
            : text !== null && text !== ""
              ? Number(text)
              : NaN;
    if (!Number.isFinite(n)) return field.default;
    const whole = field.whole ? Math.round(n) : n;
    return Math.min(
        field.max ?? Infinity,
        Math.max(field.min ?? -Infinity, whole),
    );
}

/** A toss or a flourish: momentary only, for `length` counts unless its cue says. */
export const toss = (
    id: string,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    length: number,
    extra: Partial<CueValue> = {},
): CueValue =>
    lasting(id, "position", name, label, fits, {
        natural: "momentary",
        locked: true,
        defaultLength: length,
        ...extra,
    });

/**
 * A spin that repeats: for `length` counts unless its cue says, or, as a
 * lasting cue, over and over until the performer's next lasting Position cue
 * (owner, 2026-12-22: "keep spinning low circle" until we change it).
 */
export const spin = (
    id: string,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    length: number,
): CueValue =>
    lasting(id, "position", name, label, fits, {
        natural: "momentary",
        defaultLength: length,
    });
