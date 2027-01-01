import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import {
    cueLibraryValue,
    equipmentCatalog,
    whoHasValue,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    cueKeys,
    editCuesMutationOptions,
    type CueEdit,
} from "@/hooks/queries/useCues";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { isPerformer } from "@/global/classes/Marcher";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { setLaneShown, type TimelineLaneId } from "@/timeline/timelineLanes";
import { requestLaneReveal } from "@/timeline/laneReveal";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { takesFacing, useShowCues, type EditorCues } from "./useShowCues";
import {
    pickedCueIn,
    pickedCuesIn,
    useCueSelectionStore,
    type CueScope,
} from "./cueSelectionStore";
import { alikeCues, planEach } from "./cueAlike";
import { copiedCueIn, copyCovers, planCueCopy } from "./cueCopy";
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
    equipmentSetIsEmpty,
    type CueChange,
    withRecent,
    type EquipmentChoice,
} from "./equipment";
import { itemKeyOf } from "./equipmentItems";
import { visibleAlready } from "./visible";
import { endAtCount, type EndRefusal } from "./cueEdges";
import { facingAlready, facingValueOf, type FacingChoice } from "./facing";
import {
    cueLandedFor,
    partOf,
    planFacingEdit,
    useFacingSplitStore,
} from "./facingSplit";
import {
    choiceInEffect,
    choiceSetting,
    cueSpan,
    editableCue,
    isLibraryChoice,
    planCueChoice,
    type CueChoice,
    type CueKind,
    type LibraryChoice,
} from "./cueChoice";

import { playheadCueBeat, playheadCueCount } from "./cueBeat";
import { performersOnly } from "./doesNow";
import {
    fitsAt,
    isLibraryKind,
    isMomentaryValue,
    isTossValue,
    leadCounts,
    leadRoom,
    storedTransition,
    tossWrite,
    transitionForLead,
} from "./libraryCues";
import { laneOfCueType } from "@/timeline/timelineLanes";
import {
    copyWho,
    cueRepeatRoom,
    planCuesRepeat,
    repeatTail,
    type RepeatRoom,
    type RepeatTail,
} from "./cueRepeat";
import {
    markedSpot,
    planAdd,
    writtenValue,
    type AddPlan,
    type AddSpot,
    type AddWrite,
} from "./cueAdd";
import type { AddTiming } from "./cueAddStore";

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

