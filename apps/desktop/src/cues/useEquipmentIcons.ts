import { useMemo } from "react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { isPerformer } from "@/global/classes/Marcher";
import {
    equipmentIconsAt,
    iconsKey,
    type EquipmentIconKey,
} from "./equipmentIcons";
import type { EditorCues } from "./useShowCues";

/** The icons the 2D field draws after drill numbers at a beat, and a key that changes with them. */
export interface LabelIcons {
    at(beat: number | null): {
        readonly key: string;
        readonly icons: ReadonlyMap<number, EquipmentIconKey>;
    };
}

/**
 * The compile's count the 2D field shows at spec beat `beat` (fractional while playing): the
 * count of the beat it has reached. Undefined before the first or for a beat without a duration.
 */
export function countAtFieldBeat(
    beats: readonly { id: number }[],
    countOfBeat: ReadonlyMap<number, number>,
    beat: number | null,
): number | undefined {
    if (beat === null) return undefined;
    const index = Math.max(1, Math.floor(beat + 1e-6));
    const at = beats[Math.min(index, beats.length - 1)];
    return at ? countOfBeat.get(at.id) : undefined;
}

/**
 * Where spec beat `beat` falls on the compile's count clock, where the number `c` is count c's
 * click: the count it has reached plus how far into that beat it is. Undefined as
 * `countAtFieldBeat`.
 */
export function countClockAtFieldBeat(
    beats: readonly { id: number }[],
    countOfBeat: ReadonlyMap<number, number>,
    beat: number | null,
): number | undefined {
    const count = countAtFieldBeat(beats, countOfBeat, beat);
    if (count === undefined || beat === null) return count;
    const index = Math.floor(beat + 1e-6);
    return index >= 1 && index < beats.length - 1
        ? count + Math.max(0, beat - index)
        : count;
}

const NONE = { key: "", icons: new Map<number, EquipmentIconKey>() } as const;

/**
 * What each performer holds at the field's beat, as the icon the 2D field draws after their drill
 * number (fork #992), for whom Show on field's Equipment icons says: performers holding something
 * other than their own instrument (the default), everyone, everyone in some sections, or nobody
 * (null).
 * `at` takes a spec beat (fractional while playing) and is cheap to call every frame: it works the
 * icons out again only when the count changes. `show` is the field's one compile (`useShowCues`),
 * which the facing carets read too.
 */
export function useEquipmentIcons(show: EditorCues | null): LabelIcons | null {
    const beats = useTimingObjects()?.beats;
    const shown = useUiSettingsStore(
        (s) => s.uiSettings.equipmentIcons ?? "changed",
    );
    // Some sections only (fork #1332), as one key so the list's identity doesn't matter
    const sectionsKey = useUiSettingsStore((s) =>
        (s.uiSettings.equipmentIconSections ?? []).join("\n"),
    );
    return useMemo(() => {
        if (!show || !beats || shown === "off") return null;
        const only = new Set(sectionsKey ? sectionsKey.split("\n") : []);
        if (
            shown === "changed" &&
            only.size === 0 &&
            !show.cues.some((c) => c.type === "equipment")
        )
            return null;
        const sections = new Map(show.marchers.map((m) => [m.id, m.section]));
        // Props and equipment are marchers rows too (props epic, fork #1239), but hold nothing
        const performers = new Set(
            show.marchers.filter(isPerformer).map((m) => m.id),
        );
        const usualValue = new Map(
            [...show.usualValue].filter(([id]) => performers.has(id)),
        );
        let lastCount: number | null = null;
        let last: {
            key: string;
            icons: ReadonlyMap<number, EquipmentIconKey>;
        } = NONE;
        return {
            at(beat) {
                const count = countAtFieldBeat(beats, show.countOfBeat, beat);
                if (count === undefined) return NONE;
                if (count === lastCount) return last;
                const icons = equipmentIconsAt({
                    compiled: show.compiled,
                    usualValue,
                    sectionOf: (id) => sections.get(id),
                    count,
                    shown,
                    sections: only,
                });
                lastCount = count;
                last = { key: iconsKey(icons), icons };
                return last;
            },
        };
    }, [show, beats, shown, sectionsKey]);
}
