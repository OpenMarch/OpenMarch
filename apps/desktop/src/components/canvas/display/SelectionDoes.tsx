/**
 * What the selected performers do at the playhead, in the field's selection readout in Animate
 * (docs/timeline/ui.md, UI-31): one short entry per kind of cue that isn't at its default for
 * them ("Horns up", "Kneel", "Back", "Rifle", "Hidden"). With everything at its default there are no
 * entries.
 *
 * Where they don't all do the same, the entry says how they are split (UI-35): the two values
 * and how many have each ("Flag 8 · Rifle 4"), or with three or more how many values there are
 * ("Equipment: 4 different"). The split is the one the cue tab's chips count (`whoHasWhat.ts`).
 *
 * Each entry is a button on the one action (`cueShowInEffect`): it opens the kind's tab in the
 * toolbar, and picks the cue behind the entry when one cue sets it for all of them. The rule is
 * `cues/selectionDoes.ts`.
 */
import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { itemKeyOf } from "@/cues/equipmentItems";
import { equipmentValueName } from "@/cues/equipmentValueName";
import { directionOf, formatDegrees } from "@/cues/facing";
import { doesNow, hasNow } from "@/cues/doesNow";
import { isLibraryKind } from "@/cues/libraryCues";
import { libraryValueName } from "@/cues/libraryValueName";
import type { DoesEntry } from "@/cues/selectionDoes";
import type { CueCommands } from "@/cues/useCueCommands";
import { NO_POSE, OWN, type HasGroup } from "@/cues/whoHasWhat";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import ActionButton from "@/shortcuts/ActionButton";
import { useSay } from "@/components/toolbar/cues/useCueWords";
import { formatList } from "@/utilities/formatList";

/** Each kind's lane name, which is its tab's too */
const KIND_KEY = {
    position: "cues.lane.position",
    posture: "cues.lane.posture",
    equipment: "cues.lane.equipment",
    facing: "cues.lane.facing",
    visible: "cues.lane.visible",
} as const;

/** The most values a split's tooltip names, the largest first, before "and 3 more" */
const LISTED = 6;

/** The readout's entries: a button each, in the toolbar's tab order */
export function DoesEntries({
    commands,
}: {
    commands: Pick<CueCommands, "show" | "count" | "selectedIds" | "facingIds">;
}) {
    const { t } = useTranslate();
    const say = useSay();
    const sides = useFieldProperties()?.sideDescriptions;
    const entries = useMemo(() => doesNow(commands), [commands]);
    if (entries.length === 0) return null;
    const holding = (value: string | null): string => {
        // "Nothing" alone doesn't say of what
        if (value === null || itemKeyOf(value) === "none")
            return t("fieldDisplay.readout.noEquipment");
        return equipmentValueName(value, commands.show?.flags ?? [], (key) =>
            t(key as never),
        );
    };
    const facing = (degrees: number): string => {
        const direction = directionOf(degrees);
        if (direction === "front") return t("cues.facing.front");
        if (direction === "back") return t("cues.facing.back");
        if (direction === "side1")
            return sides?.verboseLeft ?? t("cues.facing.side1");
        if (direction === "side2")
            return sides?.verboseRight ?? t("cues.facing.side2");
        // Between the four directions: the angle, without its whole spins
        return formatDegrees(((degrees % 360) + 360) % 360);
    };
    /** A Position or Posture value's name: its own text, or the library's name for it */
    const pose = (value: string): string =>
        value === NO_POSE
            ? t("fieldDisplay.readout.noPosition")
            : libraryValueName(value, say);
    /** What one group of a split has, in the entry's own words */
    const groupWords = (kind: DoesEntry["kind"], group: HasGroup): string => {
        if (kind === "visible")
            return t(
                group.key === "off"
                    ? "cues.value.visibleOff"
                    : "cues.value.visibleOn",
            );
        if (kind === "facing") return facing(group.degrees ?? 0);
        if (isLibraryKind(kind)) return pose(group.key);
        return group.key === OWN
            ? t("fieldDisplay.readout.ownInstrument")
            : holding(group.key);
    };
    /**
     * Not all the same: the two values with how many have each, or how many values there are,
     * with each of them in `list` for the tooltip (the largest `LISTED`, then how many more)
     */
    const splitWords = (
        kind: DoesEntry["kind"],
    ): { words: string; list?: string } => {
        const groups = hasNow(kind, commands)?.groups ?? [];
        const [first, second] = groups;
        if (first && second && groups.length === 2)
            return {
                words: t("fieldDisplay.readout.split", {
                    first: groupWords(kind, first),
                    firstCount: first.ids.length,
                    second: groupWords(kind, second),
                    secondCount: second.ids.length,
                }),
            };
        // One value after all: some have it from a cue and the rest as their own
        if (first && groups.length === 1)
            return { words: groupWords(kind, first) };
        const parts = groups.slice(0, LISTED).map((group) =>
            t("fieldDisplay.readout.part", {
                name: groupWords(kind, group),
                count: group.ids.length,
            }),
        );
        if (groups.length > LISTED)
            parts.push(
                t("fieldDisplay.readout.partsMore", {
                    count: groups.length - LISTED,
                }),
            );
        return {
            words: t("fieldDisplay.readout.different", {
                kind: t(KIND_KEY[kind]),
                count: groups.length,
            }),
            list: formatList(parts),
        };
    };
    const wordsOf = (entry: DoesEntry): { words: string; list?: string } => {
        if (entry.state === "mixed") return splitWords(entry.kind);
        if (entry.kind === "equipment") return { words: holding(entry.value) };
        if (entry.kind === "visible")
            return { words: t("cues.value.visibleOff") };
        if (entry.kind === "facing") return { words: facing(entry.degrees) };
        return { words: pose(entry.value) };
    };
    return (
        <span
            role="group"
            aria-label={t("fieldDisplay.readout.does")}
            data-testid="selection-does"
            className="flex min-w-0 items-center gap-4"
        >
            {entries.map((entry) => {
                const picks = entry.state === "set" && entry.cueId !== null;
                const kind = t(KIND_KEY[entry.kind]);
                const { words, list } = wordsOf(entry);
                const split = entry.state === "mixed";
                return (
                    <ActionButton
                        key={entry.kind}
                        action="cueShowInEffect"
                        args={{ kind: entry.kind }}
                        data-testid={`selection-does-${entry.kind}`}
                        data-state={entry.state}
                        data-cue-id={
                            entry.state === "set"
                                ? (entry.cueId ?? undefined)
                                : undefined
                        }
                        tooltip={
                            picks
                                ? t("fieldDisplay.readout.pickCue", { kind })
                                : t("cues.lane.openTab", { lane: kind })
                        }
                        // "4 different" names each of them here
                        hint={list}
                        // A finger's target is 44 px tall: an unseen margin around the pill
                        className={clsx(
                            "bg-fg-2 text-body focus-visible:ring-accent touch:before:absolute touch:before:-inset-y-8 touch:before:inset-x-0 touch:before:content-[''] touch:h-28 touch:px-12 relative flex h-22 min-w-0 shrink items-center rounded-full px-8 whitespace-nowrap focus-visible:translate-y-0 focus-visible:ring-2",
                            // Two names and two numbers need the room
                            split ? "max-w-240" : "max-w-144",
                        )}
                    >
                        <span className="truncate">{words}</span>
                    </ActionButton>
                );
            })}
        </span>
    );
}
