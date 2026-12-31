/**
 * A toss's rotations (docs/timeline/ui.md, UI-40): how many times the equipment turns in the air.
 * There is one toss per thing held (a flag's, a rifle's, a sabre's), and its cue stores the
 * rotations as a setting, up to what that thing can be thrown for (the cue library's `max`).
 *
 * - **A toss turns once a count unless told otherwise**: a 10-count rifle toss is a 10×. So the
 *   rotations of a new toss are its length in counts, up to the most its thing takes.
 * - **While they match the length they follow it.** A toss whose rotations are what its length
 *   gives is still on that rule: made longer or shorter, its rotations change with it. Once
 *   someone sets them to something else they stay as set. Nothing is stored to say which: "if
 *   they matched before the change, they match after" (`followRotations`).
 * - **An old double reads as before.** `rifle.toss2` is kept in the library for cues written
 *   before rotations were stored, and reads as a 2× toss. It is never written again: any change
 *   to a toss's rotations writes the one toss with its rotations (`tossWrite`).
 *
 * Pure, and on the cue library alone, so the planners, the settings line and the tests read the
 * same answers.
 */
import {
    CUE_LIBRARY,
    cueSettings,
    type CueSettingField,
    type CueValue,
    type PerformerCarry,
} from "@openmarch/core";

/** The setting a toss's cue keeps its rotations in */
export const ROTATIONS = "rotations";

type NumberField = Extract<CueSettingField, { kind: "number" }>;

const rotationsField = (
    value: CueValue | undefined,
): NumberField | undefined =>
    value?.natural === "momentary"
        ? value.settings?.find(
              (field): field is NumberField =>
                  field.key === ROTATIONS && field.kind === "number",
          )
        : undefined;

/**
 * Whether a value is a toss: thrown and caught, with rotations in the air. A drop spin isn't one:
 * it stays in the hands.
 */
export const isTossValue = (value: CueValue | undefined): boolean =>
    rotationsField(value) !== undefined;

/** The fewest and the most rotations a toss of `value` takes; 1 and 1 for anything else */
export function tossRange(value: CueValue | undefined): {
    min: number;
    max: number;
} {
    const field = rotationsField(value);
    const min = Math.max(1, field?.min ?? 1);
    return { min, max: Math.max(min, field?.max ?? min) };
}

/** `rotations` as a whole number a toss of `value` can take */
export function clampRotations(
    value: CueValue | undefined,
    rotations: number,
): number {
    const { min, max } = tossRange(value);
    const whole = Number.isFinite(rotations) ? Math.round(rotations) : min;
    return Math.min(max, Math.max(min, whole));
}

/**
 * How many rotations a toss cue has: its own setting, else the value's (1, or an old double's 2).
 * Null for anything that isn't a toss.
 */
export function tossRotations(
    value: CueValue | undefined,
    settings?: Readonly<Record<string, unknown>> | null,
): number | null {
    if (!isTossValue(value)) return null;
    const set = cueSettings(value, settings ?? {})[ROTATIONS];
    return clampRotations(value, typeof set === "number" ? set : 1);
}

/** The rotations a toss `length` counts long has unless told otherwise: one a count */
export const rotationsFor = (
    value: CueValue | undefined,
    length: number,
): number => clampRotations(value, length);

/** Whether a value is offered when adding: every one but an old double (`rifle.toss2`) */
export const isOffered = (value: CueValue): boolean =>
    (rotationsField(value)?.default ?? 1) === 1;

/** The one toss someone holding `held` has, or undefined for a horn or a drum */
export const tossFor = (held: PerformerCarry): CueValue | undefined =>
    CUE_LIBRARY.find(
        (value) =>
            value.type === "position" &&
            isTossValue(value) &&
            isOffered(value) &&
            value.fits.includes(held),
    );

/** The toss that is written in place of `value`: itself, or for an old double the one toss */
export function offeredToss(value: CueValue): CueValue {
    if (isOffered(value) || !isTossValue(value)) return value;
    return (
        CUE_LIBRARY.find(
            (other) =>
                other.type === value.type &&
                isTossValue(other) &&
                isOffered(other) &&
                other.fits.some((held) => value.fits.includes(held)),
        ) ?? value
    );
}

/** What a toss cue stores: the value, and its rotations where they aren't the value's own */
export interface TossWrite {
    readonly value: string;
    readonly settings: Record<string, unknown>;
}

/**
 * How a toss of `value` with `rotations` is stored: always as the one toss (never an old
 * double), its other settings kept, and the rotations left out where they are the value's own.
 */
export function tossWrite(
    value: CueValue,
    rotations: number,
    settings: Readonly<Record<string, unknown>> = {},
): TossWrite {
    const toss = offeredToss(value);
    const { [ROTATIONS]: _, ...rest } = settings;
    const turns = clampRotations(toss, rotations);
    return {
        value: toss.id,
        settings:
            turns === rotationsField(toss)?.default
                ? rest
                : { ...rest, [ROTATIONS]: turns },
    };
}

/**
 * What a toss stores after its length changes from `from` counts to `to`, or null when its
 * rotations stay as they are: they follow the length only while they match it ("if they matched
 * before the change, they match after").
 */
export function followRotations({
    value,
    settings,
    from,
    to,
}: {
    value: CueValue | undefined;
    settings?: Readonly<Record<string, unknown>> | null;
    from: number;
    to: number;
}): TossWrite | null {
    const before = tossRotations(value, settings);
    if (!value || before === null) return null;
    if (before !== rotationsFor(value, from)) return null;
    const after = rotationsFor(value, to);
    return after === before ? null : tossWrite(value, after, settings ?? {});
}
