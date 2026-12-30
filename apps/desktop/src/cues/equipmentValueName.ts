/**
 * What an Equipment value is called on screen, wherever the app says what performers hold (a cue
 * lane's bar, the field's selection readout): one of the show's flags by its own name, a catalog
 * item by its name ("Rifle"), or "Nothing". Pure, with the translator passed in.
 */
import { itemKeyOf } from "./equipmentItems";

export function equipmentValueName(
    value: string | null,
    flags: readonly { readonly value: string; readonly name: string }[],
    t: (key: string) => string,
): string {
    // one of the show's flags (fork #985): its own name
    const flag = value ? flags.find((f) => f.value === value) : undefined;
    if (flag) return flag.name;
    const key = value === null ? "none" : itemKeyOf(value);
    if (key === "none" || key === "winds" || key === "battery")
        return t(`cues.value.${key}`);
    return key ? t(`cues.item.${key}`) : (value ?? "");
}
