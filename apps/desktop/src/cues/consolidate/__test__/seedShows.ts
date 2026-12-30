/**
 * The browser tests' seeded shows (`e2e/browser`: the band, the dense worst case and the big
 * show) compiled directly, with the rows a timeline would draw for them: the whole band, each
 * family, each section and each saved group.
 */
import type { CueInput, CueType } from "@openmarch/core";
import type { ShowData } from "../../../../e2e/browser/showData.mjs";
import { compileShowCues, type ShowCues } from "../../showCues";
import {
    familyOfSection,
    kindHistory,
    rosterOf,
    type KindHistory,
    type Roster,
    type RowInput,
} from "../index";

export const KINDS: readonly CueType[] = [
    "position",
    "equipment",
    "facing",
    "posture",
    "visible",
];

export interface SeedShow {
    readonly data: ShowData;
    readonly roster: Roster;
    readonly everyone: readonly number[];
    /** The band, then families, sections and saved groups */
    readonly rows: readonly RowInput[];
    /** Only the sections: every performer in exactly one row */
    readonly sectionRows: readonly RowInput[];
    readonly cues: readonly CueInput[];
    compile(cues?: readonly CueInput[]): ShowCues;
    history(
        type: CueType,
        compiled?: ShowCues,
        previous?: KindHistory,
    ): KindHistory;
}

export function seedShow(data: ShowData): SeedShow {
    const marchers = data.marchers.map((m) => ({
        id: m.id,
        section: m.section,
        drill_prefix: m.prefix,
        drill_order: m.order,
    }));
    const everyone = marchers.map((m) => m.id);
    const roster = rosterOf(marchers, data.tags);
    const beats = [
        { id: 0, position: 0, duration: 0 },
        ...Array.from({ length: data.counts }, (_, i) => ({
            id: i + 1,
            position: i + 1,
            duration: 0.5,
        })),
    ];
    const cues: CueInput[] = data.cues.map((cue) => ({
        id: cue.id,
        type: cue.type,
        beatId: cue.beat,
        value: cue.value,
        length: cue.length,
        transition: cue.transition,
        marcherIds: cue.who,
    }));
    const sections = new Map<string, number[]>();
    const families = new Map<string, number[]>();
    for (const m of marchers) {
        sections.set(m.section, [...(sections.get(m.section) ?? []), m.id]);
        const family = familyOfSection(m.section);
        if (family !== undefined)
            families.set(family, [...(families.get(family) ?? []), m.id]);
    }
    const sectionRows = [...sections].map(([name, people]) => ({
        key: `section:${name}`,
        people,
    }));
    const rows: RowInput[] = [
        { key: "band", people: everyone },
        ...[...families].map(([name, people]) => ({
            key: `family:${name}`,
            people,
        })),
        ...sectionRows,
        ...data.tags.map((tag) => ({
            key: `tag:${tag.id}`,
            people: everyone.filter((id) => tag.ids.includes(id)),
        })),
    ];
    /** Where each cue of a compile starts, for `kindHistory` */
    const startsOf = new WeakMap<
        ShowCues,
        ReadonlyMap<number, number | undefined>
    >();
    const compile = (list: readonly CueInput[] = cues) => {
        const made = compileShowCues(marchers, beats, list);
        startsOf.set(
            made,
            new Map(
                list.map((cue) => [cue.id, made.countOfBeat.get(cue.beatId)]),
            ),
        );
        return made;
    };
    let compiled: ShowCues | null = null;
    return {
        data,
        roster,
        everyone,
        rows,
        sectionRows,
        cues,
        compile,
        history(type, from, previous) {
            const made = from ?? (compiled ??= compile());
            const starts = startsOf.get(made);
            return kindHistory({
                type,
                compiled: made.compiled,
                ids: everyone,
                previous,
                cueStart: (id) => starts?.get(id),
            });
        },
    };
}
