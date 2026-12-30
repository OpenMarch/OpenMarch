import { useEffect, useMemo } from "react";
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
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { setLaneShown, type TimelineLaneId } from "@/timeline/timelineLanes";
import { requestLaneReveal } from "@/timeline/laneReveal";
import { requestPlayheadInView } from "@/timeline/playheadReveal";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { takesFacing, useShowCues, type EditorCues } from "./useShowCues";
import {
    pickedCueIn,
    pickedCuesIn,
    useCueSelectionStore,
    type CueScope,
} from "./cueSelectionStore";
import { alikeCues, planEach, planInTurn } from "./cueAlike";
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
    choiceTarget,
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
    leadCounts,
    leadRoom,
    storedTransition,
    tossCounts,
    transitionForLead,
} from "./libraryCues";
import { laneOfCueType } from "@/timeline/timelineLanes";
import { entryStep, type EntryStep } from "./cueStep";
import { useCueStepStore } from "./cueStepStore";
import {
    copyWho,
    cueRepeatRoom,
    planCuesRepeat,
    repeatRoom,
    type RepeatRoom,
} from "./cueRepeat";
import { planToss, tossGroupsAt, tossLength, type TossGroup } from "./cueToss";
import { useCueTossStore } from "./cueTossStore";
import { countToSpecBeat } from "./kindRows";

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

/**
 * What the typed box enters (docs/timeline/ui.md, UI-36 to UI-38): one choice, the same toss or
 * spin for the other groups whose word it is, and how many times it is written back to back.
 */
export interface CueEntry {
    readonly choice: CueChoice;
    /** The other groups' toss or spin ("toss" with flags and rifles selected); none otherwise */
    readonly also?: readonly CueChoice[];
    /** How many times it is written ("x4"); 1 unless typed */
    readonly times?: number;
}