/** Counts marked for adding a cue, before they are a spot of the show (`cueAddStore`) */
export interface AddMarked {
    /** A row's people; null for the selection */
    readonly ids: readonly number[] | null;
    /** The first count marked; null for the playhead's own */
    readonly count: number | null;
    readonly length: number;
    /** From the first count on, or for the counts: the menu's choice (`cueAddStore`) */
    readonly how?: AddTiming;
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
    /** Sets `choice` for the selection at the playhead, as one undo step, and remembers it */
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
    /**
     * Every cue a change reaches (docs/timeline/ui.md, UI-32): `cue`, then the others picked with
     * it by "Pick all like this". One cue, or none, unless several are picked.
     */
    readonly picked: readonly DatabaseCue[];
    /** Every other cue like `cue` (`alikeCues`): what "Pick all like this" would add to it */
    readonly alike: readonly DatabaseCue[];
    /** Picks `cue` with every other cue like it, so a change reaches them all */
    readonly pickAlike: () => void;
    /**
     * Picks the cues with these ids, the first leading, as a click on their block does; none
     * drops the pick
     */
    readonly pickCues: (cueIds: readonly number[]) => void;
    /**
     * Who a copy of the cue is for when that isn't everyone in it: the selected part of a cue made
     * for more, unless the cue tab's switch was set to All. Null: everyone in the cue.
     */
    readonly copyFor: readonly number[] | null;
    /** Whether the playhead is still on the cue's own counts, where a copy can't go */
    readonly copyCovered: boolean;
    /** Whether copying the cue to the playhead would write anything (`planCueCopy`) */
    readonly canCopy: () => boolean;
    /**
     * Writes the cue again on the playhead's count, as one undo step, and picks the copy: the same
     * value, settings, length and turn, for its performers or `copyFor`.
     */
    readonly copyToPlayhead: () => void;
    /**
     * Who of the selection the cue can take (Add selected): everyone, and for a Position cue only
     * those its value fits on its count, so the brass never join a rifle toss (UI-36).
     */
    readonly addable: () => readonly number[];
    /**
     * The cue's performers after adding or removing the selection; null when nothing changes.
     * Adding takes only who the cue fits (`addable`).
     */
    readonly edited: (edit: "add" | "remove") => number[] | null;
    /**
     * Adds or removes the selection, as one undo step, and names the cue for its new performers;
     * removing everyone deletes the cue. Those added leave the cue of theirs it replaces
     * (`planAddToCue`). With several cues picked, removing takes them out of every one.
     */
    readonly editPerformers: (edit: "add" | "remove") => void;
    /**
     * Makes the cue lasting (null) or momentary for `length` counts: any cue but a toss or spin,
     * which always has counts, and a Facing cue, which always lasts (UI-41). While the cue is the one
     * being changed and the change is for only the selected part of it (`part`, `scope`), only
     * they change: they split off into a cue of their own, which is then picked. With several
     * cues picked, every one changes, in one undo step.
     */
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
     * Who a Position or Posture choice made at the playhead is for (UI-36): the selected
     * performers, and of them only those a Position value fits on that count.
     */
    readonly poseReaches: (choice: LibraryChoice) => readonly number[];
    /** Whether everyone `poseReaches` names already has the choice at the playhead. */
    readonly poseAlready: (choice: LibraryChoice) => boolean;
    /**
     * Sets the choice for them from the paused playhead (one cue: a lasting one, or a toss or
     * spin with its own counts), as one undo step.
     */
    readonly setPose: (choice: LibraryChoice) => void;
    /**
     * Changes the picked Facing cue's turn, as one undo step: where it turns to (`choice`) and how
     * many counts it takes (`transition`, null for instant). Fields left out are kept. With only
     * some of its performers selected, only they change (`planFacingEdit`). With several cues
     * picked, every one changes, in one undo step.
     */
    readonly editTurn: (edit: {
        readonly choice?: FacingChoice;
        readonly transition?: number | null;
        /** From the turn popover, which reopens on the cue the change lands in */
        readonly popover?: boolean;
    }) => void;
    /** Deletes the cue, or every picked cue, as one undo step */
    readonly deleteCue: () => void;
    /**
     * The picked cue while the selection is of it and the playhead rests on it (`editableCue`):
     * its settings line then says who a change is for (`part`, `scope`). A cue tab's chips never
     * change it: they always add (docs/timeline/ui.md, UI-40).
     */
    readonly editing: DatabaseCue | null;
    /**
     * The selected performers of the cue being changed, when it was made for others too: who a
     * change is for under "Only" (docs/timeline/ui.md, UI-30). Null when the selection is all of
     * the cue, nobody, or no cue is being changed.
     */
    readonly part: readonly number[] | null;
    /**
     * Who a change to a cue wider than the selection is for: only the selected (`part`), who
     * split off into a cue of their own on its count, or everyone in the cue.
     */
    readonly scope: CueScope;
    readonly setScope: (scope: CueScope) => void;
    /** Whether a choice of `kind` can be made now: someone selected it reaches, at a count. */
    readonly canChoose: (kind: CueKind) => boolean;
    /**
     * Who `choice` would be written for now: the selected. A Position value reaches only those
     * it fits on that count (who hold the thing it names, UI-36), so this can be nobody while
     * `canChoose` holds.
     */
    readonly reaches: (choice: CueChoice) => readonly number[];
    /**
     * Changes how many counts the picked Position or Posture cue's change takes (its stored
     * transition; null the value's own), as one undo step: a lasting cue's, or one held for
     * counts (not a toss or spin, which has none). Split and several picked cues go as
     * `setLength`'s do.
     */
    readonly setTransition: (transition: number | null) => void;
    /**
     * The most counts the picked Position or Posture cue's change can take: back to its
     * performers' cue before it and no further (`leadRoom`), the limit a typed lead-in and the
     * lane's lead-in drag have. With several picked, the least of theirs. Null with no
     * Position or Posture cue picked that has a change (a toss or spin has none).
     * `setTransition` never writes more.
     */
    readonly leadRoom: () => number | null;
    /** Whether everyone the choice would reach does it already. */
    readonly chosen: (choice: CueChoice) => boolean;
    /** What the choice would write, for the field's preview; null when it changes nothing. */
    readonly planChoice: (choice: CueChoice) => CueEdit | null;
    /**
     * Makes the choice, as one undo step: sets the selection at the playhead. It always adds
     * (UI-40): the picked cue is changed from its own settings line (`revalue`). The cue it
     * makes is picked, so its settings are at hand.
     */
    readonly choose: (choice: CueChoice) => void;
    /**
     * Changes what the picked cue is, as one undo step: another value of its kind, for everyone
     * in it or, on Only, the selected part of it, who split off into a cue of their own that is
     * then picked. With several cues picked, every one changes. A Position value changes only
     * the performers it fits.
     */
    readonly revalue: (choice: CueChoice) => void;
    /**
     * Sets how many times the picked toss turns in the air, as one undo step, within what its
     * thing takes; every picked toss with several picked. They stay as set when the toss is
     * made longer or shorter: only this changes them (UI-41).
     */
    readonly setRotations: (rotations: number) => void;
    /**
     * The counts marked for adding a cue of `kind` (UI-40), as a spot of the show: who it is for
     * (the selection, where no row's people are given) and the count it starts on (the
     * playhead's, where none is given). Null without a show or a count.
     */
    readonly spotFor: (kind: CueKind, marked: AddMarked) => AddSpot | null;
    /** What adding `writes` on `spot` would do (`planAdd`); null without a show */
    readonly addPlan: (
        spot: AddSpot,
        writes: readonly AddWrite[],
        times?: number,
    ) => AddPlan | null;
    /**
     * Adds `writes` on `spot`, as one undo step, and picks the cues it makes (several for the
     * one Toss of people holding different things), so their settings and the + are at hand.
     */
    readonly add: (
        spot: AddSpot,
        writes: readonly AddWrite[],
        times?: number,
    ) => void;
    /**
     * Where the picked tosses and spins end, and which of them "Same again" writes once more
     * (`repeatTail`): the last of a run. Null when no picked cue has a length.
     */
    readonly tail: RepeatTail | null;
    /**
     * Same again (UI-40): the room after the picked toss or spin (the last of a picked run), or
     * the most any of them has, for the performers a copy is for (`copyFor`'s rule). Null when
     * no picked cue has a length.
     */
    readonly repeatRoom: () => RepeatRoom | null;
    /**
     * Writes the picked toss or spin `times` times in all, back to back, as one undo step: the
     * cue and `times - 1` copies, each as far as it has room. The run stays picked as one.
     */
    readonly repeat: (times: number) => void;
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
    const playheadBeat = useTimelineSelectionStore((s) => s.playheadBeat);
    const pickedId = useCueSelectionStore((s) => s.cueId);
    const pickedAt = useCueSelectionStore((s) => s.createdAt);
    const scope = useCueSelectionStore((s) => s.scope);
    const pickedAlike = useCueSelectionStore((s) => s.alike);
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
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
    // So is each of the others picked with it that is gone (one a change merged into another cue)
    const staleAlike =
        show !== null &&
        !stalePick &&
        pickedAlike.some(
            (ref) =>
                !show.cues.some(
                    (c) => c.id === ref.id && c.createdAt === ref.createdAt,
                ),
        );
    useEffect(() => {
        if (staleAlike && show)
            useCueSelectionStore.getState().keepAlike(show.cues);
    }, [staleAlike, show]);
    // The selection moving to people who share nobody with the picked cue lets go of it
    // (UI-43): the cue tab then shows what the new people can do, not a cue that is none of
    // theirs. Only a change of selection does it: a cue picked while others are selected stays
    // picked, so its menu can still add them to it, and so does one picked with nobody selected
    const selectionKey = (selected ?? []).map((m) => m.id).join(",");
    const lastSelection = useRef(selectionKey);
    useEffect(() => {
        if (lastSelection.current === selectionKey) return;
        lastSelection.current = selectionKey;
        if (selectionKey === "" || !show) return;
        const { cueId, createdAt, alike, pick } =
            useCueSelectionStore.getState();
        const lead = pickedCueIn(show.cues, { cueId, createdAt });
        if (!lead) return;
        const ids = new Set(selectionKey.split(",").map(Number));
        const theirs = [
            lead,
            ...show.cues.filter((c) =>
                alike.some(
                    (ref) => ref.id === c.id && ref.createdAt === c.createdAt,
                ),
            ),
        ];
        if (!theirs.some((c) => c.marcherIds.some((id) => ids.has(id))))
            pick(null);
    }, [selectionKey, show]);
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
        /** Who of `ids` a choice fits on `at`: a Position value only who holds its thing there */
        const fitting = (
            choice: CueChoice,
            ids: readonly number[],
            at: number | null | undefined,
        ): readonly number[] => {
            if (choice.kind !== "position") return ids;
            const value = cueLibraryValue(choice.value);
            if (!show || !value || at == null) return [];
            return ids.filter((id) => fitsAt(show.compiled, value, id, at));
        };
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
            editor?.select(
                add
                    ? [...editor.selected(), ...holders(values)]
                    : holders(values),
            );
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
        // Every cue a change reaches: the picked one, then the others picked with it (UI-32)
        const pickedCues = show
            ? pickedCuesIn(show.cues, {
                  cueId: pickedId,
                  createdAt: pickedAt,
                  alike: pickedAlike,
              })
            : [];
        const reached = pickedCues.length > 0 ? pickedCues : cue ? [cue] : [];
        const several = pickedCues.length > 1;
        const pickedIds = pickedCues.map((c) => c.id);
        /** Who of the selection `target` can take: a Position cue only who its value fits */
        const addableTo = (target: DatabaseCue): readonly number[] => {
            const ids = idsFor(target);
            const value = cueLibraryValue(target.value);
            const at = show?.countOfBeat.get(target.beatId);
            if (target.type !== "position" || !show || !value || at == null)
                return ids;
            return ids.filter((id) => fitsAt(show.compiled, value, id, at));
        };
        const edited = (edit: "add" | "remove") =>
            cue
                ? editedPerformers(
                      cue,
                      edit === "add" ? addableTo(cue) : idsFor(cue),
                      edit,
                  )
                : null;
        const endToPlayhead = () => {
            if (!cue || !show) return null;
            if (count === null) return { refused: "noCount" as const };
            // A Facing cue lasts until the next one; its turn leads into it (#993). So does a
            // Visible cue (#1245)
            if (cue.type === "facing" || cue.type === "visible")
                return { refused: "lastingOnly" as const };
            // So does a lasting Position or Posture cue; a toss or spin ends where it is told
            // to and never becomes lasting (UI-36)
            if (isLibraryKind(cue.type) && cue.length === null)
                return { refused: "lastingOnly" as const };
            const end = endAtCount({
                cues: show.cues,
                cue,
                countOf: (beatId) => show.countOfBeat.get(beatId),
                count,
                showEnd: show.beatIds.length,
            });
            return isLibraryKind(cue.type) &&
                "length" in end &&
                end.length === null
                ? { refused: "pastNext" as const }
                : end;
        };
        const holdsAlready = (choice: EquipmentChoice) =>
            selectedIds.length > 0 &&
            selectedIds.every((id) => {
                const held = heldBy(id);
                return choice === "usual"
                    ? held === show?.usualValue.get(id)
                    : held === equipmentValueOfChoice(choice);
            });

