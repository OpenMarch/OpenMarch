import { useEffect, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { equipmentCatalog, whoHasValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { editCuesMutationOptions, type CueEdit } from "@/hooks/queries/useCues";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useLockedIds } from "@/items/lockedItems";
import { isPerformer } from "@/global/classes/Marcher";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useSettledPlayheadBeat } from "@/timeline/settledPlayhead";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { setLaneShown, type TimelineLaneId } from "@/timeline/timelineLanes";
import { requestLaneReveal } from "@/timeline/laneReveal";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { takesFacing, useShowCues, type EditorCues } from "./useShowCues";
import { pickedCueIn, useCueSelectionStore } from "./cueSelectionStore";
import {
    describePerformers,
    type LabelHolders,
    type LabelWords,
} from "./cueLabel";
import {
    editedPerformers,
    equipmentCuesOn,
    equipmentValueOfChoice,
    heldValueAt,
    planAddToCue,
    planCueChange,
    planCuesMove,
    planEquipmentSet,
    equipmentSetIsEmpty,
    type CueChange,
    withRecent,
    type EquipmentChoice,
} from "./equipment";
import { itemKeyOf } from "./equipmentItems";
import { planVisibleSet, visibleAlready } from "./visible";
import { endAtCount, type EndRefusal } from "./cueEdges";
import {
    facingAlready,
    planFacingSet,
    facingValueOf,
    type FacingChoice,
} from "./facing";
import { partOf, planFacingEdit, useFacingSplitStore } from "./facingSplit";

import { playheadCueBeat, playheadCueCount } from "./cueBeat";

export { playheadCueBeat, playheadCueCount };

/** Shows lane `id` when the user had hidden it (saved with the UI settings). */
function revealLane(id: TimelineLaneId) {
    const { uiSettings } = useUiSettingsStore.getState();
    if (uiSettings.timelineLanes[id] === false) setLaneShown(id, true);
}

/** Remembers `choice` among the field menu's recent items (saved with the UI settings). */
function rememberChoice(choice: EquipmentChoice) {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    const recent = withRecent(uiSettings.recentEquipment, choice);
    if (recent.join() !== uiSettings.recentEquipment.join())
        setUiSettings({ ...uiSettings, recentEquipment: recent });
}

