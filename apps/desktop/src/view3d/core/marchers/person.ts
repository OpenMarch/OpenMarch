/**
 * What a show picked by hand for one performer's own looks: their hair, skin
 * tone, body and height. Anything not picked stays automatic, drawn from the
 * marcher ID (`defaultPerformerBody`). Picks hold for the whole show: a
 * person doesn't change from one count to the next (owner, 2026-12-22). They
 * are stored a row a performer, in `view3d_people` (ADR 0010). Pure: no
 * three.js.
 */
import * as z from "zod";
import { HAIR_COLORS, HAIR_STYLES } from "./hair/styles";

export const PERSON_FRAMES = ["feminine", "masculine"] as const;
export const PERSON_BUILDS = ["slim", "average", "athletic", "full"] as const;
/** `HEIGHT_CLASSES` as percent, short to tall. */
export const PERSON_HEIGHTS = [90, 95, 100, 105, 110] as const;
/** `SKIN_TONES`' order, light to dark. */
export const PERSON_TONES = [0, 1, 2, 3, 4, 5] as const;

const COLOR_NAMES = Object.keys(HAIR_COLORS) as [
    keyof typeof HAIR_COLORS,
    ...(keyof typeof HAIR_COLORS)[],
];

const shape = {
    hairStyle: z.enum(HAIR_STYLES),
    hairColor: z.enum(COLOR_NAMES),
    skinTone: z.literal(PERSON_TONES),
    frame: z.enum(PERSON_FRAMES),
    build: z.enum(PERSON_BUILDS),
    height: z.literal(PERSON_HEIGHTS),
    /**
     * What the automatic parts are drawn from in place of the marcher ID:
     * Shuffle's new roll. Not a pick (`PICK_KEYS`).
     */
    seed: z.number().int().min(0).max(0xffff_ffff),
};

/** The parts a director picks, in the order they are shown. */
export const PICK_KEYS = [
    "hairStyle",
    "hairColor",
    "skinTone",
    "frame",
    "build",
    "height",
] as const;
export type PickKey = (typeof PICK_KEYS)[number];

const optional = <T extends z.ZodType>(value: T) =>
    value.optional().catch(undefined);
/** A stored row: field by field, so a style a later build adds loses only itself. */
const personSchema = z.object({
    hairStyle: optional(shape.hairStyle),
    hairColor: optional(shape.hairColor),
    skinTone: optional(shape.skinTone),
    frame: optional(shape.frame),
    build: optional(shape.build),
    height: optional(shape.height),
    seed: optional(shape.seed),
});
export type PersonPicks = z.infer<typeof personSchema>;

/** The picks in `json`, or none when it can't be read. */
export function parsePersonJson(json: string): PersonPicks {
    try {
        return withoutEmpty(personSchema.parse(JSON.parse(json)));
    } catch {
        return {};
    }
}

const withoutEmpty = (picks: PersonPicks): PersonPicks =>
    Object.fromEntries(
        Object.entries(picks).filter(([, value]) => value !== undefined),
    );

/** A change to one performer: a value picks, null goes back to automatic, absent leaves it. */
const patchSchema = z.strictObject({
    hairStyle: shape.hairStyle.nullable().optional(),
    hairColor: shape.hairColor.nullable().optional(),
    skinTone: shape.skinTone.nullable().optional(),
    frame: shape.frame.nullable().optional(),
    build: shape.build.nullable().optional(),
    height: shape.height.nullable().optional(),
    seed: shape.seed.nullable().optional(),
});
export type PersonPatch = z.infer<typeof patchSchema>;

/** What the 3D View asks the editor to store, one undo step. */
export const peopleChangeSchema = z
    .array(z.strictObject({ marcherId: z.number().int(), patch: patchSchema }))
    .min(1);
export type PeopleChange = z.infer<typeof peopleChangeSchema>;

export const patchPerson = (
    picks: PersonPicks,
    patch: PersonPatch,
): PersonPicks => {
    const next: Record<string, unknown> = { ...picks };
    for (const [key, value] of Object.entries(patch))
        if (value === null) delete next[key];
        else if (value !== undefined) next[key] = value;
    return withoutEmpty(next);
};

/** Everything back to what the marcher ID gives. */
export const RESET_PERSON: PersonPatch = {
    hairStyle: null,
    hairColor: null,
    skinTone: null,
    frame: null,
    build: null,
    height: null,
    seed: null,
};

/** Whether anything was picked by hand; a shuffled performer is still automatic. */
export const isPicked = (picks: PersonPicks | undefined): boolean =>
    PICK_KEYS.some((key) => picks?.[key] !== undefined);