        const editing = show
            ? editableCue({ show, cue: picked, selectedIds: facingIds, count })
            : null;
        // Who "Only" means: the selected part of the cue being changed, when it has others too
        const part = editing ? partOf(editing, idsFor(editing)) : null;
        /**
         * Whether a change to `target` is for everyone in it, whoever is selected ("All"). With
         * several cues picked the switch is the lead's, and speaks for every one of them
         */
        const whole = (target: DatabaseCue) =>
            scope === "all" &&
            editing !== null &&
            (editing.id === target.id ||
                (several && pickedIds.includes(target.id)));
        /**
         * One write that changes every picked cue: `planOne` plans each on the show as the ones
         * before it left it (`planEach`)
         */
        const planPicked = (
            planOne: (
                now: readonly DatabaseCue[],
                one: DatabaseCue,
            ) => CueEdit | null,
        ) => (show ? planEach(show.cues, pickedIds, planOne) : null);
        /**
         * After a change split `part` off each of the cues `before`: picks the cues they landed
         * in, so the next change acts on theirs
         */
        const pickLanded = (
            before: readonly DatabaseCue[],
            part: readonly number[],
        ) => {
            const now =
                queryClient.getQueryData<DatabaseCue[]>(cueKeys.all()) ?? [];
            const landed = before.flatMap((was) => {
                const made = cueLandedFor(
                    now,
                    part,
                    was.beatId,
                    was.marcherIds.filter((id) => !part.includes(id)),
                    was.type,
                );
                return made ? [made] : [];
            });
            if (landed[0])
                useCueSelectionStore
                    .getState()
                    .pickAlike(landed[0], landed.slice(1));
        };

