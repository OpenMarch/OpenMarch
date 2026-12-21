import type { CueValue } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueChange } from "@/cues/equipment";
import {
    cueLeastLength,
    followNaturalLength,
    isMomentaryOnly,
    positionRoom,
    shortCues,
    unpreparedCues,
    whoFits,
    type TossPlace,
} from "@/cues/position";
import { compileShowCues, type ShowCueMarcher } from "@/cues/showCues";
import { refuse } from "./runCommand";
import type { CommandRefusal } from "./result";

/**
 * What `edit_cue` checks on a Position cue (ADR 0015 D-3; fork #1297), so an agent's edit keeps
 * the rules the lane keeps for a person: a spin or toss always has a length, a toss at its natural
 * length keeps it where it lands, and the cue only goes where its performers hold what it needs
 * and have the counts to play it. A cue that already broke a rule can still be edited: only what
 * the edit itself would break is refused.
 */

/** What these checks read of the show */
export interface PositionCueShow {
    readonly beats: readonly { id: number; duration: number; index: number }[];
    /** Every marchers row, items included */
    readonly marchers: readonly (ShowCueMarcher & { readonly type: string })[];
    readonly propIds: ReadonlySet<number>;
    /** The Equipment values the show adds (its flags') */
    readonly values: readonly CueValue[];
}

/** The show compiled with `cues`, as the lane compiles it */
const placeOf = (
    show: PositionCueShow,
    cues: readonly DatabaseCue[],
): TossPlace => ({
    ...compileShowCues(
        show.marchers.filter((m) => m.type !== "item"),
        show.beats.map((b) => ({ ...b, position: b.index })),
        cues,
        show.values,
        show.propIds,
    ),
    cues,
    beats: show.beats,
});

/** The refusal for making a spin or toss lasting; undefined for any other length */
export const positionLengthRefusal = (
    cue: DatabaseCue,
    length: number | null | undefined,
): CommandRefusal | undefined =>
    cue.type === "position" && length === null && isMomentaryOnly(cue.value)
        ? refuse(
              "invalid_params",
              tolgee.t("commands.editCue.alwaysHasLength"),
              { param: "length", expected: "a number of counts" },
          )
        : undefined;

/** `change` with a moved toss's natural length where it lands; any other change as it was */
export const positionChange = (
    show: PositionCueShow,
    cues: readonly DatabaseCue[],
    cue: DatabaseCue,
    change: CueChange,
): CueChange =>
    cue.type === "position" && change.beatId !== undefined
        ? followNaturalLength(placeOf(show, cues), cue, change)
        : change;

/** Which of cue `cueId`'s performers can't do it in `cues`, and the counts it needs to play */
function troubleOf(
    show: PositionCueShow,
    cues: readonly DatabaseCue[],
    cueId: number,
) {
    const cue = cues.find((c) => c.id === cueId)!;
    const place = placeOf(show, cues);
    // Past the stored counts they still hold what they hold on the last one
    const count =
        place.countOfBeat.get(cue.beatId) ??
        Math.max(0, place.beatIds.length - 1);
    const fits = new Set(
        whoFits({
            compiled: place.compiled,
            valueId: cue.value,
            marcherIds: cue.marcherIds,
            count,
        }),
    );
    const needs = (
        of: (
            compiled: TossPlace["compiled"],
            id: number,
        ) => ReadonlyMap<number, number>,
    ) =>
        Math.max(
            0,
            ...[...fits].map((id) => of(place.compiled, id).get(cueId) ?? 0),
        );
    const least =
        cue.length === null
            ? 0
            : Math.max(
                  cueLeastLength(
                      place,
                      { ...cue, marcherIds: [...fits] },
                      cue.beatId,
                  ),
                  needs(shortCues),
              );
    return {
        cue,
        place,
        unfit: cue.marcherIds.filter((id) => !fits.has(id)),
        least,
        tooShort: cue.length !== null && cue.length < least,
        /** Counts it needs before it to prepare, where it doesn't have them */
        prep: needs(unpreparedCues),
    };
}

/**
 * Why Position cue `cueId` can't become what it is in `after`, or undefined: someone would be in
 * it who holds something else there, it would be too short or too long to play, or it would have
 * no counts to prepare in. `length` is the length asked for, if any.
 */
export function positionEditRefusal(
    show: PositionCueShow,
    {
        before,
        after,
        cueId,
        length,
        added,
    }: {
        before: readonly DatabaseCue[];
        after: readonly DatabaseCue[];
        cueId: number;
        length: number | null | undefined;
        added: readonly number[];
    },
): CommandRefusal | undefined {
    const was = troubleOf(show, before, cueId);
    const now = troubleOf(show, after, cueId);
    const unfit = now.unfit.filter((id) => !was.unfit.includes(id));
    if (unfit.length > 0)
        return refuse("edit_refused", tolgee.t("commands.editCue.unfit"), {
            param: unfit.some((id) => added.includes(id))
                ? "add_performers"
                : "at",
            ids: unfit,
        });
    const asked = length !== undefined && length !== null;
    if (now.tooShort && (asked || !was.tooShort))
        return refuse(
            "edit_refused",
            tolgee.t("commands.editCue.tooShort", { count: now.least }),
            { param: "length", expected: `at least ${now.least}` },
        );
    if (asked && isMomentaryOnly(now.cue.value)) {
        const room = positionRoom({
            cues: after,
            marcherIds: now.cue.marcherIds,
            beatId: now.cue.beatId,
            exceptId: cueId,
            countOf: (id) => now.place.countOfBeat.get(id),
            showEnd: now.place.beatIds.length,
        });
        if (length > room)
            return refuse(
                "edit_refused",
                tolgee.t("commands.editCue.tooLong", { count: room }),
                { param: "length", expected: `at most ${room}` },
            );
    }
    if (now.prep > 0 && was.prep === 0)
        return refuse("edit_refused", tolgee.t("commands.editCue.noPrep"), {
            param: now.cue.beatId === was.cue.beatId ? "add_performers" : "at",
            expected: `${now.prep} counts free before it`,
        });
    return undefined;
}
