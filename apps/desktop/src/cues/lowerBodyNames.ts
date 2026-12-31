/** What a Lower body cue is called: "Lunge left", "Plié in 2nd", "Kneel 30°". */
import { LOWER_BODY_KEYS } from "@/shortcuts/definitions";
import {
    directionOfShape,
    keyOfShape,
    lowerBodyValueName,
    positionOfShape,
    type LowerBodyShape,
} from "./lowerBody";

type Translate = (
    key: string,
    params?: Record<string, string | number>,
) => string;

/** `shape`'s name; `short` for a bar too narrow for it. A value this build doesn't know shows as stored. */
export function lowerBodyShapeName(
    shape: LowerBodyShape,
    t: Translate,
    short = false,
): string {
    const value = lowerBodyValueName(shape.value);
    if (value === null) return shape.value;
    const position = positionOfShape(shape);
    if (short)
        return value === "position"
            ? t(`cues.lowerBodyMenu.position${position}`)
            : t(`cues.lowerBodyShort.${value}`);
    const key = keyOfShape(shape, LOWER_BODY_KEYS);
    if (key) return t(`cues.lowerBody.${key}`);
    const degrees = directionOfShape(shape);
    if (degrees !== null) return t(`cues.lowerBodyAt.${value}`, { degrees });
    if (value === "plie" && position !== null)
        return t(
            `cues.lowerBodyIn.${shape.settings.depth === "grand" ? "grandPlie" : "demiPlie"}`,
            { position: t(`cues.lowerBodyMenu.position${position}`) },
        );
    return t(`cues.lowerBodyValue.${value}`);
}
