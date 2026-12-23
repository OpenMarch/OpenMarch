/**
 * How each group wears its hair, in the settings panel's Performers tab
 * (`core/marchers/hair/choice.ts`): everyone's own, long hair in a bun, long
 * hair down, or one style on everyone.
 */
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerCompact,
} from "@openmarch/ui";
import {
    HAIR_GROUPS,
    HAIR_STYLES,
    hairChoiceOf,
    type HairChoice,
    type HairGroup,
    type HairStyle,
} from "@/view3d/core/marchers/hair";
import { groupLooksQueryOptions } from "@/hooks/queries/useGroupLooks";
import type { GroupLooksChange } from "@/view3d/core/marchers/groupLooks";
import { useFlatsWear } from "../uniformPack/useFlatsWear";
import { Segmented } from "./Panel";
import { useVenueRequest } from "./VenueControls";

const CHOICES = ["varied", "up", "down", "one"] as const;
type Choice = (typeof CHOICES)[number];

/** What "one style" starts on: what a guard most often wears. */
const FIRST_STYLE: HairStyle = "lowBun";

/** The groups with hair to see: the band's is under its hats, unless its uniform has none. */
export function useHairGroups(): HairGroup[] {
    const { settings } = useVenueRequest();
    const flats = useFlatsWear(settings?.uniformArtwork, settings?.uniformMode);
    const hatless = flats?.look.options.hat === false;
    return HAIR_GROUPS.filter((group) => group !== "band" || hatless);
}

export function HairPicker({ group }: { group: HairGroup }) {
    const { t } = useTranslate();
    const { data: looks } = useQuery(groupLooksQueryOptions());
    if (!looks) return null;
    const worn = hairChoiceOf(looks.hair?.[group]);
    const choice: Choice =
        worn === "varied" || worn === "up" || worn === "down" ? worn : "one";
    const pick = (hair: HairChoice) => {
        if (hair !== worn)
            window.view3d.requestLooksChange({
                hair: { [group]: hair },
            } satisfies GroupLooksChange);
    };
    const label = t(`view3d.hair.group.${group}`);
    return (
        <div className="flex flex-col gap-6">
            <Segmented
                value={choice}
                options={CHOICES.map((value) => ({
                    value,
                    label: t(`view3d.hair.choice.${value}`),
                }))}
                onChange={(next: Choice) =>
                    pick(next === "one" ? FIRST_STYLE : next)
                }
                label={label}
                testId={`view3d-hair-${group}`}
            />
            {choice === "one" && (
                <Select
                    value={worn}
                    onValueChange={(style) => pick(style as HairStyle)}
                >
                    <SelectTriggerCompact
                        label={t("view3d.hair.styleLabel", { group: label })}
                        className="w-full justify-start"
                    />
                    <SelectContent>
                        {HAIR_STYLES.map((style) => (
                            <SelectItem key={style} value={style}>
                                {t(`view3d.hair.style.${style}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            <p className="text-sub text-text/60">
                {t(`view3d.hair.note.${choice}`)}
            </p>
        </div>
    );
}