/** What entering a `CueEntry` now would do */
export interface EntryPlan {
    /** The one write; null when it changes nothing */
    readonly edit: CueEdit | null;
    /** Everyone it reaches, each of its choices' performers */
    readonly ids: readonly number[];
    /** How many times it is written: fewer than asked where they don't all fit */
    readonly times: number;
    /** What stops the rest, when fewer fit than were asked for; null when they all fit */
    readonly stoppedBy: RepeatRoom["stoppedBy"] | null;
    /**
     * The counts a typed change was shortened to, when it would have started before the cue
     * before it (`leadRoom`); null when it is as typed
     */
    readonly lead: number | null;
    /** The counts the change would have taken, where it was shortened (`lead`); else null */
    readonly leadFrom: number | null;
    /** Where the playhead goes afterwards (Step entry), or null */
    readonly step: EntryStep | null;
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
    /**
     * Sets `choice` for the selection at the playhead, as one undo step, and remembers it. While
     * Step entry is on the playhead then moves on (`stepAfter`), as after `setFacing` and
     * `setVisible`.
     */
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
     * Makes the cue lasting (null) or momentary for `length` counts. While the cue is the one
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
     * The cue a choice in a cue tab changes, or null when it adds one for the selection at the
     * playhead (`editableCue`).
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
    /** Whether a choice of `kind` can be made now: someone it reaches, at a count. */
    readonly canChoose: (kind: CueKind) => boolean;
    /**
     * Who `choice` would be written for now: the selected, or the performers of the cue being
     * changed. A Position value reaches only those it fits on that count (who hold the thing it
     * names, UI-36), so this can be nobody while `canChoose` holds.
     */
    readonly reaches: (choice: CueChoice) => readonly number[];
    /**
     * Changes how many counts the picked Position or Posture cue's change takes (its stored
     * transition; null the value's own), as one undo step. Split and several picked cues go as
     * `setLength`'s do.
     */
    readonly setTransition: (transition: number | null) => void;
    /**
     * The most counts the picked Position or Posture cue's change can take: back to its
     * performers' cue before it and no further (`leadRoom`), the limit a typed lead-in and the
     * lane's lead-in drag have. With several picked, the least of theirs. Null with no lasting
     * Position or Posture cue picked. `setTransition` never writes more.
     */
    readonly leadRoom: () => number | null;
    /** Whether everyone the choice would reach does it already. */
    readonly chosen: (choice: CueChoice) => boolean;
    /** What the choice would write, for the field's preview; null when it changes nothing. */
    readonly planChoice: (choice: CueChoice) => CueEdit | null;
    /**
     * Makes the choice, as one undo step: changes the cue being edited, or sets the selection at
     * the playhead. The cue it makes is picked, so its settings are at hand: a new cue, or the
     * one the selected part of a wider cue splits off into. With several cues picked, every one
     * changes while the playhead rests on the picked cue, in one undo step.
     *
     * While Step entry is on (`stepAfter`), a choice that sets the selection at the playhead
     * leaves no cue picked and the playhead moves on.
     */
    readonly choose: (choice: CueChoice) => void;
    /**
     * Step entry (docs/timeline/ui.md, UI-34): where the playhead goes after `choice` is entered
     * now (`entryStep`), or null when the entry is as it always was: the switch is off, Animate
     * isn't on screen, the show plays, or the choice changes the picked cue.
     */
    readonly stepAfter: (choice: CueChoice) => EntryStep | null;
    /** What entering `entry` from the typed box would do now (`enterTyped`) */
    readonly planEntry: (entry: CueEntry) => EntryPlan;
    /**
     * Enters what was typed, as one undo step. A plain entry is `choose`, its change shortened
     * to the room it has (`EntryPlan.lead`). One for several groups or written several times
     * (UI-37, UI-38) always sets the selection at the playhead: each group's toss or spin, each
     * as many times as fit, and with Step entry on the playhead ends after the last.
     */
    readonly enterTyped: (entry: CueEntry) => void;
    /**
     * Repeat (UI-37): the room after the picked cue, or the most any picked cue has, for the
     * performers a copy is for (`copyFor`'s rule). Null when no picked cue has a length.
     */
    readonly repeatRoom: () => RepeatRoom | null;
    /**
     * Writes every picked toss or spin `times` times in all, back to back, as one undo step: the
     * cue and `times - 1` copies, each cue as far as it has room.
     */
    readonly repeat: (times: number) => void;
    /**
     * The Toss tool (UI-38): who of the selection can toss on `count` (the playhead's, left
     * out), in groups by what they hold there, each with its toss for the Rotations chosen.
     */
    readonly tossGroups: (count?: number | null) => readonly TossGroup[];
    /**
     * Writes a toss from `count` for `length` counts (null: its own) for everyone selected who
     * can toss there, as one undo step, and picks it. With Step entry on nothing stays picked
     * and the playhead moves to the catch.
     */
    readonly tossAt: (count: number, length: number | null) => void;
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
/**
 * Who deleting the picked cue takes out of it (docs/timeline/ui.md, UI-31): the selected part of
 * a cue made for more performers, while the cue tab's switch is on Only. Null when it deletes the
 * whole cue: the switch is on All, or there is no switch (the selection is all of the cue or none
 * of it, or the cue isn't the one being changed).
 */
export function deleteRemoves(
    commands: Pick<CueCommands, "cue" | "editing" | "part" | "scope">,
): readonly number[] | null {
    const { cue, editing, part, scope } = commands;
    return cue && editing?.id === cue.id && scope === "only" ? part : null;
}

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
    // Step entry (UI-34): the switch, where it works, and the end it never steps past (where
    // playing on stops; the last page's end until that is known)
    const stepOn = useCueStepStore((s) => s.on);
    // The Toss tool's Rotations (UI-38)
    const rotations = useCueTossStore((s) => s.rotations);
    const animate = useIsAnimateMode();
    const playing = useIsPlayingStore((s) => s.isPlaying);
    const showEnd = useTimelineSelectionStore(
        (s) => s.showEndBeat ?? s.pageBoxes.at(-1)?.end ?? null,
    );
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
        const editingOf = (kind: CueKind) =>
            editing?.type === kind ? editing : null;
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
         * Who `choice` is written for: the selected at the playhead, or with `target` those of
         * its performers a change is for (the selected part, or all of them). A Position value
         * only those it fits there
         */
        const reaches = (
            choice: CueChoice,
            target: DatabaseCue | null,
        ): readonly number[] => {
            if (!target) return fitting(choice, reachedBy(choice.kind), count);
            const whom = whole(target)
                ? target.marcherIds
                : (partOf(target, reachedBy(choice.kind)) ?? target.marcherIds);
            return fitting(choice, whom, show?.countOfBeat.get(target.beatId));
        };
        /** The ids a plan takes for `choice`: with `target`, none for the whole cue (`partOf`) */
        const plannedFor = (
            choice: CueChoice,
            target: DatabaseCue | null,
        ): readonly number[] | null => {
            if (choice.kind !== "position")
                return target && whole(target) ? [] : reachedBy(choice.kind);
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
            const { value, settings } = choiceSetting(choice);
            const wanted = JSON.stringify(settings);
            return (
                queryClient
                    .getQueryData<DatabaseCue[]>(cueKeys.all())
                    ?.filter(
                        (c) =>
                            c.type === choice.kind &&
                            c.value === value &&
                            JSON.stringify(c.settings) === wanted &&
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
         * Picks the cues several choices just made on one count, as one pick: the first leads
         * and the rest are picked with it, so a change reaches them all (a mixed toss, UI-38)
         */
        const pickAllMade = (
            made: readonly {
                choice: CueChoice;
                ids: readonly number[];
            }[],
            beatId: number | undefined,
        ) => {
            const cues = made.flatMap(({ choice, ids }) => {
                const one = madeBy(choice, ids, beatId);
                return one ? [one] : [];
            });
            if (cues[0])
                useCueSelectionStore
                    .getState()
                    .pickAlike(cues[0], cues.slice(1));
        };

        const stepAfter = (choice: CueChoice, times = 1): EntryStep | null =>
            show && beats && beat
                ? entryStep({
                      on: stepOn,
                      animate,
                      playing,
                      // Something written several times always sets the selection (UI-37)
                      changesPicked:
                          times === 1 && editingOf(choice.kind) !== null,
                      choice,
                      times,
                      count,
                      from: beat.index,
                      end: showEnd,
                      beatIds: show.beatIds,
                      specOf: new Map(beats.map((b, index) => [b.id, index])),
                  })
                : null;
        /** Moves the playhead on after an entry (Step entry): no cue stays picked */
        const moveOn = (step: EntryStep) => {
            useCueSelectionStore.getState().pick(null);
            if (step.to === null) return;
            // The view keeps the playhead in sight, wherever the start flag is
            requestPlayheadInView();
            useTimelineSelectionStore.getState().seek(step.to);
        };
        /**
         * An entry at the playhead: sets the selection there, with no cue to change. `pick` picks
         * the cue it makes. While Step entry is on (UI-34) no cue is left picked, since a picked
         * one would be changed instead once the playhead came to rest on it, and the playhead
         * moves on at once (not when the write has saved: the next entry of a typed run may come
         * first). It moves on after an entry already in effect too, which writes nothing, so a
         * run keeps its counts.
         */
        const enter = (
            choice: CueChoice,
            pick: boolean,
            /** What Step entry steps by, where it isn't `choice` (`stepsBy`) */
            stepBy: CueChoice = choice,
        ) => {
            const ids = reaches(choice, null);
            const step = stepAfter(stepBy);
            if (!step) {
                write(
                    choice,
                    null,
                    pick ? () => pickMade(choice, ids, beat?.id) : undefined,
                );
                return;
            }
            if (ids.length === 0) return;
            write(choice, null);
            moveOn(step);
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
            target: DatabaseCue | null = editingOf(choice.kind),
        ): { choice: CueChoice; cut: number | null; from: number | null } => {
            const asIs = { choice, cut: null, from: null };
            if (!show || !isLibraryChoice(choice)) return asIs;
            const value = cueLibraryValue(choice.value);
            if (!value || isMomentaryValue(value)) return asIs;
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
         * What Step entry steps by for a choice written as `fitted` (`fitLead`): a chip or a
         * word alone steps one count whether or not its own change was shortened, and counts
         * asked for step by the counts written
         */
        const stepsBy = (asked: CueChoice, fitted: CueChoice): CueChoice =>
            isLibraryChoice(asked) && asked.transition === undefined
                ? asked
                : fitted;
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
                if (!isLibraryKind(one.type) || one.length !== null) continue;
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
        /**
         * An entry for several groups or written several times (UI-37, UI-38), which always
         * sets the selection at the playhead: each choice with who it reaches there and how
         * many times it fits, back to back, before their next cue or the show's end
         */
        const runsOf = (entry: CueEntry) => {
            const asked = Math.max(1, Math.floor(entry.times ?? 1));
            return [entry.choice, ...(entry.also ?? [])].flatMap((choice) => {
                const ids = fitting(choice, reachedBy(choice.kind), count);
                if (!show || count === null || ids.length === 0) return [];
                const length = isLibraryChoice(choice)
                    ? tossCounts(cueLibraryValue(choice.value), choice.length)
                    : 1;
                const room = repeatRoom({
                    cues: show.cues,
                    type: choice.kind,
                    marcherIds: ids,
                    start: count,
                    length,
                    countOf,
                    showEnd: show.beatIds.length,
                });
                const times = Math.min(asked, room.copies + 1);
                return [{ choice, ids, length, times, room }];
            });
        };
        const isRun = (entry: CueEntry) =>
            (entry.also?.length ?? 0) > 0 || (entry.times ?? 1) > 1;
        const planEntry = (entry: CueEntry): EntryPlan => {
            if (!isRun(entry)) {
                const { choice, cut, from } = fitLead(entry.choice);
                const target = editingOf(choice.kind);
                return {
                    edit: planOf(choice, target),
                    ids: reaches(choice, target),
                    times: 1,
                    stoppedBy: null,
                    lead: cut,
                    leadFrom: from,
                    step: stepAfter(stepsBy(entry.choice, choice)),
                };
            }
            const runs = runsOf(entry);
            const asked = Math.max(1, Math.floor(entry.times ?? 1));
            const times = Math.max(1, ...runs.map((run) => run.times));
            const short = runs.find((run) => run.times < asked);
            const edit =
                show && beat
                    ? planInTurn(
                          show.cues,
                          runs.flatMap((run) =>
                              Array.from({ length: run.times }, (_, k) => {
                                  // The first on the playhead's own beat, which may be past
                                  // the stored counts; the rest on the counts after it
                                  const beatId =
                                      k === 0
                                          ? beat.id
                                          : show.beatIds[
                                                count! + k * run.length
                                            ];
                                  return (now: readonly DatabaseCue[]) =>
                                      beatId === undefined
                                          ? null
                                          : planCueChoice({
                                                cues: now,
                                                choice: run.choice,
                                                ids: run.ids,
                                                beatId,
                                                editing: null,
                                                labelFor: labelFor(
                                                    run.choice.kind,
                                                ),
                                                relabelFor: relabelIn(
                                                    show,
                                                    words,
                                                ),
                                            });
                              }),
                          ),
                      )
                    : null;
            return {
                edit,
                ids: [...new Set(runs.flatMap((run) => run.ids))],
                times,
                stoppedBy: short && times < asked ? short.room.stoppedBy : null,
                lead: null,
                leadFrom: null,
                step: runs[0] ? stepAfter(runs[0].choice, times) : null,
            };
        };

        /** Who a repeat of `one` is for: the selected part of it on Only, else all */
        const repeatWho = (one: DatabaseCue) =>
            copyWho(one, idsFor(one), scope);
        // Repeat (UI-37) reaches every picked toss or spin: a cue of the library's kinds with a
        // length. Equipment for some counts is not one
        const repeated = reached.filter(
            (one) => isLibraryKind(one.type) && one.length !== null,
        );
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

        const tossGroups = (at: number | null = count): readonly TossGroup[] =>
            show && at !== null
                ? tossGroupsAt(show.compiled, selectedIds, at, rotations)
                : [];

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
            const { choice } = fitLead(asked);
            const target = editingOf(choice.kind);
            if (target && several) {
                // Every picked cue changes; on Only, the selected split off each of them
                // and theirs are the picked cues then
                const split = whole(target)
                    ? null
                    : partOf(target, reaches(choice, target));
                write(
                    choice,
                    target,
                    split ? () => pickLanded(pickedCues, split) : undefined,
                );
                return;
            }
            if (target && choice.kind === "facing") {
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
            if (!target) {
                enter(choice, true, stepsBy(asked, choice));
                return;
            }
            // Only the selected part of a wider cue: they split off into a cue of their own
            // on its count, which is then the picked one. So do those of a Position cue's
            // performers the new value fits, when it doesn't fit them all
            const split = partOf(target, reaches(choice, target));
            write(
                choice,
                target,
                split
                    ? () => pickMade(choice, split, target.beatId)
                    : undefined,
            );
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
                // A toss or spin stays one, and a lasting position or posture stays lasting
                if (
                    cue &&
                    isLibraryKind(cue.type) &&
                    (cue.length === null) !== (length === null)
                )
                    return;
                changeCue({ length });
            },
            setTransition: (transition) => {
                if (!cue || !isLibraryKind(cue.type) || cue.length !== null)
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
                const { choice } = fitLead(asked, null);
                enter(choice, false, stepsBy(asked, choice));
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
                beat !== null &&
                count !== null &&
                (editingOf(kind) !== null || reachedBy(kind).length > 0),
            reaches: (choice) => reaches(choice, editingOf(choice.kind)),
            chosen: (choice) => {
                if (!show) return false;
                const target = choiceTarget({
                    show,
                    editing: editingOf(choice.kind),
                    ids:
                        editing && whole(editing) ? [] : reachedBy(choice.kind),
                    count,
                });
                return choiceInEffect({
                    show,
                    choice,
                    usualValue: show.usualValue,
                    count: target.count,
                    // A Position value is in effect when everyone it fits has it
                    ids: fitting(choice, target.ids, target.count),
                });
            },
            planChoice: (choice) => planOf(choice, editingOf(choice.kind)),
            choose,
            stepAfter,
            planEntry,
            enterTyped: (entry) => {
                if (!isRun(entry)) {
                    // As a chip's choice: changes the picked cue, or sets the selection
                    choose(entry.choice);
                    return;
                }
                const plan = planEntry(entry);
                const runs = runsOf(entry);
                if (!show || runs.length === 0) return;
                const kind = entry.choice.kind;
                if (!show.cues.some((c) => c.type === kind)) revealLane(kind);
                const made = runs.map(({ choice, ids }) => ({ choice, ids }));
                if (plan.edit)
                    edit(plan.edit, {
                        onSuccess: () => {
                            requestLaneReveal(kind);
                            if (!plan.step) pickAllMade(made, beat?.id);
                        },
                    });
                else if (!plan.step) pickAllMade(made, beat?.id);
                if (plan.step) moveOn(plan.step);
            },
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
                edit(plan, {
                    onSuccess: () => lane && requestLaneReveal(lane.id),
                });
            },
            tossGroups,
            tossAt: (at, length) => {
                const groups = tossGroups(at);
                const beatId = show?.beatIds[at];
                if (
                    !show ||
                    !beats ||
                    beatId === undefined ||
                    groups.length === 0
                )
                    return;
                // Never past the show's end: the catch is on a count
                const counts = Math.max(
                    1,
                    Math.min(
                        Math.round(length ?? tossLength(groups)),
                        show.beatIds.length - at,
                    ),
                );
                const plan = planToss({
                    cues: show.cues,
                    groups,
                    beatId,
                    length: counts,
                    labelFor: labelFor("position"),
                    relabelFor: relabelIn(show, words),
                });
                const stepping = stepOn && animate && !playing;
                const made = groups.map((group) => ({
                    choice: {
                        kind: "position" as const,
                        value: group.value.id,
                        length: counts,
                    },
                    ids: group.marcherIds,
                }));
                if (!show.cues.some((c) => c.type === "position"))
                    revealLane("position");
                if (plan)
                    edit(plan, {
                        onSuccess: () => {
                            requestLaneReveal("position");
                            if (!stepping) pickAllMade(made, beatId);
                        },
                    });
                else if (!stepping) pickAllMade(made, beatId);
                if (!stepping) return;
                // Step entry: the next toss starts on this one's catch
                const specOf = new Map(beats.map((b, index) => [b.id, index]));
                const to = countToSpecBeat(at + counts, show.beatIds, specOf);
                moveOn({
                    to: showEnd === null ? to : Math.min(to, showEnd),
                    counts,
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
        stepOn,
        rotations,
        animate,
        playing,
        showEnd,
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
