/** The library's toss ranges, read from its values, for the Position tests */
import { cueLibraryValue } from "@openmarch/core";

const maxOf = (id: string): number => {
    const field = cueLibraryValue(id)?.settings?.find((f) => f.key === "turns");
    if (field?.kind !== "number" || field.max === undefined)
        throw new Error(`${id} has no numbered toss`);
    return field.max;
};

export const FLAG_TOSS_TURNS_MAX = maxOf("builtin:flag.toss");
export const BLADE_TOSS_TURNS_MAX = maxOf("builtin:sabre.bladeToss");