        /**
         * Writes an edit to Facing cue `target` (`planFacingEdit`): only the selected performers
         * change when they're some of its performers. The lane then picks the cue they land in
         * (from the turn popover, `popover`, reopening it there) and keeps a split's rest drawn.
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
            const part = whole(target) ? null : partOf(target, facingIds);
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
                popover,
            });
            edit(plan);
        };

        const reachedBy = (kind: CueKind) =>
            performersOnly(kind) ? selectedIds : facingIds;
        /**
         * Whether a change to the picked cue is for only the selected part of it: its settings
         * line shows the Only/All switch (`editing`), and it is on Only
         */
        const narrows = editing !== null && scope !== "all";
        /** Who of `target` a change is for when that isn't everyone in it (`narrows`) */
        const splitOf = (target: DatabaseCue): readonly number[] | null =>
            narrows ? partOf(target, idsFor(target)) : null;
        /**
         * Who `choice` is written for: the selected at the playhead, or with `target` those of
         * its performers a change is for (the selected part, or all of them). A Position value
         * only those it fits there
         */
        const reaches = (
            choice: CueChoice,
            target: DatabaseCue | null,
        ): readonly number[] => {
            if (!target) return fitting(choice, reachedBy(choice.kind), count);
            return fitting(
                choice,
                splitOf(target) ?? target.marcherIds,
                show?.countOfBeat.get(target.beatId),
            );
        };
        /** The ids a plan takes for `choice`: with `target`, none for the whole cue (`partOf`) */
        const plannedFor = (
            choice: CueChoice,
            target: DatabaseCue | null,
        ): readonly number[] | null => {
            if (choice.kind !== "position")
                return target && !narrows ? [] : reachedBy(choice.kind);
            const fit = reaches(choice, target);
            if (fit.length === 0) return null;
            return target && fit.length === target.marcherIds.length ? [] : fit;
        };
        /** A new cue's name for these performers; Equipment names who by what they hold */
        const labelFor = (kind: CueKind) => (ids: readonly number[]) =>
            show
                ? describePerformers({
                      ids,
                      marchers: show.marchers,
                      words,
                      ...(kind === "equipment" && { holders: labelHolders() }),
                  })
                : null;
        const planOf = (choice: CueChoice, target: DatabaseCue | null) => {
            if (!show) return null;
            const ids = plannedFor(choice, target);
            if (ids === null) return null;
            const args = {
                choice,
                // Nobody selected changes the whole cue (`partOf`)
                ids,
                beatId: beat?.id ?? null,
                labelFor: labelFor(choice.kind),
                relabelFor: relabelIn(show, words),
            };
            // Several picked: the same choice for each, in one write. A Position value changes
            // only the cues it fits: a mixed toss's cues are picked together (UI-38), and the
            // rifles' never takes the flags' value
            if (target && several)
                return planPicked((now, one) =>
                    fitting(
                        choice,
                        one.marcherIds,
                        show.countOfBeat.get(one.beatId),
                    ).length === 0
                        ? null
                        : planCueChoice({ ...args, cues: now, editing: one }),
                );
            return planCueChoice({ ...args, cues: show.cues, editing: target });
        };
        /**
         * The one write behind every choice: setting the selection at the playhead (`target` null),
         * or changing `target`. `then` runs once it's saved.
         */
        const write = (
            choice: CueChoice,
            target: DatabaseCue | null,
            then?: () => void,
        ) => {
            // Setting replaces: the selection leaves the beat's other cues and joins the cue of
            // that value, or a new one is made, in one undo step (#992)
            const plan = planOf(choice, target);
            if (!plan || !show) return;
            const { kind } = choice;
            if (kind === "equipment") rememberChoice(choice.choice);
            // A kind's first cue makes its lane appear, even one hidden before (#992)
            if (!show.cues.some((c) => c.type === kind)) revealLane(kind);
            // Its lane shows itself once the cue is drawn, below the fold or not (#1315)
            edit(plan, {
                onSuccess: () => {
                    requestLaneReveal(kind);
                    then?.();
                },
            });
        };
        /** The cue `choice` just made or joined on beat `beatId`, for everyone in `ids` */
        const madeBy = (
            choice: CueChoice,
            ids: readonly number[],
            beatId: number | undefined,
        ): DatabaseCue | null => {
            // As it is stored: a toss as the one toss, with the rotations its counts gave it
            const value = writtenValue(choice) ?? choiceSetting(choice).value;
            // A lasting cue and one with counts (a toss, a spin, a value held for counts) can
            // share a count
            const momentary = isLibraryChoice(choice)
                ? isMomentaryValue(cueLibraryValue(choice.value)) ||
                  choice.length !== undefined
                : null;
            return (
                queryClient
                    .getQueryData<DatabaseCue[]>(cueKeys.all())
                    ?.filter(
                        (c) =>
                            c.type === choice.kind &&
                            c.value === value &&
                            (momentary === null ||
                                (c.length !== null) === momentary) &&
                            ids.every((id) => c.marcherIds.includes(id)) &&
                            // Past the stored counts the beat is stored under a new id
                            (c.beatId === beatId ||
                                !show?.countOfBeat.has(beatId ?? -1)),
                    )
                    .reduce<DatabaseCue | null>(
                        (newest, c) =>
                            newest && newest.id > c.id ? newest : c,
                        null,
                    ) ?? null
            );
        };
        /** Picks the cue `choice` just made or joined on beat `beatId`, for everyone in `ids` */
        const pickMade = (
            choice: CueChoice,
            ids: readonly number[],
            beatId: number | undefined,
        ) => {
            const made = madeBy(choice, ids, beatId);
            if (made) useCueSelectionStore.getState().pick(made);
        };
        /**
         * Picks the cues several choices just made, as one pick: the first leads and the rest
         * are picked with it, so a change reaches them all (the one Toss of a mixed row, UI-40)
         */
        const pickAllMade = (
            made: readonly {
                choice: CueChoice;
                ids: readonly number[];
                beatId: number | undefined;
            }[],
        ) => {
            const cues = made.flatMap(({ choice, ids, beatId }) => {
                const one = madeBy(choice, ids, beatId);
                return one ? [one] : [];
            });
            if (cues[0])
                useCueSelectionStore
                    .getState()
                    .pickAlike(cues[0], cues.slice(1));
        };

