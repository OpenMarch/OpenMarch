import { useEffect, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { equipmentCatalog, whoHasValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { editCuesMutationOptions, type CueEdit } from "@/hooks/queries/useCues";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useLockedIds } from "@/items/lockedItems";
import { isPerformer } from "@/global/classes/Marcher";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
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
import { noteEditAhead, withEditsAhead } from "./cuesAhead";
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
import {
    cueNaturalLength,
    fitLength,
    followNaturalLength,
    isMomentaryOnly,
    isMove,
    cueLeastLength,
    leastLengthFor,
    naturalLengthAt,
    newPositionLength,
    planPositionSets,
    planPositionValue,
    planTossNumber,
    positionAlready,
    positionCaught,
    positionRoom,
    splitByFit,
    tossTurnsField,
    whoFits,
    type NaturalLength,
    type TossPlace,
} from "./position";
import {
    lowerBodyAlready,
    lowerBodyAt,
    lowerBodyLength,
    planLowerBodyChange,
    planLowerBodySet,
    shapeFrom,
    type LowerBodyShape,
} from "./lowerBody";
import type { LowerBodyKey } from "@/shortcuts/definitions";
import { toast } from "sonner";
import { transitionForTurn } from "./cueEdges";
import { cueSettingNumber, currentCueValueId } from "@openmarch/core";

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

/** `make`, called once, when first asked: a render asks the same several times */
function once<T extends object | null>(make: () => T): () => T {
    let made: { value: T } | null = null;
    return () => (made ??= { value: make() }).value;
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
    /**
     * Which selected performers the Position value fits at the playhead: those holding the
     * equipment it names there (fork #1297). Empty without a count.
     */
    readonly positionFits: (valueId: string) => readonly number[];
    /** Whether everyone it fits is in that lasting position at the playhead already. */
    readonly positionAlready: (valueId: string) => boolean;
    /** Whether they are in it already because a toss was caught there, not by a cue. */
    readonly positionCaught: (valueId: string) => boolean;
    /**
     * Sets the Position value for the selected performers it fits, from the paused playhead, as
     * one undo step: a lasting cue for a position, a momentary one for a spin or a toss. `turns`
     * is a toss's number; a toss starts at its natural length at the tempo there
     * (`naturalTossLength`). The lane then picks the new cue.
     */
    readonly setPosition: (valueId: string, turns?: number) => void;
    /** Whether every selected performer is in the Lower body shape `key` at the playhead already. */
    readonly lowerBodyAlready: (key: LowerBodyKey) => boolean;
    /**
     * Sets the Lower body shape `key` for the selected performers from the paused playhead, as
     * one undo step: a lasting cue, or a rond de jambe for its counts. A plié keeps the dance
     * position each stands in. The lane then picks the new cue.
     */
    readonly setLowerBody: (key: LowerBodyKey) => void;
    /** Changes the picked Lower body cue's shape or its settings, as one undo step (`planLowerBodyChange`). */
    readonly changeLowerBody: (change: {
        readonly value?: string;
        readonly settings?: LowerBodyShape["settings"];
    }) => void;
    /**
     * The picked cue's toss's natural length at the tempo on its count, or null when it isn't a
     * toss with one.
     */
    readonly naturalLength: () => {
        /** The length it gets: the natural one, or as much of it as there is room for */
        readonly length: number;
        /** The natural length itself */
        readonly full: number;
    } | null;
    /**
     * Gives the picked cue's toss its natural length, as one undo step, and says so when there
     * was only room for less.
     */
    readonly setNaturalLength: () => void;
    /**
     * The selected performers the picked cue can't take with Add selected: a Position cue's value
     * doesn't fit what they hold on its count.
     */
    readonly addSkipped: () => readonly number[];
    /**
     * The fewest counts the picked cue is kept at where it is: its value's least length, and for
     * a figure (a cone, a carve, a flourish) one whole figure from the position underneath. 1 for
     * any other cue.
     */
    readonly leastLength: () => number;
    /** Changes what the picked Position cue sets, as one undo step (`planPositionValue`). */
    readonly setCueValue: (valueId: string) => void;
    /** Throws the picked cue's toss by another number, as one undo step (`planTossNumber`). */
    readonly setTossNumber: (turns: number) => void;
    /**
     * How many counts the picked cue's change takes, leading into its count (0 is at once), as
     * one undo step.
     */
    readonly setChangeCounts: (counts: number) => void;
    readonly deleteCue: () => void;
}

/**
 * A Position or Lower body cue just made, for the lane to pick once the cues reload (the write gives no id
 * back): where it is, what it does, and the newest cue id before it, so only a cue made since is
 * picked. It lapses after `PICK_MADE_MS`, so a cue that comes back later (an undo, then a redo
 * or another cue like it) is not picked in its name.
 */
let setJustNow: {
    type: "position" | "posture";
    beatId: number;
    valueId: string;
    length: number | null;
    marcherId: number;
    afterId: number;
    at: number;
} | null = null;
const PICK_MADE_MS = 3000;

/** The cue `made` names among `cues`, if it's there and `made` hasn't lapsed (`now` in ms). */
export function cueJustMade(
    cues: readonly DatabaseCue[],
    made: NonNullable<typeof setJustNow>,
    now: number,
): DatabaseCue | null {
    if (now - made.at > PICK_MADE_MS) return null;
    return (
        cues.find(
            (c) =>
                c.id > made.afterId &&
                c.type === made.type &&
                c.beatId === made.beatId &&
                currentCueValueId(c.value) === made.valueId &&
                c.length === made.length &&
                c.marcherIds.includes(made.marcherId),
        ) ?? null
    );
}

/** How many counts `marcherIds` have from `beatId` before their next Lower body cue or the show's end. */
const lowerBodyRoom = (
    on: EditorCues,
    marcherIds: readonly number[],
    beatId: number,
    exceptId?: number,
): number =>
    positionRoom({
        cues: on.cues,
        marcherIds,
        beatId,
        exceptId,
        countOf: (id) => on.countOfBeat.get(id),
        showEnd: on.beatIds.length,
        types: ["posture"],
    });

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
    /**
     * The show's beats, for a moved toss: one at its natural length gets its natural length where
     * it lands (`followNaturalLength`)
     */
    beats?: TossPlace["beats"],
): CueEdit | null {
    const cue = show.cues.find((c) => c.id === cueId);
    const plan = planCueChange({
        cues: show.cues,
        cueId,
        change:
            cue && beats
                ? followNaturalLength({ ...show, beats }, cue, change)
                : change,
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
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const lockedIds = useLockedIds();
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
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
    // A Position cue just set is picked once it's in the show, so its commands act on it
    useEffect(() => {
        const made = setJustNow;
        if (!made || !show) return;
        const now = performance.now();
        const cue = cueJustMade(show.cues, made, now);
        if (cue || now - made.at > PICK_MADE_MS) setJustNow = null;
        if (cue) useCueSelectionStore.getState().pick(cue);
    }, [show]);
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
        /** Who Add selected would add: for a Position cue, only those its value fits there */
        const addableTo = (on: EditorCues, target: DatabaseCue) =>
            splitByFit({
                compiled: on.compiled,
                cue: target,
                marcherIds: idsFor(target),
                countOf: (beatId) => on.countOfBeat.get(beatId),
                // and with room for what its value needs to play whole
                cues: on.cues,
                showEnd: on.beatIds.length,
                leastFor: (marcherId) =>
                    leastLengthFor(on.compiled, {
                        valueId: target.value,
                        marcherId,
                        count: on.countOfBeat.get(target.beatId),
                        withoutCueId: target.id,
                        under: on,
                    }),
            });
        const addable = once(() =>
            cue && show
                ? addableTo(show, cue)
                : { fits: cue ? [...idsFor(cue)] : [], skipped: [] },
        );
        const edited = (edit: "add" | "remove") =>
            cue
                ? editedPerformers(
                      cue,
                      edit === "add" ? addable().fits : idsFor(cue),
                      edit,
                  )
                : null;
        /** The fewest counts a cue is kept at where it is: a figure's one whole figure there */
        const leastOf = (on: EditorCues, target: DatabaseCue) =>
            target.type === "position"
                ? cueLeastLength(on, target, target.beatId)
                : 1;
        const endOf = (on: EditorCues, target: DatabaseCue) => {
            if (count === null) return { refused: "noCount" as const };
            // A Facing cue lasts until the next one; its turn leads into it (#993). So does a
            // Visible cue (#1245)
            if (target.type === "facing" || target.type === "visible")
                return { refused: "lastingOnly" as const };
            return endAtCount({
                cues: on.cues,
                cue: target,
                countOf: (beatId) => on.countOfBeat.get(beatId),
                count,
                showEnd: on.beatIds.length,
                // A toss, a flourish and a rond de jambe keep a length (#1297)
                momentaryOnly: isMomentaryOnly(target.value),
                minLength: leastOf(on, target),
            });
        };
        const endToPlayhead = once(() =>
            cue && show ? endOf(show, cue) : null,
        );
        /** Where a toss's natural length is read from: the compiled show and its beats */
        const place: TossPlace | null =
            show && beats ? { ...show, beats } : null;
        /** The picked cue, when it's a Position cue, and its toss's natural length there */
        const positionCue = cue?.type === "position" ? cue : null;
        const naturalLength = once(() =>
            positionCue && place
                ? cueNaturalLength(place, positionCue, {
                      beatId: positionCue.beatId,
                  })
                : null,
        );
        /** The show an edit plans from: as read, with the edits written since (`cuesAhead`) */
        const showNow = () =>
            show && beats ? withEditsAhead(show, beats) : show;
        /**
         * What a change to the picked cue plans from: the show and the cue as the last edit left
         * them. Null without one, and while the show plays: a menu open since before it did can
         * still ask.
         */
        const changing = () => {
            const now = isPlaying || !cue ? null : showNow();
            const target = now?.cues.find((c) => c.id === cue?.id);
            return now && target ? { show: now, cue: target } : null;
        };
        /** `changing` for a Position cue, with its natural length as another value or number */
        const changingPosition = () => {
            const at = changing();
            if (!at || !beats || at.cue.type !== "position") return null;
            const place: TossPlace = { ...at.show, beats };
            const natural: NaturalLength = (valueId, turns) =>
                cueNaturalLength(place, at.cue, {
                    beatId: at.cue.beatId,
                    valueId,
                    turns,
                })?.length ?? null;
            return { ...at, place, natural };
        };
        /** Writes an edit, which the next one plans from */
        const write = (
            plan: CueEdit,
            then: { onSuccess?: () => void; onError?: () => void } = {},
        ) => {
            const readBack = show ? noteEditAhead(show, plan) : undefined;
            edit(plan, { ...then, onSettled: readBack });
        };
        const positionFits = (valueId: string, on = show): readonly number[] =>
            on && count !== null
                ? whoFits({
                      compiled: on.compiled,
                      valueId,
                      marcherIds: selectedIds,
                      count,
                  })
                : [];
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
            const at = changing();
            if (!at) return;
            const plan = cueChangeEdit(
                at.show,
                at.cue.id,
                { beatId },
                words,
                beats,
            );
            if (plan) write(plan);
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
                const at = changing();
                if (!at) return;
                // A Position cue takes only who its value fits there: anyone else would
                // lose their own cue on that count to one the compile leaves them out of
                const { fits, skipped } =
                    change === "add"
                        ? addableTo(at.show, at.cue)
                        : { fits: [...idsFor(at.cue)], skipped: [] };
                const next = editedPerformers(at.cue, fits, change);
                if (!next) return;
                if (change === "add") {
                    const plan = planAddToCue({
                        cues: at.show.cues,
                        cueId: at.cue.id,
                        marcherIds: fits,
                        countOf: (beatId) => at.show.countOfBeat.get(beatId),
                        relabelFor: relabelIn(at.show, words),
                    });
                    if (!equipmentSetIsEmpty(plan)) write(plan);
                    if (skipped.length > 0)
                        toast.info(
                            t("cues.notice.addSkipped", {
                                count: skipped.length,
                                names: describePerformers({
                                    ids: skipped,
                                    marchers: at.show.marchers,
                                    words,
                                }),
                            }),
                        );
                    return;
                }
                write(
                    next.length === 0
                        ? {
                              deletedCueIds: [at.cue.id],
                              modifiedCues: [],
                              newCues: [],
                          }
                        : {
                              deletedCueIds: [],
                              modifiedCues: [
                                  {
                                      id: at.cue.id,
                                      marcherIds: next,
                                      // The old label named who was picked then
                                      label: relabelIn(at.show, words)(next),
                                  },
                              ],
                              newCues: [],
                          },
                );
            },
            setLength: (length) => {
                const at = changing();
                if (!at) return;
                // never shorter than its value plays whole at
                if (length !== null && length < leastOf(at.show, at.cue))
                    return;
                const plan = cueChangeEdit(
                    at.show,
                    at.cue.id,
                    { length },
                    words,
                );
                if (plan) write(plan);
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
                const at = changing();
                const end = at && endOf(at.show, at.cue);
                if (!at || !end || "refused" in end) return;
                const plan = cueChangeEdit(
                    at.show,
                    at.cue.id,
                    { length: end.length },
                    words,
                );
                if (plan) write(plan);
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
            positionFits,
            positionAlready: (valueId) =>
                show !== null &&
                count !== null &&
                positionAlready({
                    compiled: show.compiled,
                    valueId,
                    marcherIds: positionFits(valueId),
                    count,
                }),
            positionCaught: (valueId) =>
                show !== null &&
                count !== null &&
                positionCaught({
                    compiled: show.compiled,
                    valueId,
                    marcherIds: positionFits(valueId),
                    count,
                }),
            setPosition: (valueId, turns) => {
                const on = showNow();
                const ids = on ? positionFits(valueId, on) : [];
                if (!beat || !on || !beats || ids.length === 0) return;
                const from: TossPlace = { ...on, beats };
                const field = tossTurnsField(valueId);
                const number = field ? cueSettingNumber(field, turns) : null;
                // Each performer's own length: a toss's natural one from the position they
                // throw from, in the room they have before their next cue, change of piece or
                // the show's end. Where the lengths differ, each is a cue of its own
                const leastFor = (id: number) =>
                    leastLengthFor(on.compiled, {
                        valueId,
                        marcherId: id,
                        count: count ?? undefined,
                    });
                const roomOf = (id: number) =>
                    positionRoom({
                        cues: on.cues,
                        marcherIds: [id],
                        beatId: beat.id,
                        countOf: (beatId) => on.countOfBeat.get(beatId),
                        showEnd: on.beatIds.length,
                    });
                // A value that needs some counts to play whole (a flourish's 3) doesn't fit a
                // performer with less room than that: they're left out, as one holding other
                // equipment is
                const noRoom = isMove(valueId)
                    ? ids.filter((id) => roomOf(id) < leastFor(id))
                    : [];
                if (noRoom.length > 0)
                    toast.info(
                        t("cues.notice.noRoom", {
                            count: Math.max(...noRoom.map(leastFor)),
                            names: describePerformers({
                                ids: noRoom,
                                marchers: on.marchers,
                                words,
                            }),
                        }),
                    );
                const placed = ids.filter((id) => !noRoom.includes(id));
                if (placed.length === 0) return;
                const lengths = placed.map((id) => {
                    const full = newPositionLength(
                        valueId,
                        naturalLengthAt(from, {
                            beatId: beat.id,
                            marcherId: id,
                            valueId,
                            turns: number,
                        }),
                    );
                    const length =
                        full === null ? null : fitLength(full, roomOf(id));
                    return { id, full, length };
                });
                const groups = [...new Set(lengths.map((l) => l.length))].map(
                    (length) => ({
                        length,
                        marcherIds: lengths
                            .filter((l) => l.length === length)
                            .map((l) => l.id),
                    }),
                );
                const plan = planPositionSets({
                    cues: on.cues,
                    valueId,
                    turns: number ?? undefined,
                    groups,
                    beatId: beat.id,
                    labelFor: (who) =>
                        describePerformers({
                            ids: who,
                            marchers: on.marchers,
                            words,
                            holders: labelHolders(),
                        }),
                    relabelFor: relabelIn(on, words),
                });
                if (equipmentSetIsEmpty(plan)) return;
                // A first Position cue makes its lane appear, even one hidden before
                if (!on.cues.some((c) => c.type === "position"))
                    revealLane("position");
                // The lane picks the cue the first performer is in: one made now, once it's
                // in the show, or the one they joined
                const first = groups[0]!;
                const joined = plan.modifiedCues.find((m) =>
                    m.marcherIds?.includes(first.marcherIds[0]!),
                );
                if (plan.newCues.length === 0 && joined)
                    useCueSelectionStore
                        .getState()
                        .pick(on.cues.find((c) => c.id === joined.id) ?? null);
                else
                    setJustNow = {
                        type: "position",
                        beatId: beat.id,
                        valueId,
                        length: first.length,
                        marcherId: first.marcherIds[0]!,
                        afterId: Math.max(0, ...on.cues.map((c) => c.id)),
                        at: performance.now(),
                    };
                const cut = lengths.find(
                    (l) => l.full !== null && l.length !== l.full,
                );
                if (cut)
                    toast.info(
                        t("cues.notice.shortened", {
                            natural: cut.full!,
                            count: cut.length!,
                        }),
                    );
                write(plan, {
                    onSuccess: () => requestLaneReveal("position"),
                    onError: () => {
                        setJustNow = null;
                    },
                });
            },
            lowerBodyAlready: (key) =>
                show !== null &&
                count !== null &&
                lowerBodyAlready({
                    compiled: show.compiled,
                    key,
                    marcherIds: selectedIds,
                    count,
                }),
            setLowerBody: (key) => {
                const on = isPlaying ? null : showNow();
                if (!beat || !on || count === null || selectedIds.length === 0)
                    return;
                // Each from the shape they are in, and a rond de jambe in the room they have:
                // where those differ, each is a cue of its own
                const groups = new Map<
                    string,
                    {
                        shape: LowerBodyShape;
                        length: number | null;
                        marcherIds: number[];
                    }
                >();
                for (const id of selectedIds) {
                    const shape = shapeFrom(
                        key,
                        lowerBodyAt(on.compiled, id, count),
                    );
                    const length = lowerBodyLength(
                        shape.value,
                        lowerBodyRoom(on, [id], beat.id),
                    );
                    const same = JSON.stringify([shape, length]);
                    const group = groups.get(same);
                    if (group) group.marcherIds.push(id);
                    else groups.set(same, { shape, length, marcherIds: [id] });
                }
                const all = [...groups.values()];
                const plan = planLowerBodySet({
                    cues: on.cues,
                    groups: all,
                    beatId: beat.id,
                    labelFor: (who) =>
                        describePerformers({
                            ids: who,
                            marchers: on.marchers,
                            words,
                            holders: labelHolders(),
                        }),
                    relabelFor: relabelIn(on, words),
                });
                if (equipmentSetIsEmpty(plan)) return;
                // A first Lower body cue makes its lane appear, even one hidden before
                if (!on.cues.some((c) => c.type === "posture"))
                    revealLane("posture");
                const first = all[0]!;
                const joined = plan.modifiedCues.find((m) =>
                    m.marcherIds?.includes(first.marcherIds[0]!),
                );
                if (plan.newCues.length === 0 && joined)
                    useCueSelectionStore
                        .getState()
                        .pick(on.cues.find((c) => c.id === joined.id) ?? null);
                else
                    setJustNow = {
                        type: "posture",
                        beatId: beat.id,
                        valueId: first.shape.value,
                        length: first.length,
                        marcherId: first.marcherIds[0]!,
                        afterId: Math.max(0, ...on.cues.map((c) => c.id)),
                        at: performance.now(),
                    };
                write(plan, {
                    onSuccess: () => requestLaneReveal("posture"),
                    onError: () => {
                        setJustNow = null;
                    },
                });
            },
            changeLowerBody: (change) => {
                const at = changing();
                if (!at) return;
                const plan = planLowerBodyChange({
                    cues: at.show.cues,
                    cueId: at.cue.id,
                    ...change,
                    room: lowerBodyRoom(
                        at.show,
                        at.cue.marcherIds,
                        at.cue.beatId,
                        at.cue.id,
                    ),
                    relabelFor: relabelIn(at.show, words),
                });
                if (!equipmentSetIsEmpty(plan)) write(plan);
            },
            naturalLength,
            setNaturalLength: () => {
                const at = changingPosition();
                if (!at) return;
                const natural = cueNaturalLength(at.place, at.cue, {
                    beatId: at.cue.beatId,
                });
                if (!natural) return;
                const plan = cueChangeEdit(
                    at.show,
                    at.cue.id,
                    { length: natural.length },
                    words,
                );
                if (!plan) return;
                if (natural.length !== natural.full)
                    toast.info(
                        t("cues.notice.shortened", {
                            natural: natural.full,
                            count: natural.length,
                        }),
                    );
                write(plan);
            },
            addSkipped: () => addable().skipped,
            leastLength: () => (show && cue ? leastOf(show, cue) : 1),
            setCueValue: (valueId) => {
                const at = changingPosition();
                if (!at) return;
                const plan = planPositionValue({
                    cues: at.show.cues,
                    cueId: at.cue.id,
                    valueId,
                    natural: at.natural,
                    least: (next) =>
                        cueLeastLength(
                            at.show,
                            { ...at.cue, value: next },
                            at.cue.beatId,
                        ),
                    relabelFor: relabelIn(at.show, words),
                });
                if (!equipmentSetIsEmpty(plan)) write(plan);
            },
            setTossNumber: (turns) => {
                const at = changingPosition();
                if (!at) return;
                const plan = planTossNumber({
                    cues: at.show.cues,
                    cueId: at.cue.id,
                    turns,
                    natural: at.natural,
                });
                if (equipmentSetIsEmpty(plan)) return;
                // Its length followed the number, but only as far as there was room
                const next = cueNaturalLength(at.place, at.cue, {
                    beatId: at.cue.beatId,
                    turns: plan.modifiedCues[0]?.settings?.turns as
                        | number
                        | undefined,
                });
                if (
                    next &&
                    next.length !== next.full &&
                    plan.modifiedCues[0]?.length === next.length
                )
                    toast.info(
                        t("cues.notice.shortened", {
                            natural: next.full,
                            count: next.length,
                        }),
                    );
                write(plan);
            },
            setChangeCounts: (counts) => {
                const at = changing();
                if (
                    !at ||
                    (at.cue.type !== "position" && at.cue.type !== "posture")
                )
                    return;
                const plan = cueChangeEdit(
                    at.show,
                    at.cue.id,
                    {
                        transition: transitionForTurn(
                            Math.max(0, Math.round(counts)),
                        ),
                    },
                    words,
                );
                if (plan) write(plan);
            },
            deleteCue: () => {
                const at = changing();
                if (!at) return;
                useCueSelectionStore.getState().pick(null);
                write({
                    deletedCueIds: [at.cue.id],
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
        isPlaying,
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
