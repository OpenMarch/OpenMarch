import type { Checkpoint } from "@openmarch/core";

/** Yards from a goal line to midfield: 11-man (100 yards), and six- or eight-man (80 yards) */
const ELEVEN_MAN_MIDFIELD_YARDS = 50;
const SHORT_FIELD_MIDFIELD_YARDS = 40;

/** Five yards on a football grid at 8 to 5 */
const TEMPLATE_FIVE_YARD_STEPS = 8;

/**
 * The yard number at midfield of a football field, which is half its length between the goal
 * lines, read from its own yard lines: a line numbered "n" (the short name, the same in every
 * language) `d` yards from the center puts midfield at n + d.
 *
 * It is 40 only when most numbered lines say so, on both sides of the center. Anything else is
 * 50: 11-man fields, and fields whose numbers don't say.
 *
 * @param fiveYardSteps Steps between yard lines on this field's grid
 */
export function footballMidfieldYards(
    xCheckpoints: readonly Checkpoint[],
    fiveYardSteps = TEMPLATE_FIVE_YARD_STEPS,
): number {
    const numbered = xCheckpoints.filter((c) =>
        /^\d+(\.\d+)?$/.test(c.terseName),
    );
    const short = numbered.filter((c) => {
        const out =
            (Math.abs(c.stepsFromCenterFront) * 5) / fiveYardSteps +
            Number(c.terseName);
        return Math.abs(out - SHORT_FIELD_MIDFIELD_YARDS) < 0.1;
    });
    const isShort =
        short.length * 2 > numbered.length &&
        short.some((c) => c.stepsFromCenterFront < 0) &&
        short.some((c) => c.stepsFromCenterFront > 0);
    return isShort ? SHORT_FIELD_MIDFIELD_YARDS : ELEVEN_MAN_MIDFIELD_YARDS;
}