        /**
         * An entry at the playhead: sets the selection there, with no cue to change. `pick`
         * picks the cue it makes
         */
        const enter = (choice: CueChoice, pick: boolean) => {
            const ids = reaches(choice, null);
            write(
                choice,
                null,
                pick ? () => pickMade(choice, ids, beat?.id) : undefined,
            );
        };

        const countOf = (beatId: number) => show?.countOfBeat.get(beatId);
        /**
         * A change as it can be written (UI-36): one over more counts than there are back to
         * its performers' cue before it is shortened to that room, as the lane's lead-in drag
         * stops there (`leadRoom`). So is a change with no counts asked for, whose own would
         * not fit: a chip's, or a word typed alone. `cut` is the counts it is shortened to and
         * `from` the counts it would have taken, or null. With several cues picked only counts
         * asked for are shortened: each cue keeps its own change, which this would overwrite.
         */
        const fitLead = (
            choice: CueChoice,
            /** The cue it changes; null sets the selection at the playhead */
            target: DatabaseCue | null,
        ): { choice: CueChoice; cut: number | null; from: number | null } => {
            const asIs = { choice, cut: null, from: null };
            if (!show || !isLibraryChoice(choice)) return asIs;
            const value = cueLibraryValue(choice.value);
            if (!value || isMomentaryValue(value)) return asIs;
            // Held for counts, it has no change leading into it unless one is asked for
            if (
                choice.transition === undefined &&
                (choice.length !== undefined ||
                    (target !== null && target.length !== null))
            )
                return asIs;
            if (choice.transition === undefined && target && several)
                return asIs;
            const at = target ? countOf(target.beatId) : count;
            const ids = reaches(choice, target);
            if (at == null || ids.length === 0) return asIs;
            // The change as it would be written: the counts asked for; else those of the cue
            // being changed, which it keeps; else the value's own
            const asked =
                choice.transition !== undefined
                    ? choice.transition
                    : target && target.length === null
                      ? target.transition
                      : null;
            const lead = leadCounts(value, asked);
            const room = leadRoom({
                cues: show.cues,
                type: choice.kind,
                marcherIds: ids,
                count: at,
                countOf,
                except: target?.id,
            });
            return lead > room
                ? {
                      choice: {
                          ...choice,
                          transition: transitionForLead(room),
                      },
                      cut: room,
                      from: lead,
                  }
                : asIs;
        };
        /**
         * The most counts the picked lasting Position or Posture cues' change can take
         * (`CueCommands.leadRoom`): for each, back to the cue before it of whoever the change
         * is for (the selected part of it on Only), and the least of them
         */
        const pickedLeadRoom = (): number | null => {
            if (!show) return null;
            const split =
                cue && editing?.id === cue.id && !whole(cue) ? part : null;
            let least: number | null = null;
            for (const one of reached) {
                // A toss or spin has no lead-in; anything else has, lasting or held for counts
                if (
                    !isLibraryKind(one.type) ||
                    isMomentaryValue(cueLibraryValue(one.value))
                )
                    continue;
                const at = countOf(one.beatId);
                if (at === undefined) continue;
                const room = leadRoom({
                    cues: show.cues,
                    type: one.type,
                    marcherIds: split ?? one.marcherIds,
                    count: at,
                    countOf,
                    except: one.id,
                });
                if (least === null || room < least) least = room;
            }
            return least;
        };
        /** Who a repeat of `one` is for: the selected part of it on Only, else all */
        const repeatWho = (one: DatabaseCue) =>
            copyWho(one, idsFor(one), scope);
        // Same again (UI-40) writes the picked toss or spin once more: a cue of the library's
        // kinds with a length (Equipment for some counts is not one). Of a picked run, the last
        const tail = repeatTail(
            reached.filter(
                (one) => isLibraryKind(one.type) && one.length !== null,
            ),
            countOf,
        );
        const repeated = tail?.cues ?? [];
        const roomOf = (
            now: readonly DatabaseCue[],
            one: DatabaseCue,
        ): RepeatRoom | null =>
            show
                ? cueRepeatRoom({
                      cues: now,
                      cue: one,
                      marcherIds: repeatWho(one),
                      countOf,
                      showEnd: show.beatIds.length,
                  })
                : null;

