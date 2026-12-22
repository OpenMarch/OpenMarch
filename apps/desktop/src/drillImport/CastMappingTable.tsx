import { useId } from "react";
import { useTranslate } from "@tolgee/react";
import { WarningIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
} from "@openmarch/ui";
import { getTranslatedSectionName, SECTIONS } from "@/global/classes/Sections";
import {
    asksStart,
    GUARD_STARTS,
    needsSection,
    type CastGroup,
    type CastPick,
    type CastPicks,
    type GuardStart,
} from "./castMapping";
import { sectionForInstrument } from "./drillInstruments";

/** The choice that leaves each performer the section of what they hold */
const EACH_OWN = "each-own";

const ORDER: Readonly<Record<CastGroup["confidence"], number>> = {
    ask: 0,
    check: 1,
    sure: 2,
};

interface CastMappingTableProps {
    groups: readonly CastGroup[];
    picks: CastPicks;
    onChange: (picks: CastPicks) => void;
}

/**
 * How a drill's labels map to OpenMarch's sections, one row per label: what the file says about
 * the group, the section it gets, and, for a guard the file gives no equipment, what it starts
 * with. The rows that need a pick come first; the rest are filled in and can be changed.
 */
export default function CastMappingTable({
    groups,
    picks,
    onChange,
}: CastMappingTableProps) {
    const { t } = useTranslate();
    const rank = (g: CastGroup) =>
        // By the suggestion, not the pick, so a row doesn't move as it's answered
        asksStart(g, undefined) ? 0 : ORDER[g.confidence];
    const rows = [...groups].sort((a, b) => rank(a) - rank(b));
    const named = groups.reduce((sum, g) => sum + g.named, 0);
    return (
        <div className="flex flex-col gap-12">
            <ul className="flex flex-col gap-8" data-testid="cast-mapping">
                {rows.map((group) => (
                    <CastRow
                        key={group.key}
                        group={group}
                        pick={picks[group.key]}
                        onPick={(pick) =>
                            onChange({ ...picks, [group.key]: pick })
                        }
                    />
                ))}
            </ul>
            {named > 0 && (
                <p className="text-sub text-text-subtitle">
                    {t("drillImport.cast.named", { count: named })}
                </p>
            )}
        </div>
    );
}

function CastRow({
    group,
    pick,
    onPick,
}: {
    group: CastGroup;
    pick: CastPick | undefined;
    onPick: (pick: CastPick) => void;
}) {
    const { t } = useTranslate();
    // Which performers an unanswered menu is for, said with its placeholder
    const labelsId = useId();
    const name = (section: string) => getTranslatedSectionName(section, t);
    const startNames: Record<GuardStart, string> = {
        flag: t("drillImport.cast.start.flag"),
        rifle: t("drillImport.cast.start.rifle"),
        sabre: t("drillImport.cast.start.sabre"),
        none: t("drillImport.cast.start.none"),
    };
    const [first, last] = group.labels;
    const labels = first === last ? first : `${first}–${last}`;
    const held = [
        ...new Set(
            group.holds.map((i) =>
                i === "sabre"
                    ? startNames.sabre
                    : name(sectionForInstrument(i)),
            ),
        ),
    ].join(", ");
    const unpicked = needsSection(group, pick);
    const asking = asksStart(group, pick);
    const unsure =
        group.confidence === "check" && !pick?.section && !pick?.eachOwn;
    const varied = group.varied.length > 0;
    // A row that asks shows nothing chosen until it's answered, so choosing "each own" counts
    const section =
        pick?.section ??
        (pick?.eachOwn ? EACH_OWN : group.suggested) ??
        (varied && !unpicked ? EACH_OWN : "");

    return (
        <li
            className="border-stroke bg-fg-2 rounded-6 flex flex-wrap items-center justify-between gap-x-16 gap-y-8 border px-12 py-8"
            data-testid={`cast-group-${group.key}`}
        >
            <div className="flex min-w-0 flex-1 basis-[12rem] flex-col gap-4">
                <span className="flex items-baseline gap-8">
                    <span id={labelsId} className="text-body font-bold">
                        {labels}
                    </span>
                    <span className="text-sub text-text-subtitle">
                        {t("drillImport.cast.performers", {
                            count: group.performerIds.length,
                        })}
                    </span>
                </span>
                <span className="text-sub text-text-subtitle">
                    {held
                        ? t("drillImport.cast.holds", { equipment: held })
                        : t("drillImport.cast.holdsNothing")}
                </span>
                {unsure && (
                    <span className="text-sub text-text flex items-center gap-4">
                        <WarningIcon
                            size={16}
                            className="text-yellow shrink-0"
                        />
                        {t("drillImport.cast.check")}
                    </span>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-8">
                <Select
                    value={section}
                    onValueChange={(value) =>
                        onPick({
                            ...pick,
                            section: value === EACH_OWN ? undefined : value,
                            eachOwn: value === EACH_OWN,
                        })
                    }
                >
                    <SelectTriggerButton
                        label={
                            section
                                ? t("drillImport.cast.sectionOf", {
                                      labels,
                                      section:
                                          section === EACH_OWN
                                              ? t("drillImport.cast.eachOwn")
                                              : name(section),
                                  })
                                : t("drillImport.cast.pickSection")
                        }
                        aria-describedby={section ? undefined : labelsId}
                        className={clsx(
                            "min-w-[11rem]",
                            unpicked && "border-yellow",
                        )}
                    />
                    <SelectContent>
                        {varied && (
                            <SelectItem value={EACH_OWN}>
                                {t("drillImport.cast.eachOwn")}
                            </SelectItem>
                        )}
                        {Object.values(SECTIONS).map((s) => (
                            <SelectItem key={s.name} value={s.name}>
                                {name(s.name)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {asking && (
                    <Select
                        value={pick?.start ?? ""}
                        onValueChange={(value) =>
                            onPick({ ...pick, start: value as GuardStart })
                        }
                    >
                        <SelectTriggerButton
                            label={
                                pick?.start
                                    ? t("drillImport.cast.startsWith", {
                                          labels,
                                          equipment: startNames[pick.start],
                                      })
                                    : t("drillImport.cast.pickStart")
                            }
                            aria-describedby={
                                pick?.start ? undefined : labelsId
                            }
                            className={clsx(
                                "min-w-[11rem]",
                                !pick?.start && "border-yellow",
                            )}
                        />
                        <SelectContent>
                            {GUARD_STARTS.map((start) => (
                                <SelectItem key={start} value={start}>
                                    {startNames[start]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
            </div>
        </li>
    );
}
