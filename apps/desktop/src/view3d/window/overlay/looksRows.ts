/** The show's performers as the looks panel shows them (`LooksPanel.tsx`). */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { peopleQueryOptions } from "@/hooks/queries/usePeople";
import { groupLooksQueryOptions } from "@/hooks/queries/useGroupLooks";
import {
    hairChoiceOf,
    hairColorFor,
    hairGroupOf,
} from "@/view3d/core/marchers/hair";
import {
    SKIN_TONES,
    defaultPerformerBody,
    type PerformerBody,
} from "@/view3d/core/marchers/looks";
import type { PersonPicks } from "@/view3d/core/marchers/person";
import { useHairGroups } from "./HairControls";

/** One performer as the panel shows them. */
export interface LooksRow {
    id: number;
    label: string;
    section: string;
    picks: PersonPicks;
    body: PerformerBody;
    /** How they would look with other picks. */
    bodyWith: (picks: PersonPicks) => PerformerBody;
    /** Every part's value now, picked or automatic. */
    now: Required<Omit<PersonPicks, "seed">>;
    /** False when a hat covers it. */
    showsHair: boolean;
}

export function useLooksRows(): LooksRow[] {
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { data: people } = useQuery(peopleQueryOptions());
    const { data: groupLooks } = useQuery(groupLooksQueryOptions());
    const groups = useHairGroups().join();
    const choices = groupLooks?.hair;
    return useMemo(
        () =>
            (marchers ?? []).map((m) => {
                const picks = people?.[m.id] ?? {};
                const group = hairGroupOf(m.section);
                const bodyWith = (picks: PersonPicks) =>
                    defaultPerformerBody(m.id, {
                        varyHeight: true,
                        hair: hairChoiceOf(choices?.[group]),
                        picks,
                    });
                const body = bodyWith(picks);
                const [frame, build] = body.bodyType.split("-") as [
                    LooksRow["now"]["frame"],
                    LooksRow["now"]["build"],
                ];
                const skinTone = SKIN_TONES.indexOf(
                    body.skinTone as (typeof SKIN_TONES)[number],
                ) as LooksRow["now"]["skinTone"];
                return {
                    id: m.id,
                    label: m.drill_number,
                    section: m.section,
                    picks,
                    body,
                    bodyWith,
                    now: {
                        hairStyle: body.hair!.style,
                        hairColor:
                            picks.hairColor ??
                            hairColorFor(picks.seed ?? m.id, skinTone),
                        skinTone,
                        frame,
                        build,
                        height: Math.round(
                            body.heightClass * 100,
                        ) as LooksRow["now"]["height"],
                    },
                    showsHair: groups.split(",").includes(group),
                };
            }),
        [marchers, people, choices, groups],
    );
}