export interface CueCommands {
    readonly show: EditorCues | null;
    /** The selected performers' ids, items left out: who Equipment cues reach. */
    readonly selectedIds: readonly number[];
    /**
     * The selected performers' and props' ids (`takesFacing`): who Facing cues reach, since a
     * prop's turn is its Facing (ADR 0015, 2026-12-05 amendment). Equipment items left out.
     */
    readonly facingIds: readonly number[];
    /** Whether a Facing cue can be set now: someone who turns is selected, at a count. */
    readonly canSetFacing: () => boolean;
    /**
     * The beat a cue made now sits on, or null without beats. Past the stored counts it is an
     * endless id, which the write stores first (`playheadCueBeat`).
     */
    readonly beatId: number | null;
    /** The compile's count at the playhead, or null. */
    readonly count: number | null;
    /** Whether every selected performer already holds what `choice` gives them. */
    readonly holdsAlready: (choice: EquipmentChoice) => boolean;
    /** Whether `choice` can be set now: a selection, and a count at the playhead. */
    readonly canSet: (choice: EquipmentChoice) => boolean;
    /** Sets `choice` for the selection at the playhead, as one undo step, and remembers it. */
    readonly setEquipment: (choice: EquipmentChoice) => void;
    /** Who holds any of the Equipment `values` at the playhead. */
    readonly holders: (values: readonly string[]) => readonly number[];
    /** Selects whoever holds one of `values`; with `add`, keeps the selection and adds them */
    readonly selectHolding: (values: readonly string[], add?: boolean) => void;
    /**
     * Selects everyone holding what someone selected holds at the playhead (their own instrument,
     * an item, a show flag or nothing), as Select same section does for sections (#1382)
     */
    readonly selectSameHolding: (add?: boolean) => void;
    /** The cue the cue commands act on (`useCueSelectionStore`), or null. */
    readonly cue: DatabaseCue | null;
    /** The cue's performers after adding or removing the selection; null when nothing changes. */
    readonly edited: (edit: "add" | "remove") => number[] | null;
    /**
     * Adds or removes the selection, as one undo step, and names the cue for its new performers;
     * removing everyone deletes the cue. Those added leave the cue of theirs it replaces
     * (`planAddToCue`).
     */
    readonly editPerformers: (edit: "add" | "remove") => void;
    /** Makes the cue lasting (null) or momentary for `length` counts. */
    readonly setLength: (length: number | null) => void;
    /**
     * Moves the cue to the playhead's count, as one undo step. A Facing cue only some of whose
     * performers are selected moves only them (`planFacingEdit`).
     */
    readonly moveToPlayhead: () => void;
    /**
     * Moves the cue to beat `beatId` (Move to count…, fork #1381), as Move cue to playhead moves
     * it: one undo step, and a Facing cue only some of whose performers are selected moves only
     * them.
     */
    readonly moveTo: (beatId: number) => void;
    /**
     * Moves every cue in `cueIds` to beat `beatId`, each keeping its turn, as one undo step: a
     * Facing keyframe's cues, as dragging its diamond moves them (`planCuesMove`).
     */
    readonly moveCues: (cueIds: readonly number[], beatId: number) => void;
    /**
     * What ending the cue at the playhead's count would do, by the end edge's rule
     * (`endAtCount`): its new length (null: lasting), or why it can't: no count at the playhead,
     * the playhead not after its start, past the next cue that stops it, or it ends there already.
     */
    readonly endToPlayhead: () =>
        | {
              readonly length: number | null;
          }
        | { readonly refused: EndRefusal | "noCount" }
        | null;
    /** Ends the cue at the playhead's count (momentary for that many counts), as one undo step. */
    readonly endAtPlayhead: () => void;
    /** Whether every selected performer already faces what `choice` gives at the playhead. */
    readonly facingAlready: (choice: FacingChoice) => boolean;
    /** Turns the selection from the paused playhead (one instant, lasting cue), as one undo step. */
    readonly setFacing: (choice: FacingChoice) => void;
    /**
     * Whether every selected performer and prop is already on the field (`on`), or off it, at the
     * playhead (fork #1245).
     */
    readonly visibleAlready: (on: boolean) => boolean;
    /**
     * Puts the selected performers and props on the field (`on`) or off it from the paused
     * playhead (one instant, lasting Visible cue), as one undo step (fork #1245).
     */
    readonly setVisible: (on: boolean) => void;
    /**
     * Changes the picked Facing cue's turn, as one undo step: where it turns to (`choice`) and how
     * many counts it takes (`transition`, null for instant). Fields left out are kept. With only
     * some of its performers selected, only they change (`planFacingEdit`).
     */
    readonly editTurn: (edit: {
        readonly choice?: FacingChoice;
        readonly transition?: number | null;
    }) => void;
    readonly deleteCue: () => void;
}

/** A cue's name for these performers, after its performers change: who they are. */
export const relabelIn =
    (show: EditorCues, words: LabelWords) => (ids: readonly number[]) =>
        describePerformers({ ids, marchers: show.marchers, words });

/**
 * The one write that moves cue `cueId` or changes how long it lasts (lane drags, Move cue to
 * playhead, Make cue lasting or momentary): its performers win on the count it lands on
 * (`planCueChange`). Null when nothing changes.
 */
export function cueChangeEdit(
    show: EditorCues,
    cueId: number,
    change: CueChange,
    words: LabelWords,
): CueEdit | null {
    const plan = planCueChange({
        cues: show.cues,
        cueId,
        change,
        relabelFor: relabelIn(show, words),
    });
    return equipmentSetIsEmpty(plan) ? null : plan;
}

/**
 * The Equipment cue commands (ADR 0015 D-3, D-4, D-6; fork #992), for the action handlers, the
 * field menu and the Equipment lane: set what the selection holds from the paused playhead, select
 * who holds something there, and edit the picked cue. Every write is one undo step.
 */