        // Who a copy is for: the selected part of a cue made for more, as every change to such a
        // cue is, unless its switch was set to All. The playhead has left the cue by the time it
        // is copied, so the switch isn't showing: the command's name says who
        const copyFor =
            cue && scope === "only" ? partOf(cue, idsFor(cue)) : null;
        // The playhead is still on the cue's own counts, where a copy can't go (`copyCovers`)
        const copyCovered =
            !!cue && !!show && copyCovers(cue, cueSpan(show, cue), count);
        const copyPlan = () => {
            if (!cue || !show || !beat || several || copyCovered) return null;
            const plan = planCueCopy({
                cues: show.cues,
                cue,
                marcherIds: copyFor ?? cue.marcherIds,
                beatId: beat.id,
                relabelFor: relabelIn(show, words),
            });
            return equipmentSetIsEmpty(plan) ? null : plan;
        };
        const alike = cue && show ? alikeCues(show.cues, cue) : [];

        const moveTo = (beatId: number) => {
            if (!cue || !show) return;
            if (cue.type === "facing" && partOf(cue, facingIds)) {
                facingEdit(cue, { beatId }, undefined, false);
                return;
            }
            const plan = cueChangeEdit(show, cue.id, { beatId }, words);
            if (plan) edit(plan);
        };

        /**
         * One change to the picked cue, or to every picked cue (how long it lasts, how many
         * counts its change takes). While the cue is the one being changed and the change is for
         * only the selected part of it, they split off into a cue of their own, which is then
         * picked
         */
        const changeCue = (change: CueChange) => {
            if (!cue || !show) return;
            const split = editing?.id === cue.id && !whole(cue) ? part : null;
            if (several) {
                // Every picked cue, in one write: each as it would change alone
                const relabelFor = relabelIn(show, words);
                const plan = planPicked((now, one) => {
                    if (split)
                        return planFacingEdit({
                            cues: now,
                            cueId: one.id,
                            part: split,
                            change,
                            relabelFor,
                        });
                    const changed = planCueChange({
                        cues: now,
                        cueId: one.id,
                        change,
                        relabelFor,
                    });
                    return equipmentSetIsEmpty(changed) ? null : changed;
                });
                if (plan)
                    edit(
                        plan,
                        split
                            ? {
                                  onSuccess: () =>
                                      pickLanded(pickedCues, split),
                              }
                            : undefined,
                    );
                return;
            }
            if (split) {
                // Only the selected: they split off, as a Facing edit's do
                const plan = planFacingEdit({
                    cues: show.cues,
                    cueId: cue.id,
                    part: split,
                    change,
                    relabelFor: relabelIn(show, words),
                });
                if (!plan) return;
                const rest = cue.marcherIds.filter((id) => !split.includes(id));
                edit(plan, {
                    onSuccess: () => {
                        const made = cueLandedFor(
                            queryClient.getQueryData<DatabaseCue[]>(
                                cueKeys.all(),
                            ) ?? [],
                            split,
                            cue.beatId,
                            rest,
                            cue.type,
                        );
                        if (made) useCueSelectionStore.getState().pick(made);
                    },
                });
                return;
            }
            const plan = cueChangeEdit(show, cue.id, change, words);
            if (plan) edit(plan);
        };

        const choose = (asked: CueChoice) => {
            // A change that would start before the cue before it ends is shortened to the
            // room it has, a chip's own counts as typed ones are (UI-36)
            enter(fitLead(asked, null).choice, true);
        };
        const revalue = (asked: CueChoice) => {
            const target = picked?.type === asked.kind ? picked : null;
            if (!target) return;
            const { choice } = fitLead(asked, target);
            if (several) {
                // Every picked cue changes; on Only, the selected split off each of them
                // and theirs are the picked cues then
                const split = splitOf(target);
                write(
                    choice,
                    target,
                    split ? () => pickLanded(pickedCues, split) : undefined,
                );
                return;
            }
            if (choice.kind === "facing") {
                facingEdit(
                    target,
                    choice.transition !== undefined
                        ? { transition: choice.transition }
                        : {},
                    choiceSetting(choice),
                    false,
                );
                return;
            }
            // Only the selected part of a wider cue: they split off into a cue of their own
            // on its count, which is then the picked one. So do those of a Position cue's
            // performers the new value fits, when it doesn't fit them all
            const split = partOf(target, reaches(choice, target));
            // The cue they land in keeps the picked cue's counts (`planCueRevalue`)
            const landed: CueChoice =
                isLibraryChoice(choice) &&
                choice.length === undefined &&
                target.length !== null
                    ? { ...choice, length: target.length }
                    : choice;
            write(
                choice,
                target,
                split
                    ? () => pickMade(landed, split, target.beatId)
                    : undefined,
            );
        };

