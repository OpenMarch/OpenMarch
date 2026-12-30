import { useMemo } from "react";
import { create } from "zustand";
import type { DatabaseCue } from "@/db-functions/cues";

/** What names a picked cue: its id and when it was made, since ids are per file. */
export interface CuePick {
    readonly cueId: number | null;
    readonly createdAt: string | null;
}

/** A cue named so another show's cue with the same id isn't taken for it */
type CueRef = Pick<DatabaseCue, "id" | "createdAt">;

/**
 * Who a change to the picked cue is for, when it was made for more than the selected performers
 * (docs/timeline/ui.md, UI-30): only the selected, who then get a cue of their own, or everyone in
 * the cue.
 */
export type CueScope = "only" | "all";

/**
 * The cue picked in a cue lane (fork #992): the one "Add selected to this cue", "Remove selected
 * from this cue", "Make momentary" and "Delete cue" act on. Null when none is picked; those
 * commands then act on the single Equipment cue on the playhead's count, if there is exactly one.
 * Not saved. A pick that names no cue in the open show (deleted, undone, or another show's cue
 * with the same id) counts as none (`pickedCueIn`), and `useCueCommands` clears it.
 *
 * `scope` goes with the pick: each newly picked cue starts on "only", so a change never reaches
 * performers the user didn't select unless they said so for that cue.
 *
 * `alike` holds the other cues picked with it by "Pick all like this" (docs/timeline/ui.md,
 * UI-32): the picked cue stays the lead, which every reader of `cueId` still sees, and a change
 * then reaches them all. Picking any cue, or none, lets go of them.
 */
interface CueSelectionState extends CuePick {
    readonly scope: CueScope;
    readonly alike: readonly CueRef[];
    readonly pick: (cue: CueRef | null) => void;
    /** Picks `lead` with `others` (every other cue like it): several cues picked together */
    readonly pickAlike: (lead: CueRef, others: readonly CueRef[]) => void;
    /** Keeps only these of the others: the ones still in the show */
    readonly keepAlike: (others: readonly CueRef[]) => void;
    readonly setScope: (scope: CueScope) => void;
}

const NONE: readonly CueRef[] = [];
const refOf = ({ id, createdAt }: CueRef): CueRef => ({ id, createdAt });
const sameRef = (a: CueRef, b: CueRef) =>
    a.id === b.id && a.createdAt === b.createdAt;

export const useCueSelectionStore = create<CueSelectionState>((set) => ({
    cueId: null,
    createdAt: null,
    scope: "only",
    alike: NONE,
    pick: (cue) =>
        set((s) => ({
            cueId: cue?.id ?? null,
            createdAt: cue?.createdAt ?? null,
            scope:
                cue && cue.id === s.cueId && cue.createdAt === s.createdAt
                    ? s.scope
                    : "only",
            alike: NONE,
        })),
    pickAlike: (lead, others) =>
        set((s) => {
            const rest = others
                .filter((o) => !sameRef(o, lead))
                .filter(
                    (o, i, all) => all.findIndex((x) => sameRef(x, o)) === i,
                )
                .map(refOf);
            return {
                cueId: lead.id,
                createdAt: lead.createdAt,
                scope:
                    lead.id === s.cueId && lead.createdAt === s.createdAt
                        ? s.scope
                        : "only",
                alike: rest.length === 0 ? NONE : rest,
            };
        }),
    keepAlike: (others) =>
        set((s) => {
            const kept = s.alike.filter((a) =>
                others.some((o) => sameRef(o, a)),
            );
            if (kept.length === s.alike.length) return s;
            return { alike: kept.length === 0 ? NONE : kept };
        }),
    setScope: (scope) => set({ scope }),
}));

/** The picked cue among `cues`: the one with its id and creation time, or null. */
export function pickedCueIn<C extends CueRef>(
    cues: readonly C[],
    { cueId, createdAt }: CuePick,
): C | null {
    if (cueId === null) return null;
    return (
        cues.find((c) => c.id === cueId && c.createdAt === createdAt) ?? null
    );
}

/**
 * Every picked cue among `cues` (UI-32): the lead first, then the others picked with it that are
 * still in the show, in the show's order. One cue unless "Pick all like this" picked several; none
 * when the lead isn't in the show.
 */
export function pickedCuesIn<C extends CueRef>(
    cues: readonly C[],
    pick: CuePick & { readonly alike: readonly CueRef[] },
): C[] {
    const lead = pickedCueIn(cues, pick);
    if (!lead) return [];
    if (pick.alike.length === 0) return [lead];
    return [
        lead,
        ...cues.filter(
            (c) => c !== lead && pick.alike.some((a) => sameRef(a, c)),
        ),
    ];
}

/**
 * The ids of every picked cue in `cues`, for the lanes to draw each of them picked. The same set
 * object while the pick and the cues are the same.
 */
export function usePickedCueIds(
    cues: readonly CueRef[] | undefined,
): ReadonlySet<number> {
    const cueId = useCueSelectionStore((s) => s.cueId);
    const createdAt = useCueSelectionStore((s) => s.createdAt);
    const alike = useCueSelectionStore((s) => s.alike);
    return useMemo(
        () =>
            new Set(
                pickedCuesIn(cues ?? [], { cueId, createdAt, alike }).map(
                    (c) => c.id,
                ),
            ),
        [cues, cueId, createdAt, alike],
    );
}