export function useCueCommands(): CueCommands {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const show = useShowCues();
    const selected = useSelectedMarchers()?.selectedMarchers;
    const beats = useTimingObjects()?.beats;
    // A scrub works them out once, where it ends
    const playheadBeat = useSettledPlayheadBeat();
    const pickedId = useCueSelectionStore((s) => s.cueId);
    const pickedAt = useCueSelectionStore((s) => s.createdAt);
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const lockedIds = useLockedIds();
    // A pick that names no cue here (deleted, undone, or from another file: ids are per file) is
    // dropped, so a command never acts on a cue nobody picked
    const stalePick =
        show !== null &&
        pickedId !== null &&
        pickedCueIn(show.cues, { cueId: pickedId, createdAt: pickedAt }) ===
            null;
    useEffect(() => {
        if (stalePick) useCueSelectionStore.getState().pick(null);
    }, [stalePick]);
    const marchers = useMemo(
        () => (selected ?? []).filter(isPerformer),
        [selected],
    );
    const idsKey = marchers.map((m) => m.id).join(",");
    const facingKey = (selected ?? [])
        .filter((m) => (show ? takesFacing(show, m) : isPerformer(m)))
        .map((m) => m.id)
        .join(",");

    return useMemo((): CueCommands => {
        const selectedIds = idsKey === "" ? [] : idsKey.split(",").map(Number);
        const facingIds =
            facingKey === "" ? [] : facingKey.split(",").map(Number);
        /** Who an edit to `target` reaches: Facing and Visible reach props too */
        const idsFor = (target: DatabaseCue | null) =>
            target?.type === "facing" || target?.type === "visible"
                ? facingIds
                : selectedIds;
        const beat = beats ? playheadCueBeat(beats, playheadBeat) : null;
        const count =
            beat && show && beats
                ? playheadCueCount(beat, beats.length, show)
                : null;
        const holders = (values: readonly string[]): readonly number[] =>
            show && count !== null
                ? [
                      ...new Set(
                          values.flatMap((v) =>
                              whoHasValue(show.compiled, "equipment", v, count),
                          ),
                      ),
                  ]
                : [];
        const heldBy = (id: number) =>
            show && count !== null
                ? heldValueAt(show.compiled, id, count)
                : undefined;
        const selectHolding = (values: readonly string[], add?: boolean) => {
            const editor = activeFieldEditor();
            // Never a locked performer (the pit), as Select all and Select by leave them out
            const found = holders(values).filter((id) => !lockedIds.has(id));
            editor?.select(add ? [...editor.selected(), ...found] : found);
        };
        const words: LabelWords = {
            performers: (n) => t("cues.label.performers", { count: n }),
        };
        // Everyone holding one catalog item at the playhead, by its plural name ("Rifles")
        const labelHolders = (): LabelHolders[] => [
            ...equipmentCatalog().map((item) => ({
                name: t(`cues.plural.${itemKeyOf(item.id)}`),
                ids: holders([item.id]),
            })),
            // the show's flags by their own names ("Ballad silk")
            ...(show?.flags ?? []).map((flag) => ({
                name: flag.name,
                ids: holders([flag.value]),
            })),
        ];

        const onBeat = show && beat ? equipmentCuesOn(show.cues, beat.id) : [];
        const picked = show
            ? pickedCueIn(show.cues, { cueId: pickedId, createdAt: pickedAt })
            : null;
        const cue = picked ?? (onBeat.length === 1 ? onBeat[0] : null);
        const edited = (edit: "add" | "remove") =>
            cue ? editedPerformers(cue, idsFor(cue), edit) : null;
        const endToPlayhead = () => {
            if (!cue || !show) return null;
            if (count === null) return { refused: "noCount" as const };
            // A Facing cue lasts until the next one; its turn leads into it (#993). So does a
            // Visible cue (#1245)
            if (cue.type === "facing" || cue.type === "visible")
                return { refused: "lastingOnly" as const };
            return endAtCount({
                cues: show.cues,
                cue,
                countOf: (beatId) => show.countOfBeat.get(beatId),
                count,
                showEnd: show.beatIds.length,
            });
        };
        const holdsAlready = (choice: EquipmentChoice) =>
            selectedIds.length > 0 &&
            selectedIds.every((id) => {
                const held = heldBy(id);
                return choice === "usual"
                    ? held === show?.usualValue.get(id)
                    : held === equipmentValueOfChoice(choice);
            });

        /**
         * Writes an edit to Facing cue `target` (`planFacingEdit`): only the selected performers
         * change when they're some of its performers. The lane then picks the cue they land in and
         * keeps a split's rest drawn. `popover`: the turn popover made the edit. If it's still
         * open, it moves to that cue.
         */
        const facingEdit = (
            target: DatabaseCue,
            change: CueChange,
            set:
                | { value: string; settings: Record<string, unknown> }
                | undefined,
            popover: boolean,
        ) => {
            if (!show) return;
            const part = partOf(target, facingIds);
            const plan = planFacingEdit({
                cues: show.cues,
                cueId: target.id,
                part,
                change,
                set,
                relabelFor: relabelIn(show, words),
            });
            if (!plan) return;
            useFacingSplitStore.getState().edited({
                part: part ?? target.marcherIds,
                beatId: change.beatId ?? target.beatId,
                rest: part
                    ? target.marcherIds.filter((id) => !part.includes(id))
                    : null,
                selectedIds: facingIds,
                popover: popover ? target.id : null,
            });
            edit(plan);
        };

        const moveTo = (beatId: number) => {
            if (!cue || !show) return;
            if (cue.type === "facing" && partOf(cue, facingIds)) {
                facingEdit(cue, { beatId }, undefined, false);
                return;
            }
            const plan = cueChangeEdit(show, cue.id, { beatId }, words);
            if (plan) edit(plan);
        };

        return {
            show,
            selectedIds,
            facingIds,
            canSetFacing: () =>
                beat !== null && count !== null && facingIds.length > 0,
            beatId: beat?.id ?? null,
            count,
            holdsAlready,
            canSet: () =>
                beat !== null && count !== null && selectedIds.length > 0,
            setEquipment: (choice) => {
                if (!beat || !show) return;
                // Setting replaces: the selection leaves the beat's other cues and joins the
                // cue of that value, or a new one is made, in one undo step (#992)
                const plan = planEquipmentSet({
                    cues: show.cues,
                    choice,
                    marcherIds: selectedIds,
                    beatId: beat.id,
                    labelFor: (ids) =>
                        describePerformers({
                            ids,
                            marchers: show.marchers,
                            words,
                            holders: labelHolders(),
                        }),
                    relabelFor: relabelIn(show, words),
                });
                if (equipmentSetIsEmpty(plan)) return;
                rememberChoice(choice);
                // A first Equipment cue makes its lane appear, even one hidden before (#992)
                if (!show.cues.some((c) => c.type === "equipment"))
                    revealLane("equipment");
                // Its lane shows itself once the cue is drawn, below the fold or not (#1315)
                edit(plan, {
                    onSuccess: () => requestLaneReveal("equipment"),
                });
            },
            holders,
            selectHolding,
            selectSameHolding: (add) =>
                selectHolding(sameHoldingValues(selectedIds, heldBy), add),
            cue,
            edited,
            editPerformers: (change) => {
                const next = edited(change);
                if (!cue || !next) return;
                if (change === "add" && show) {
                    const plan = planAddToCue({
                        cues: show.cues,
                        cueId: cue.id,
                        marcherIds: idsFor(cue),
                        countOf: (beatId) => show.countOfBeat.get(beatId),
                        relabelFor: relabelIn(show, words),
                    });
                    if (!equipmentSetIsEmpty(plan)) edit(plan);
                    return;
                }
                edit(
                    next.length === 0
                        ? {
                              deletedCueIds: [cue.id],
                              modifiedCues: [],
                              newCues: [],
                          }
                        : {
                              deletedCueIds: [],
                              modifiedCues: [
                                  {
                                      id: cue.id,
                                      marcherIds: next,
                                      // The old label named who was picked then
                                      label: show
                                          ? relabelIn(show, words)(next)
                                          : cue.label,
                                  },
                              ],
                              newCues: [],
                          },
                );
            },
            setLength: (length) => {
                if (!cue || !show) return;
                const plan = cueChangeEdit(show, cue.id, { length }, words);
                if (plan) edit(plan);
            },
            moveToPlayhead: () => {
                if (beat) moveTo(beat.id);
            },
            moveTo,
            moveCues: (cueIds, beatId) => {
                if (!show || cueIds.length === 0) return;
                const plan = planCuesMove({
                    cues: show.cues,
                    cueIds,
                    beatId,
                    relabelFor: relabelIn(show, words),
                });
                if (!equipmentSetIsEmpty(plan)) edit(plan);
            },
            endToPlayhead,
            endAtPlayhead: () => {
                const end = endToPlayhead();
                if (!cue || !show || !end || "refused" in end) return;
                const plan = cueChangeEdit(
                    show,
                    cue.id,
                    { length: end.length },
                    words,
                );
                if (plan) edit(plan);
            },
            facingAlready: (choice) =>
                show !== null &&
                count !== null &&
                facingAlready({
                    compiled: show.compiled,
                    choice,
                    marcherIds: facingIds,
                    count,
                }),
            setFacing: (choice) => {
                if (!beat || !show) return;
                const plan = planFacingSet({
                    cues: show.cues,
                    choice,
                    marcherIds: facingIds,
                    beatId: beat.id,
                    labelFor: (ids) =>
                        describePerformers({
                            ids,
                            marchers: show.marchers,
                            words,
                        }),
                    relabelFor: relabelIn(show, words),
                });
                if (equipmentSetIsEmpty(plan)) return;
                // A first Facing cue makes its lane appear, even one hidden before
                if (!show.cues.some((c) => c.type === "facing"))
                    revealLane("facing");
                edit(plan, { onSuccess: () => requestLaneReveal("facing") });
            },
            visibleAlready: (on) =>
                show !== null &&
                count !== null &&
                visibleAlready({
                    compiled: show.compiled,
                    on,
                    marcherIds: facingIds,
                    count,
                }),
            setVisible: (on) => {
                if (!beat || !show) return;
                const plan = planVisibleSet({
                    cues: show.cues,
                    on,
                    marcherIds: facingIds,
                    beatId: beat.id,
                    labelFor: (ids) =>
                        describePerformers({
                            ids,
                            marchers: show.marchers,
                            words,
                        }),
                    relabelFor: relabelIn(show, words),
                });
                if (equipmentSetIsEmpty(plan)) return;
                // A first Visible cue makes its lane appear, even one hidden before
                if (!show.cues.some((c) => c.type === "visible"))
                    revealLane("visible");
                edit(plan, { onSuccess: () => requestLaneReveal("visible") });
            },
            editTurn: ({ choice, transition }) => {
                if (!cue || !show || cue.type !== "facing") return;
                facingEdit(
                    cue,
                    transition !== undefined ? { transition } : {},
                    choice ? facingValueOf(choice) : undefined,
                    true,
                );
            },
            deleteCue: () => {
                if (!cue) return;
                useCueSelectionStore.getState().pick(null);
                edit({
                    deletedCueIds: [cue.id],
                    modifiedCues: [],
                    newCues: [],
                });
            },
        };
    }, [
        show,
        idsKey,
        facingKey,
        beats,
        playheadBeat,
        pickedId,
        pickedAt,
        edit,
        lockedIds,
        t,
    ]);
}

/**
 * What `ids` hold, each value once, from `heldBy` (what one performer holds at the playhead):
 * the values Select same equipment selects by (#1382)
 */
export function sameHoldingValues(
    ids: readonly number[],
    heldBy: (id: number) => string | null | undefined,
): string[] {
    return [
        ...new Set(
            ids.flatMap((id) => {
                const held = heldBy(id);
                return held == null ? [] : [held];
            }),
        ),
    ];
}
