/**
 * The show's cues compiled in the editor (ADR 0015), with the same Equipment defaults the 3D View
 * uses: each section's usual equipment (`sectionCueCarry`, `cueSectionsOf`). The 2D field's
 * equipment tags, "Select Rifles" and the Equipment lane all read this one compile, so they agree
 * with each other and with the 3D View on who holds what.
 *
 * Counts are the compile's: count `c` is the c-th beat with a duration, and the number `c` is its
 * click. Pure: no React or database.
 */
import {
    compileCues,
    defaultCueValue,
    type CompiledCues,
    type CueInput,
    type CueMarcher,
    type CueValue,
    type PerformerCarry,
} from "@openmarch/core";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import { carryForSection } from "@/view3d/core/instruments/catalog";
import { cueSectionsOf } from "@/view3d/window/performers/cueSections";

/** What the compile reads of a performer. */
export interface ShowCueMarcher {
    readonly id: number;
    readonly section: string;
}

const NO_PROPS: ReadonlySet<number> = new Set();

/** What the compile reads of a beat. */
export interface ShowCueBeat {
    readonly id: number;
    readonly position: number;
    readonly duration: number;
}

export interface ShowCues {
    readonly compiled: CompiledCues;
    /** The compile's counts, in order: count `c` is `beatIds[c]`. */
    readonly beatIds: readonly number[];
    /** Each timed beat's count. */
    readonly countOfBeat: ReadonlyMap<number, number>;
    /** Each performer's section's usual equipment, as the compile groups it. */
    readonly usual: ReadonlyMap<number, PerformerCarry>;
    /** Each performer's section's usual Equipment value (a catalog item, or a fallback). */
    readonly usualValue: ReadonlyMap<number, string | null>;
}

/** What a performer of `section` usually holds: the section's instrument, flag or rifle. */
export const usualCarryOf = (section: string): PerformerCarry =>
    sectionCueCarry(section);

/**
 * The compile's counts: the timed beats in order. Count `c` is `beatIds[c]`. For what needs only
 * where each cue is (the Cues row), without compiling the cues.
 */
export function cueCounts<B extends ShowCueBeat>(
    beats: readonly B[],
): Pick<ShowCues, "beatIds" | "countOfBeat"> & { readonly timed: B[] } {
    const timed = beats
        .filter((b) => b.duration > 0)
        .sort((a, b) => a.position - b.position);
    return {
        timed,
        beatIds: timed.map((b) => b.id),
        countOfBeat: new Map(timed.map((b, c) => [b.id, c])),
    };
}

/**
 * Compiles the stored cues over the performers and timed beats. `values` are the ones the show
 * adds to the built-in library: its flags (`flagCueValues`, fork #985). `propIds` are the props'
 * marcher ids: a prop's turn is its Facing (ADR 0015, 2026-12-05 amendment), so the compile turns
 * them too, facing front until their first Facing cue. Other items take no cues and are left out.
 */
export function compileShowCues(
    marchers: readonly ShowCueMarcher[],
    beats: readonly ShowCueBeat[],
    cues: readonly CueInput[],
    values: readonly CueValue[] = [],
    propIds: ReadonlySet<number> = NO_PROPS,
): ShowCues {
    const { timed, beatIds, countOfBeat } = cueCounts(beats);
    const usual = new Map(marchers.map((m) => [m.id, usualCarryOf(m.section)]));
    const sections = cueSectionsOf(
        marchers.map((m) => ({
            section: m.section,
            model: carryForSection(m.section)?.model ?? null,
        })),
    );
    const sectionValue = new Map(
        sections.map((s) => [s.name.trim().toLowerCase(), s.equipment?.id]),
    );
    const usualValue = new Map(
        marchers.map((m) => [
            m.id,
            sectionValue.get(m.section.trim().toLowerCase()) ??
                defaultCueValue("equipment", usual.get(m.id)!),
        ]),
    );
    const compiled = compileCues({
        beats: timed.map((b) => ({ id: b.id, duration: b.duration })),
        marchers: [
            ...marchers.map(
                (m): CueMarcher => ({
                    id: m.id,
                    section: m.section,
                    carries: usual.get(m.id)!,
                }),
            ),
            ...[...propIds].map(
                (id): CueMarcher => ({
                    id,
                    section: "",
                    carries: "none",
                    type: "prop",
                }),
            ),
        ],
        cues,
        sections,
        values,
    });
    return { compiled, beatIds, countOfBeat, usual, usualValue };
}
