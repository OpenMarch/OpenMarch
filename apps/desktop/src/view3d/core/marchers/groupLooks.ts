/**
 * How the show's groups look in the 3D View, apart from its venue
 * (`view3d_looks`, ADR 0010 amendment 2026-12-22). Only hair so far: the
 * uniforms, horns and silks are still stored with the venue
 * (`venueSettings.ts`, #1201). Pure: no three.js.
 */
import * as z from "zod";
import { HAIR_GROUPS, hairChoiceOf } from "./hair/choice";

/**
 * How each group wears its hair where no hat covers it (`hair/choice.ts`):
 * "varied", "up", "down" or one style for everyone; absent means varied. Plain
 * strings, read through `hairChoiceOf`, so a style a later build adds reads as
 * varied here instead of losing the rest.
 */
const choice = z.string().max(32).optional();
export const hairChoicesSchema = z.object({
    guard: choice,
    frontEnsemble: choice,
    band: choice,
});

export const groupLooksSchema = z.object({
    hair: hairChoicesSchema.optional().catch(undefined),
});
export type GroupLooks = z.infer<typeof groupLooksSchema>;

/** What the 3D View asks the editor to store: only the groups that change. */
export const groupLooksChangeSchema = z.strictObject({
    hair: hairChoicesSchema.strict(),
});
export type GroupLooksChange = z.infer<typeof groupLooksChangeSchema>;

/** The stored object as it is, or an empty one when it can't be read. */
function objectIn(json: string | undefined): Record<string, unknown> {
    try {
        const value: unknown = json ? JSON.parse(json) : null;
        return value && typeof value === "object" && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

export const parseGroupLooksJson = (json: string | undefined): GroupLooks =>
    groupLooksSchema.parse(objectIn(json));

/** The JSON to store after `change`, keeping anything only a later build reads. */
export function changeGroupLooksJson(
    json: string | undefined,
    change: GroupLooksChange,
): string {
    const { hair } = parseGroupLooksJson(json);
    return JSON.stringify({
        ...objectIn(json),
        hair: { ...hair, ...change.hair },
    });
}

export const sameHair = (
    a: GroupLooks["hair"],
    b: GroupLooks["hair"],
): boolean =>
    HAIR_GROUPS.every((g) => hairChoiceOf(a?.[g]) === hairChoiceOf(b?.[g]));
