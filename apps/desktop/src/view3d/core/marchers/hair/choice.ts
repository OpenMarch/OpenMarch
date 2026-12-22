/**
 * How a show has its performers wear their hair: a choice for each group, in
 * the show's 3D View settings (`venueSettings.ts`). It changes the style only;
 * the color, length and fullness stay the performer's own (`hairFor`). It
 * holds for the whole show: hair never changes from one count to the next
 * (owner, 2026-12-22). Pure: no three.js.
 */
import { FAMILIES, getSectionObjectByName } from "@/global/classes/Sections";
import {
    HAIR_STYLES,
    drawHairStyle,
    hairFor,
    type Hair,
    type HairStyle,
} from "./styles";

/** Who a choice is for: the guard, the front ensemble, and everyone else (winds, battery, drum majors). */
export const HAIR_GROUPS = ["guard", "frontEnsemble", "band"] as const;
export type HairGroup = (typeof HAIR_GROUPS)[number];

/**
 * Everyone's own ("varied"), long hair in a bun ("up"), long hair all the way
 * down ("down"), or one style on everyone.
 */
export type HairChoice = "varied" | "up" | "down" | HairStyle;
/** Each group's choice, as a show stores it, unchecked: {@link hairChoiceOf} reads one. */
export type HairChoices = Partial<Record<HairGroup, string>>;

/** Too short to put up or let down: "up" and "down" leave it as it is. */
export const SHORT_STYLES: readonly HairStyle[] = [
    "crop",
    "swept",
    "curls",
    "fade",
    "afro",
    "twists",
];
export const UP_STYLES: readonly HairStyle[] = ["lowBun", "highBun", "puff"];
export const DOWN_STYLES: readonly HairStyle[] = [
    "loose",
    "wavy",
    "curlyDown",
    "braidsDown",
    "locsDown",
    "shoulderCut",
];

/** The choice `value` names; varied for none, or for one a later build added. */
export const hairChoiceOf = (value: unknown): HairChoice =>
    value === "up" ||
    value === "down" ||
    HAIR_STYLES.includes(value as HairStyle)
        ? (value as HairChoice)
        : "varied";

export function hairGroupOf(section: string): HairGroup {
    const { family } = getSectionObjectByName(section.trim());
    return family === FAMILIES.Guard
        ? "guard"
        : family === FAMILIES.Pit
          ? "frontEnsemble"
          : "band";
}

/** Performer `id`'s hair under their group's `choice`; the rest as {@link hairFor}. */
export function chosenHair(
    choice: HairChoice,
    id: number,
    frame: "feminine" | "masculine",
    tone: number,
): Hair {
    const own = hairFor(id, frame, tone);
    if (choice === "varied") return own;
    if (choice !== "up" && choice !== "down") return { ...own, style: choice };
    const styles = choice === "up" ? UP_STYLES : DOWN_STYLES;
    return SHORT_STYLES.includes(own.style) || styles.includes(own.style)
        ? own
        : { ...own, style: drawHairStyle(id, frame, tone, styles) };
}