        const spotFor = (kind: CueKind, marked: AddMarked): AddSpot | null => {
            const at = marked.count ?? count;
            if (!show || at === null) return null;
            return markedSpot(kind, marked, {
                ids: marked.ids ?? reachedBy(kind),
                count: at,
                // The playhead's own beat, which may be past the stored counts
                ...(marked.count === null && beat && { beatId: beat.id }),
            });
        };
        const addPlan = (
            spot: AddSpot,
            writes: readonly AddWrite[],
            times = 1,
        ): AddPlan | null =>
            show
                ? planAdd({
                      show,
                      spot,
                      writes,
                      times,
                      labelFor,
                      relabelFor: relabelIn(show, words),
                  })
                : null;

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
            setEquipment: (choice) =>
                enter({ kind: "equipment", choice }, false),
            holders,
            selectHolding,
            selectSameHolding: (add) =>
                selectHolding(sameHoldingValues(selectedIds, heldBy), add),
            cue,
            picked: reached,
            alike,
            pickAlike: () => {
                if (cue && alike.length > 0)
                    useCueSelectionStore.getState().pickAlike(cue, alike);
            },
            pickCues: (cueIds) => {
                const found = cueIds.flatMap(
                    (id) => show?.cues.find((c) => c.id === id) ?? [],
                );
                const store = useCueSelectionStore.getState();
                if (!found[0]) store.pick(null);
                else if (found.length === 1) store.pick(found[0]);
                else store.pickAlike(found[0], found.slice(1));
            },
            copyFor,
            copyCovered,
            canCopy: () => copyPlan() !== null,
            copyToPlayhead: () => {
                const plan = copyPlan();
                if (!plan || !cue || !show || !beat) return;
                const who = copyFor ?? cue.marcherIds;
                const kind = cue.type;
                edit(plan, {
                    onSuccess: () => {
                        // Its lane shows itself, below the fold or not (#1315)
                        const lane = laneOfCueType(kind);
                        if (lane) requestLaneReveal(lane.id);
                        const made = copiedCueIn(
                            queryClient.getQueryData<DatabaseCue[]>(
                                cueKeys.all(),
                            ) ?? [],
                            cue,
                            who,
                            // Past the stored counts the beat is stored under a new id
                            (other) =>
                                other.beatId === beat.id ||
                                !show.countOfBeat.has(beat.id),
                        );
                        if (made) useCueSelectionStore.getState().pick(made);
                    },
                });
            },
            addable: () => (cue ? addableTo(cue) : []),
            edited,
            editPerformers: (change) => {
                if (several && change === "remove") {
                    // Out of every picked cue, in one write; a cue left with nobody is deleted
                    const relabel = show ? relabelIn(show, words) : null;
                    const plan = planPicked((_now, one) => {
                        const rest = editedPerformers(
                            one,
                            idsFor(one),
                            "remove",
                        );
                        if (rest === null) return null;
                        return rest.length === 0
                            ? {
                                  deletedCueIds: [one.id],
                                  modifiedCues: [],
                                  newCues: [],
                              }
                            : {
                                  deletedCueIds: [],
                                  modifiedCues: [
                                      {
                                          id: one.id,
                                          marcherIds: rest,
                                          label: relabel
                                              ? relabel(rest)
                                              : one.label,
                                      },
                                  ],
                                  newCues: [],
                              };
                    });
                    if (plan) edit(plan);
                    return;
                }
                const next = edited(change);
                if (!cue || !next) return;
                if (change === "add" && show) {
                    const plan = planAddToCue({
                        cues: show.cues,
                        cueId: cue.id,
                        marcherIds: addableTo(cue),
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
                // A toss or spin always has counts. Anything else can last, or be held for
                // counts and then give way to what was there (UI-41): its lead-in stays as set
                if (
                    cue &&
                    length === null &&
                    isMomentaryValue(cueLibraryValue(cue.value))
                )
                    return;
                // A Facing cue lasts until the next one
                if (cue?.type === "facing") return;
                changeCue({ length });
            },
            setTransition: (transition) => {
                if (
                    !cue ||
                    !isLibraryKind(cue.type) ||
                    isMomentaryValue(cueLibraryValue(cue.value))
                )
                    return;
                // Never over more counts than there are back to the cue before it (UI-36):
                // the settings line's stepper stops there, as a typed lead-in is shortened
                const value = cueLibraryValue(cue.value);
                const room = pickedLeadRoom();
                const fits =
                    room !== null && leadCounts(value, transition) > room
                        ? transitionForLead(room)
                        : transition;
                // Stored as none where it is the value's own, as a new cue's is
                changeCue({ transition: storedTransition(value, fits) });
            },
            leadRoom: pickedLeadRoom,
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
            setFacing: (choice) => enter({ kind: "facing", choice }, false),
            visibleAlready: (on) =>
                show !== null &&
                count !== null &&
                visibleAlready({
                    compiled: show.compiled,
                    on,
                    marcherIds: facingIds,
                    count,
                }),
            setVisible: (on) => enter({ kind: "visible", on }, false),
            poseReaches: (choice) => reaches(choice, null),
            poseAlready: (choice) => {
                const ids = reaches(choice, null);
                return (
                    show !== null &&
                    count !== null &&
                    ids.length > 0 &&
                    choiceInEffect({
                        show,
                        choice,
                        usualValue: show.usualValue,
                        count,
                        ids,
                    })
                );
            },
            setPose: (asked) => {
                // Shortened to the room it has, as the chip's choice is (UI-36)
                enter(fitLead(asked, null).choice, false);
            },
            editTurn: ({ choice, transition, popover = false }) => {
                if (!cue || !show || cue.type !== "facing") return;
                if (several) {
                    // Every picked turn, in one write; only the selected of each when they are
                    // some of its performers, as one turn's edit is
                    const split = whole(cue) ? null : partOf(cue, facingIds);
                    const plan = planPicked((now, one) =>
                        planFacingEdit({
                            cues: now,
                            cueId: one.id,
                            part: split,
                            change:
                                transition !== undefined ? { transition } : {},
                            set: choice ? facingValueOf(choice) : undefined,
                            relabelFor: relabelIn(show, words),
                        }),
                    );
                    if (plan)
                        edit(
                            plan,
                            split
                                ? {
                                      onSuccess: () =>
                                          pickLanded(pickedCues, split),
                                  }
                                : undefined,
                        );
                    return;
                }
                facingEdit(
                    cue,
                    transition !== undefined ? { transition } : {},
                    choice ? facingValueOf(choice) : undefined,
                    popover,
                );
            },
            editing,
            part,
            scope,
            setScope: (next) => useCueSelectionStore.getState().setScope(next),
            canChoose: (kind) =>
                beat !== null && count !== null && reachedBy(kind).length > 0,
            reaches: (choice) => reaches(choice, null),
            chosen: (choice) =>
                show !== null &&
                choiceInEffect({
                    show,
                    choice,
                    usualValue: show.usualValue,
                    count,
                    // A Position value is in effect when everyone it fits has it
                    ids: fitting(choice, reachedBy(choice.kind), count),
                }),
            planChoice: (choice) => planOf(choice, null),
            choose,
            revalue,
            setRotations: (rotations) => {
                if (!show || !cue) return;
                const tosses = reached.filter((one) =>
                    isTossValue(cueLibraryValue(one.value)),
                );
                if (tosses.length === 0) return;
                const relabelFor = relabelIn(show, words);
                const split = splitOf(cue);
                const plan = planEach(
                    show.cues,
                    tosses.map((one) => one.id),
                    (now, one) => {
                        const value = cueLibraryValue(one.value);
                        return value
                            ? planFacingEdit({
                                  cues: now,
                                  cueId: one.id,
                                  part: split,
                                  set: tossWrite(
                                      value,
                                      rotations,
                                      one.settings,
                                  ),
                                  relabelFor,
                              })
                            : null;
                    },
                );
                if (plan)
                    edit(
                        plan,
                        split
                            ? { onSuccess: () => pickLanded(tosses, split) }
                            : undefined,
                    );
            },
            spotFor,
            addPlan,
            add: (spot, writes, times = 1) => {
                const plan = addPlan(spot, writes, times);
                const first = plan?.made[0];
                if (!plan || !show || !first) return;
                const { kind } = first.choice;
                for (const { choice } of plan.made)
                    if (choice.kind === "equipment")
                        rememberChoice(choice.choice);
                // A kind's first cue makes its lane appear, even one hidden before (#992)
                if (!show.cues.some((c) => c.type === kind)) revealLane(kind);
                const pickThem = () =>
                    pickAllMade(
                        plan.made.map((landing) => ({
                            choice: landing.choice,
                            ids: landing.ids,
                            beatId:
                                landing.count === spot.count &&
                                spot.beatId !== undefined
                                    ? spot.beatId
                                    : show.beatIds[landing.count],
                        })),
                    );
                if (plan.edit)
                    edit(plan.edit, {
                        onSuccess: () => {
                            requestLaneReveal(kind);
                            pickThem();
                        },
                    });
                else pickThem();
            },
            tail,
            repeatRoom: () =>
                show
                    ? repeated.reduce<RepeatRoom | null>((most, one) => {
                          const room = roomOf(show.cues, one);
                          return room && (!most || room.copies > most.copies)
                              ? room
                              : most;
                      }, null)
                    : null,
            repeat: (times) => {
                const copies = Math.floor(times) - 1;
                if (!show || !(copies >= 1) || repeated.length === 0) return;
                const plan = planCuesRepeat({
                    cues: show.cues,
                    repeats: repeated.map((one) => ({
                        cue: one,
                        marcherIds: repeatWho(one),
                    })),
                    copies,
                    countOf,
                    beatIdAt: (at) => show.beatIds[at],
                    showEnd: show.beatIds.length,
                    relabelFor: relabelIn(show, words),
                });
                if (!plan) return;
                const lane = laneOfCueType(repeated[0]!.type);
                const wrote = repeated.map((one) => ({
                    one,
                    who: repeatWho(one),
                    start: countOf(one.beatId) ?? 0,
                }));
                edit(plan, {
                    onSuccess: () => {
                        if (lane) requestLaneReveal(lane.id);
                        // The run stays picked as one: what was picked, and its copies, so the
                        // next "Same again" goes on from the last of them
                        const now =
                            queryClient.getQueryData<DatabaseCue[]>(
                                cueKeys.all(),
                            ) ?? [];
                        const made = wrote.flatMap(({ one, who, start }) =>
                            Array.from({ length: copies }, (_, k) =>
                                copiedCueIn(
                                    now,
                                    one,
                                    who,
                                    (other) =>
                                        other.beatId ===
                                        show.beatIds[
                                            start + (k + 1) * (one.length ?? 0)
                                        ],
                                ),
                            ).flatMap((copy) => (copy ? [copy] : [])),
                        );
                        const lead = reached[0];
                        if (lead && made.length > 0)
                            useCueSelectionStore
                                .getState()
                                .pickAlike(lead, [
                                    ...reached.slice(1),
                                    ...made,
                                ]);
                    },
                });
            },
            deleteCue: () => {
                if (!cue) return;
                useCueSelectionStore.getState().pick(null);
                edit({
                    deletedCueIds: several ? pickedIds : [cue.id],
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
        pickedAlike,
        scope,
        edit,
        t,
        queryClient,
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
