import {
    cueLibraryValue,
    equipmentCatalog,
    EQUIPMENT_NONE,
} from "@openmarch/core";
import { showPropsPanel } from "@/components/items/openProps";
import { parseShowAssetRef } from "@/showAssets/ref";
import { publishCueCommands } from "@/cues/latestCueCommands";
import { useIsPlaying } from "@/context/IsPlayingContext";
import tolgee from "@/global/singletons/Tolgee";
import { useIsBasicMode } from "@/stores/EditorModeStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { EquipmentIconPlace, EquipmentIcons } from "@/cues/equipmentIcons";
import { useCueCommands, type CueCommands } from "@/cues/useCueCommands";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useCueAddStore } from "@/cues/cueAddStore";
import { deleteReach, deleteWords } from "@/cues/deleteReach";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useCueCarryNotices } from "@/cues/useCueCarryNotices";
import { itemValueId } from "@/cues/equipmentItems";
import {
    setLaneShown,
    useLaneShown,
    TIMELINE_LANES,
    type TimelineLaneDefinition,
} from "@/timeline/timelineLanes";
import {
    EQUIPMENT_FAMILY_KEYS,
    EQUIPMENT_ITEM_KEYS,
    POSITION_VALUE_KEYS,
    POSTURE_VALUE_KEYS,
    equipmentActionOf,
    positionActionOf,
    postureActionOf,
    selectFamilyActionOf,
    selectHoldingActionOf,
    type ActionId,
} from "../definitions";
import { useActionHandler, useActionHandlerGroup } from "../useActionHandler";
import { hasActionHandler, runAction } from "../registry";
import { isTyping, overlayOpen } from "@/components/timeline/timelineHotkeys";
import { askActionParams } from "../palette/actionSource";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import type { FacingChoice, FacingPick } from "@/cues/facing";
import {
    useSideNamesStore,
    useTurnPopoverStore,
} from "@/cues/turnPopoverStore";
import { useEffect, useMemo } from "react";
import { changeCounts, changeFrom, countToSpecBeat } from "@/cues/kindRows";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { doesNow, takersOf } from "@/cues/doesNow";
import { openToolbarTab } from "@/components/toolbar/openToolbarTab";
import { isCueTab, useToolbarTabStore } from "@/stores/ToolbarTabStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    cuesToMove,
    keyTargetIn,
    nudgedCount,
    useFacingKeyStore,
} from "@/cues/facingKeys";
import { setEquipmentIcons } from "@/field/fieldShow";
import type { LibraryChoice } from "@/cues/cueChoice";
import {
    isMomentaryValue,
    isTossValue,
    libraryValues,
    valueKey,
    type LibraryKind,
} from "@/cues/libraryCues";

/** Previous change and Next change: which way each steps the playhead */
const CHANGE_STEPS = [
    ["cuePreviousChange", -1],
    ["cueNextChange", 1],
] as const;

/** The Facing cues of the lane's keyframe (`useFacingKeyStore`) still in the show */
function keyCuesIn(
    show: CueCommands["show"],
    cueIds: readonly number[] | null,
): readonly DatabaseCue[] {
    if (!show || !cueIds || cueIds.length === 0) return [];
    return show.cues.filter(
        (c) => c.type === "facing" && cueIds.includes(c.id),
    );
}

/** The Facing quick picks' actions (fork #993), by pick */
export const FACING_ACTIONS: Readonly<Record<FacingPick, ActionId>> = {
    front: "facingFront",
    back: "facingBack",
    side1: "facingSide1",
    side2: "facingSide2",
    turnLeft: "facingTurnLeft",
    turnRight: "facingTurnRight",
};

/**
 * One Facing quick pick: on with a selection at a count, checked when they all face that way
 * already. The sides are named as the field names them ("Stage left").
 */
function useSetFacing(
    pick: FacingPick,
    commands: CueCommands,
    isPlaying: boolean,
    sideName: string | undefined,
) {
    const choice: FacingChoice = { kind: pick };
    const checked = commands.facingAlready(choice);
    useActionHandler(FACING_ACTIONS[pick], () => commands.setFacing(choice), {
        enabled: !isPlaying && commands.canSetFacing() && !checked,
        checked,
        disabledReason: checked
            ? undefined
            : setReason(
                  commands,
                  isPlaying,
                  false,
                  "cues.reason.pausedFacing",
                  commands.facingIds,
              ),
        label: sideName
            ? () => tolgee.t("actions.cues.setFacing", { item: sideName })
            : undefined,
    });
}

/**
 * Hide from playhead or Show from playhead (fork #1245): on with performers or props selected at
 * a count, greyed out with why when they're all off (or on) there already.
 */
function useSetVisible(
    action: "hideFromPlayhead" | "showFromPlayhead",
    on: boolean,
    commands: CueCommands,
    isPlaying: boolean,
) {
    const already = commands.visibleAlready(on);
    useActionHandler(action, () => commands.setVisible(on), {
        enabled: !isPlaying && commands.canSetFacing() && !already,
        disabledReason:
            setReason(
                commands,
                isPlaying,
                false,
                "cues.reason.pausedVisible",
                commands.facingIds,
            ) ??
            (already
                ? tolgee.t(
                      on ? "cues.reason.alreadyOn" : "cues.reason.alreadyOff",
                  )
                : undefined),
    });
}

/** Every Equipment action, by what it sets: each catalog item, their own instrument, nothing. */
const SET_CHOICES = ["usual", ...EQUIPMENT_ITEM_KEYS, "none"] as const;

/** One Equipment action: on with a selection at a count, checked when they all hold it already. */
function useSetEquipment(
    choice: (typeof SET_CHOICES)[number],
    commands: CueCommands,
    isPlaying: boolean,
) {
    const checked = commands.holdsAlready(choice);
    useActionHandler(
        equipmentActionOf(choice),
        () => commands.setEquipment(choice),
        {
            enabled: !isPlaying && commands.canSet(choice) && !checked,
            checked,
            // Greyed out says why (#1039); in effect, it shows ticked instead
            disabledReason: checked
                ? undefined
                : setReason(commands, isPlaying),
        },
    );
}

/** A Position or Posture action, and the library value it sets */
interface PoseAction {
    readonly action: ActionId;
    readonly choice: LibraryChoice;
}

/** The actions of one kind's values: each key in `definitions.ts`, with the library's value */
const poseActionsOf = <K extends string>(
    kind: LibraryKind,
    keys: readonly K[],
    actionOf: (key: K) => ActionId,
): PoseAction[] =>
    keys.flatMap((key) => {
        const value = libraryValues(kind).find((v) => valueKey(v.id) === key);
        return value
            ? [{ action: actionOf(key), choice: { kind, value: value.id } }]
            : [];
    });

/** Every Position and Posture action (UI-36), in the library's order */
const POSE_ACTIONS: readonly PoseAction[] = [
    ...poseActionsOf("position", POSITION_VALUE_KEYS, positionActionOf),
    ...poseActionsOf("posture", POSTURE_VALUE_KEYS, postureActionOf),
];

const POSE_PAUSED = {
    position: "cues.reason.pausedPosition",
    posture: "cues.reason.pausedPosture",
} as const;

/** Why a cue of each kind can't be added while the show plays */
const ADD_PAUSED = {
    ...POSE_PAUSED,
    facing: "cues.reason.pausedFacing",
    equipment: "cues.reason.paused",
    visible: "cues.reason.pausedVisible",
} as const;

/**
 * One Position or Posture action: on with performers selected at a count, for those of them the
 * value fits (a rifle toss needs a rifle); checked when they all have it already, and greyed out
 * with why when it fits none of them.
 */
function useSetPose(
    { action, choice }: PoseAction,
    commands: CueCommands,
    isPlaying: boolean,
) {
    const checked = commands.poseAlready(choice);
    const fits = commands.poseReaches(choice).length > 0;
    useActionHandler(action, () => commands.setPose(choice), {
        enabled: !isPlaying && commands.count !== null && fits && !checked,
        checked,
        disabledReason: checked
            ? undefined
            : (setReason(
                  commands,
                  isPlaying,
                  false,
                  POSE_PAUSED[choice.kind],
              ) ?? (fits ? undefined : tolgee.t("cues.reason.fitsNobody"))),
    });
}

/**
 * Why setting equipment (or, with `select`, selecting by it) can't run now, or undefined when it
 * can. Selecting changes nothing, so it has its own reason while playing.
 */
function setReason(
    commands: CueCommands,
    isPlaying: boolean,
    select = false,
    pausedKey = "cues.reason.paused",
    /** Who it would reach: the selected performers, or for Facing, props too */
    reached: readonly number[] = commands.selectedIds,
): string | undefined {
    if (isPlaying)
        return tolgee.t(select ? "cues.reason.pausedSelect" : pausedKey);
    const needsSelection = !select;
    if (needsSelection && reached.length === 0)
        return tolgee.t("actions.shape.noMarchersSelected");
    if (commands.count === null) return tolgee.t("cues.reason.noCount");
    return undefined;
}

/** Why End cue at playhead can't end the cue there, by refusal. */
const END_REASONS = {
    noCount: "cues.reason.noCount",
    beforeStart: "cues.reason.endBeforeStart",
    pastNext: "cues.reason.endPastNext",
    endsThere: "cues.reason.endsAtPlayhead",
    lastingOnly: "cues.reason.facingLasting",
} as const;

/** Whether a value names a show asset (`library:<id>@<hash>`), as a show flag's does */
const isShowAssetValue = (value: string) => parseShowAssetRef(value) !== null;

/** Why a cue command can't run now, or undefined when it can. */
function cueReason(
    commands: CueCommands,
    isPlaying: boolean,
): string | undefined {
    if (isPlaying) return tolgee.t("cues.reason.paused");
    if (!commands.cue) return tolgee.t("cues.reason.noCue");
    return undefined;
}

/** What each Select action selects: the Equipment values it covers, by action. */
const SELECT_VALUES: ReadonlyMap<ActionId, readonly string[]> = new Map<
    ActionId,
    readonly string[]
>([
    ...EQUIPMENT_ITEM_KEYS.map((key): [ActionId, string[]] => [
        selectHoldingActionOf(key),
        [itemValueId(key)],
    ]),
    ...EQUIPMENT_FAMILY_KEYS.map((family): [ActionId, string[]] => [
        selectFamilyActionOf(family),
        equipmentCatalog(family).map((v) => v.id),
    ]),
    [selectHoldingActionOf("none"), [EQUIPMENT_NONE]],
]);
const SELECT_ACTIONS = [...SELECT_VALUES.keys()];

/** One lane's show/hide action, checked while it shows. Moves has move tracks only in Expert. */
function useLaneToggle(lane: TimelineLaneDefinition, basic: boolean) {
    const shown = useLaneShown(lane.id);
    useActionHandler(lane.toggleAction, () => setLaneShown(lane.id, !shown), {
        checked: shown,
        enabled: !(lane.id === "moves" && basic),
        disabledReason:
            lane.id === "moves" && basic
                ? tolgee.t("cues.reason.movesBasic")
                : undefined,
    });
}

/** The Equipment icons choices' actions, by who shows an icon. */
export const EQUIPMENT_ICONS_ACTIONS: Readonly<
    Record<EquipmentIcons, ActionId>
> = {
    off: "equipmentIconsOff",
    changed: "equipmentIconsChanged",
    everyone: "equipmentIconsEveryone",
};

/** The Equipment icons Where choices' actions, by place. */
export const EQUIPMENT_PLACE_ACTIONS: Readonly<
    Record<EquipmentIconPlace, ActionId>
> = {
    beside: "equipmentIconsBeside",
    dot: "equipmentIconsOnDot",
    label: "equipmentIconsOnNumber",
};

/** One Where choice: checked while in effect, greyed out with the reason while icons are off. */
function useEquipmentPlaceChoice(place: EquipmentIconPlace) {
    const settings = useUiSettingsStore((s) => s.uiSettings);
    const off = (settings.equipmentIcons ?? "changed") === "off";
    const current = settings.equipmentIconPlace ?? "beside";
    useActionHandler(
        EQUIPMENT_PLACE_ACTIONS[place],
        () => {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            if (uiSettings.equipmentIconPlace !== place)
                setUiSettings({ ...uiSettings, equipmentIconPlace: place });
        },
        {
            enabled: !off && current !== place,
            checked: !off && current === place,
            disabledReason: off
                ? tolgee.t("fieldDisplay.equipmentOffReason")
                : undefined,
        },
    );
}

/**
 * One Equipment icons choice: checked while it's the one in effect (neither is while some
 * sections are picked in Show on field)
 */
function useEquipmentIconsChoice(shown: EquipmentIcons) {
    const current = useUiSettingsStore((s) =>
        (s.uiSettings.equipmentIcons ?? "changed") !== "off" &&
        (s.uiSettings.equipmentIconSections ?? []).length > 0
            ? "sections"
            : (s.uiSettings.equipmentIcons ?? "changed"),
    );
    useActionHandler(
        EQUIPMENT_ICONS_ACTIONS[shown],
        () => setEquipmentIcons(shown),
        { checked: current === shown },
    );
}

/**
 * Equipment cues (ADR 0015; fork #992): set what the selection holds from the paused playhead
 * (an item from the catalog, their own instrument, or nothing), select who holds something there,
 * edit the picked cue, and show or hide the timeline's lanes (Moves and the cue lanes). Every edit is one undo step
 * (`useCueCommands`). Also says what a beat deletion did to the cues on those beats
 * (`useCueCarryNotices`).
 */
export function useCueActionHandlers() {
    useCueCarryNotices();
    const commands = useCueCommands();
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    // A fixed list, so the hooks run in the same order every render
    for (const choice of SET_CHOICES)
        // eslint-disable-next-line react-hooks/rules-of-hooks -- SET_CHOICES never changes
        useSetEquipment(choice, commands, isPlaying);
    useActionHandlerGroup(
        SELECT_ACTIONS,
        (id, args) =>
            commands.selectHolding(
                [
                    ...(SELECT_VALUES.get(id) ?? []),
                    // the show's own flags are guard equipment too (fork #985)
                    ...(id === selectFamilyActionOf("guard")
                        ? (commands.show?.flags ?? []).map((f) => f.value)
                        : []),
                ],
                args?.add === true,
            ),
        {
            enabled: !isPlaying && commands.count !== null,
            disabledReason: setReason(commands, isPlaying, true),
        },
    );
    // Everyone holding what the selection holds (#1382): Select same section's twin, from one of
    // them; `add` (Shift, or Add on a tablet) adds them to the selection
    const noneSelected = commands.selectedIds.length === 0;
    useActionHandler(
        "selectSameEquipment",
        (args) => commands.selectSameHolding(args?.add === true),
        {
            enabled: !isPlaying && commands.count !== null && !noneSelected,
            disabledReason:
                setReason(commands, isPlaying, true) ??
                (noneSelected
                    ? tolgee.t("actions.select.sameSectionNone")
                    : undefined),
        },
    );
    const cueWhy = cueReason(commands, isPlaying);
    // Several cues picked together ("Pick all like this", UI-32): a command that acts on one cue
    // is off, and says so
    const several = commands.picked.length > 1;
    const oneCueWhy =
        cueWhy ?? (several ? tolgee.t("cues.reason.severalPicked") : undefined);

    // The show's own flags (fork #985): set or select by the flag the menu names (`args.value`)
    useActionHandler(
        "equipmentShowFlag",
        (args) => {
            const value = typeof args?.value === "string" ? args.value : null;
            // From the palette, with no flag named: where the show's flags are (Props › Flags)
            if (!value || !isShowAssetValue(value)) {
                showPropsPanel();
                return;
            }
            commands.setEquipment(value);
        },
        {
            enabled: !isPlaying && commands.canSet("usual"),
            disabledReason: setReason(commands, isPlaying),
        },
    );
    useActionHandler(
        "selectHoldingShowFlag",
        (args) => {
            const value = typeof args?.value === "string" ? args.value : null;
            if (!value || !isShowAssetValue(value)) {
                showPropsPanel();
                return;
            }
            commands.selectHolding([value], args?.add === true);
        },
        {
            enabled: !isPlaying && commands.count !== null,
            disabledReason: setReason(commands, isPlaying, true),
        },
    );
    useEffect(() => {
        publishCueCommands(commands);
        return () => publishCueCommands(null);
    }, [commands]);

    // Facing (fork #993): the quick picks, Angle… (asks the degrees), and the picked turn's popover
    const sides = useFieldProperties()?.sideDescriptions;
    useEffect(() => {
        useSideNamesStore.setState({
            side1: sides?.verboseLeft ?? null,
            side2: sides?.verboseRight ?? null,
        });
    }, [sides?.verboseLeft, sides?.verboseRight]);
    useSetFacing("front", commands, isPlaying, undefined);
    useSetFacing("back", commands, isPlaying, undefined);
    useSetFacing("side1", commands, isPlaying, sides?.verboseLeft);
    useSetFacing("side2", commands, isPlaying, sides?.verboseRight);
    useSetFacing("turnLeft", commands, isPlaying, undefined);
    useSetFacing("turnRight", commands, isPlaying, undefined);
    useActionHandler(
        "facingAngle",
        (args) => {
            const degrees = Number(args?.degrees);
            // From a menu or a key: the command bar asks the degrees first
            if (args?.degrees === undefined || !Number.isFinite(degrees)) {
                askActionParams("facingAngle");
                return;
            }
            commands.setFacing({ kind: "angle", degrees });
        },
        {
            enabled: !isPlaying && commands.canSetFacing(),
            disabledReason: setReason(
                commands,
                isPlaying,
                false,
                "cues.reason.pausedFacing",
                commands.facingIds,
            ),
        },
    );
    useSetVisible("hideFromPlayhead", false, commands, isPlaying);
    useSetVisible("showFromPlayhead", true, commands, isPlaying);
    for (const pose of POSE_ACTIONS)
        // eslint-disable-next-line react-hooks/rules-of-hooks -- POSE_ACTIONS never changes
        useSetPose(pose, commands, isPlaying);
    const facingCue = commands.cue?.type === "facing";
    useActionHandler(
        "cueEditTurn",
        () =>
            commands.cue &&
            useTurnPopoverStore.getState().open(commands.cue.id),
        {
            enabled: !isPlaying && facingCue && !several,
            disabledReason:
                oneCueWhy ??
                (facingCue ? undefined : tolgee.t("cues.reason.notFacing")),
        },
    );

    const editable = !isPlaying && commands.cue !== null;
    const visibleCue = commands.cue?.type === "visible";
    // Who the picked cue's Add/Remove selected reaches: Facing and Visible cues take props too
    const reachedIds =
        facingCue || visibleCue ? commands.facingIds : commands.selectedIds;
    // A Position cue takes only who its value fits on its count (UI-36): the brass never join
    // a rifle toss. With nobody selected it fits, it says so
    const fitsNone = reachedIds.length > 0 && commands.addable().length === 0;
    useActionHandler("cueAddSelected", () => commands.editPerformers("add"), {
        enabled: editable && !several && commands.edited("add") !== null,
        disabledReason:
            oneCueWhy ??
            (reachedIds.length === 0
                ? tolgee.t("actions.shape.noMarchersSelected")
                : fitsNone
                  ? tolgee.t("cues.reason.fitsNobody")
                  : commands.edited("add") === null
                    ? tolgee.t("cues.reason.allIn")
                    : undefined),
    });
    const namer = useWhoNamer();
    const named = (ids: readonly number[]) => {
        const { name, count, counted } = namer(ids);
        return counted ? name : tolgee.t("cues.who.named", { name, count });
    };
    // Taking the selected out of the picked cue, which stays for the rest. Its own command,
    // worded by who and by what the cue is ("Take G1 out of this toss"), and never the trash's
    // (UI-41)
    const takenOut =
        commands.cue && !several && commands.edited("remove") !== null
            ? commands.cue.marcherIds.filter((id) => reachedIds.includes(id))
            : null;
    const cueValue = commands.cue
        ? cueLibraryValue(commands.cue.value)
        : undefined;
    const takeOutKey = isTossValue(cueValue)
        ? "actions.cues.takeOutToss"
        : isMomentaryValue(cueValue)
          ? "actions.cues.takeOutSpin"
          : "actions.cues.takeOutCue";
    useActionHandler(
        "cueRemoveSelected",
        () => commands.editPerformers("remove"),
        {
            enabled: editable && takenOut !== null,
            disabledReason:
                oneCueWhy ??
                (reachedIds.length === 0
                    ? tolgee.t("actions.shape.noMarchersSelected")
                    : commands.edited("remove") === null
                      ? tolgee.t("cues.reason.noneIn")
                      : undefined),
            label:
                takenOut !== null && takenOut.length > 0
                    ? () => tolgee.t(takeOutKey, { who: named(takenOut) })
                    : undefined,
        },
    );
    // Who a change to the picked cue is for (UI-30): a choice only while the cue being changed was
    // made for more than the selected performers
    const wider = !isPlaying && commands.part !== null;
    const scopeWhy = wider ? undefined : tolgee.t("cues.reason.notWider");
    useActionHandler("cueChangeOnlySelected", () => commands.setScope("only"), {
        enabled: wider && commands.scope !== "only",
        checked: wider && commands.scope === "only",
        disabledReason: cueWhy ?? scopeWhy,
    });
    useActionHandler("cueChangeWholeCue", () => commands.setScope("all"), {
        enabled: wider && commands.scope !== "all",
        checked: wider && commands.scope === "all",
        disabledReason: cueWhy ?? scopeWhy,
    });
    // With several picked, lasting when every one of them is
    const lasting =
        commands.cue !== null &&
        commands.picked.every((cue) => cue.length === null);
    // A toss or a spin is always its own counts. Anything else can last from here on or for
    // some counts, and be made the other (UI-41), but a Facing turn, which always lasts (#993)
    const tossCue = isMomentaryValue(cueValue);
    const lastingOnly = facingCue
        ? tolgee.t("cues.reason.facingLasting")
        : undefined;
    useActionHandler("cueMakeLasting", () => commands.setLength(null), {
        enabled: editable && !lasting && !tossCue,
        checked: editable && lasting,
        disabledReason:
            cueWhy ??
            (tossCue ? tolgee.t("cues.reason.tossMomentary") : undefined),
    });
    useActionHandler(
        "cueMakeMomentary",
        (args) => {
            const length = Number(args?.length ?? 4);
            if (Number.isInteger(length) && length >= 1)
                commands.setLength(length);
        },
        {
            enabled: editable && lastingOnly === undefined,
            disabledReason: cueWhy ?? lastingOnly,
        },
    );
    const atPlayheadWhy =
        commands.beatId === null
            ? tolgee.t("cues.reason.noCount")
            : commands.cue?.beatId === commands.beatId
              ? tolgee.t("cues.reason.atPlayhead")
              : undefined;
    useActionHandler("cueMoveToPlayhead", () => commands.moveToPlayhead(), {
        enabled:
            editable &&
            !several &&
            commands.beatId !== null &&
            commands.cue?.beatId !== commands.beatId,
        disabledReason: oneCueWhy ?? atPlayheadWhy,
    });
    // The cue again on the playhead's count (UI-32): for its performers, or for only the selected
    // while the cue tab's switch is on Only, which its name then says
    const canCopy = editable && !several && commands.canCopy();
    useActionHandler("cueCopyToPlayhead", () => commands.copyToPlayhead(), {
        enabled: canCopy,
        disabledReason:
            oneCueWhy ??
            (commands.copyCovered
                ? tolgee.t("cues.reason.copyCovered")
                : canCopy
                  ? undefined
                  : tolgee.t("cues.reason.copyThere")),
        label: commands.copyFor
            ? () =>
                  tolgee.t("actions.cues.copyToPlayheadFor", {
                      who: named(commands.copyFor ?? []),
                  })
            : undefined,
    });
    // The picked cue and every other like it (UI-32): the same thing for the same performers.
    // Picking changes nothing, so it works while the show plays
    const alike = commands.alike.length;
    const alikePicked = several && commands.picked.length === alike + 1;
    useActionHandler("cuePickAlike", () => commands.pickAlike(), {
        enabled: commands.cue !== null && alike > 0 && !alikePicked,
        checked: alikePicked,
        disabledReason:
            commands.cue === null
                ? tolgee.t("cues.reason.noCue")
                : alike === 0
                  ? tolgee.t("cues.reason.noneAlike")
                  : undefined,
        label:
            alike > 0
                ? () =>
                      tolgee.t("actions.cues.pickAlikeCount", {
                          count: alike + 1,
                      })
                : undefined,
    });
    // A Facing keyframe (the lane's diamond last focused, clicked or opened), else the picked
    // Facing cue, to another count without a drag (fork #1381). Without a count, Move to count…
    // asks it in the lane, showing the lane first if it was hidden
    const keyRefs = useFacingKeyStore((s) => s.refs);
    const keyIds = keyTargetIn(commands.show?.cues, keyRefs);
    const facingLaneShown = useLaneShown("facing");
    const keyCues = keyCuesIn(commands.show, keyIds);
    // (Not the picked cue while several are: the command moves one)
    const moveFrom =
        keyCues[0] ?? (facingCue && !several ? commands.cue : null);
    const fromCount =
        moveFrom && commands.show
            ? (commands.show.countOfBeat.get(moveFrom.beatId) ?? null)
            : null;
    const lastCount = Math.max(1, (commands.show?.beatIds.length ?? 1) - 1);
    const moveToCount = (count: number) => {
        const show = commands.show;
        const beatId = show?.beatIds[count];
        if (!show || beatId === undefined || count < 1) return;
        // The store as it is now: the lane names its diamond just before it runs these
        // Only the groups selected whole, when some of the diamond's are (#1381)
        const onKey = cuesToMove(
            keyCuesIn(
                show,
                keyTargetIn(show.cues, useFacingKeyStore.getState().refs),
            ),
            new Set(commands.facingIds),
        );
        if (onKey.length > 0)
            commands.moveCues(
                onKey.map((c) => c.id),
                beatId,
            );
        else commands.moveTo(beatId);
    };
    const canMove = !isPlaying && fromCount !== null;
    const moveWhy = isPlaying
        ? tolgee.t("cues.reason.pausedFacing")
        : tolgee.t("cues.reason.notFacing");
    useActionHandler(
        "cueMoveToCount",
        (args) => {
            const count = Number(args?.count);
            const by = Number(args?.by);
            if (args?.count !== undefined && Number.isInteger(count)) {
                if (count >= 1 && count <= lastCount) moveToCount(count);
                return;
            }
            if (args?.by !== undefined && Number.isInteger(by)) {
                if (fromCount !== null)
                    moveToCount(nudgedCount(fromCount, by, lastCount));
                return;
            }
            if (!facingLaneShown) setLaneShown("facing", true);
            useFacingKeyStore.getState().openMove();
        },
        { enabled: canMove, disabledReason: canMove ? undefined : moveWhy },
    );
    useActionHandler(
        "cueMoveEarlier",
        () => fromCount !== null && moveToCount(fromCount - 1),
        {
            enabled: canMove && fromCount > 1,
            disabledReason: !canMove
                ? moveWhy
                : fromCount > 1
                  ? undefined
                  : tolgee.t("cues.reason.firstCount"),
        },
    );
    useActionHandler(
        "cueMoveLater",
        () => fromCount !== null && moveToCount(fromCount + 1),
        {
            enabled: canMove && fromCount < lastCount,
            disabledReason: !canMove
                ? moveWhy
                : fromCount < lastCount
                  ? undefined
                  : tolgee.t("cues.reason.lastCount"),
        },
    );
    // The end edge's rule: refused before the start, or past the next cue that would stop it
    const toPlayhead = commands.endToPlayhead();
    const endRefused =
        toPlayhead && "refused" in toPlayhead ? toPlayhead.refused : null;
    useActionHandler("cueEndAtPlayhead", () => commands.endAtPlayhead(), {
        enabled:
            editable && !several && toPlayhead !== null && endRefused === null,
        disabledReason:
            oneCueWhy ??
            (endRefused === null
                ? undefined
                : endRefused === "lastingOnly" && lastingOnly
                  ? lastingOnly
                  : tolgee.t(END_REASONS[endRefused])),
    });
    // Delete follows the line's Only | All switch, as every change to the cue does (UI-43;
    // UI-41's trash deleted the cue whoever was selected, and a subset edit erased all of it).
    // With Only on it takes the selected out and the cue stays for the rest; with All it deletes
    // the cue, and says for how many. Its label says which, on the trash, in the cue's menu and
    // in the command palette, so no way to it from a subset deletes the whole cue unsaid
    const reach = commands.cue
        ? deleteReach({
              picked: commands.picked.length,
              cueIds: commands.cue.marcherIds,
              selectedIds: reachedIds,
              part: commands.part,
              scope: commands.scope,
          })
        : null;
    // Taking out needs the command that does it to have somebody to take
    const removes =
        reach?.kind === "part" && commands.edited("remove") !== null
            ? reach
            : null;
    useActionHandler(
        "cueDelete",
        () =>
            removes ? commands.editPerformers("remove") : commands.deleteCue(),
        {
            enabled: editable,
            disabledReason: cueWhy,
            label: () =>
                deleteWords({
                    reach,
                    removes: removes !== null,
                    cueCount: commands.cue?.marcherIds.length ?? 0,
                    named,
                    t: (key, params) => tolgee.t(key, params),
                }),
        },
    );
    // Delete and Backspace are the trash while a cue is picked (UI-43): the same action, so the
    // same rule for who it reaches. Not while typing, with a menu open, or while a line's
    // points are being clicked, where the keys take the last point back
    const pickedCueId = editable ? (commands.cue?.id ?? null) : null;
    useEffect(() => {
        if (pickedCueId === null) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Delete" && e.key !== "Backspace") return;
            if (
                e.defaultPrevented ||
                e.repeat ||
                e.ctrlKey ||
                e.metaKey ||
                e.altKey ||
                isTyping(e.target) ||
                overlayOpen() ||
                hasActionHandler("shapeRemoveLastPoint")
            )
                return;
            e.preventDefault();
            runAction("cueDelete", undefined, "key");
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [pickedCueId]);

    // Add a cue (UI-40): the open cue tab's menu, on the playhead's count, for the selection, or
    // with nobody selected for everyone who takes that kind of cue (UI-41), so Add is never a
    // dead end
    const animate = useIsAnimateMode();
    const addKind = useToolbarTabStore((s) => (s.mounted ? s.cueTab : null));
    const addSelected =
        addKind === "facing" || addKind === "visible"
            ? commands.facingIds
            : commands.selectedIds;
    const addEveryone = useMemo(
        () =>
            addKind && commands.show ? takersOf(addKind, commands.show) : [],
        [addKind, commands.show],
    );
    const addReached = addSelected.length > 0 ? addSelected : addEveryone;
    useActionHandler(
        "cueAdd",
        () =>
            addKind &&
            useCueAddStore.getState().open({
                kind: addKind,
                ids: addSelected.length > 0 ? null : addEveryone,
                rowKey: null,
                count: null,
                length: 1,
                anchor: null,
                again: false,
            }),
        {
            enabled:
                animate &&
                addKind !== null &&
                !isPlaying &&
                commands.count !== null &&
                addReached.length > 0,
            disabledReason:
                !animate || addKind === null
                    ? tolgee.t("cues.reason.addAnimate")
                    : setReason(
                          commands,
                          isPlaying,
                          false,
                          ADD_PAUSED[addKind],
                          addReached,
                      ),
        },
    );

    // Same again (UI-40): the picked toss or spin once more, right after it
    const room = commands.repeatRoom();
    const canRepeat = editable && room !== null && room.copies > 0;
    useActionHandler("cueSameAgain", () => commands.repeat(2), {
        enabled: canRepeat,
        disabledReason:
            cueWhy ??
            (room === null
                ? tolgee.t("cues.reason.repeatLasting")
                : room.copies > 0
                  ? undefined
                  : tolgee.t(
                        room.stoppedBy === "next"
                            ? "cues.reason.repeatNoRoomNext"
                            : "cues.reason.repeatNoRoomEnd",
                    )),
        // For only the selected part of a cue made for more, its name says who
        label: commands.copyFor
            ? () =>
                  tolgee.t("actions.cues.sameAgainFor", {
                      who: named(commands.copyFor ?? []),
                  })
            : undefined,
    });

    // What the selection does at the playhead (the field's readout in Animate, UI-31): opens the
    // kind's tab, and picks the cue behind it when one cue sets it for all of them
    useActionHandler(
        "cueShowInEffect",
        (args) => {
            const kind = args?.kind;
            if (typeof kind !== "string" || !isCueTab(kind)) return;
            const entry = doesNow(commands).find((e) => e.kind === kind);
            const cue =
                entry?.state === "set" && entry.cueId !== null
                    ? commands.show?.cues.find((c) => c.id === entry.cueId)
                    : undefined;
            openToolbarTab(kind);
            if (cue) useCueSelectionStore.getState().pick(cue);
        },
        { enabled: !isPlaying && commands.facingIds.length > 0 },
    );

    // Previous change and Next change (UI-31): the playhead steps between the counts where a cue
    // that reaches the selection starts, of any kind; any cue with nobody selected. Paused only
    const beats = useTimingObjects()?.beats;
    const changes = useMemo(
        () =>
            commands.show
                ? changeCounts({
                      cues: commands.show.cues,
                      countOfBeat: commands.show.countOfBeat,
                      selectedIds: commands.facingIds,
                  })
                : [],
        [commands.show, commands.facingIds],
    );
    const goToChange = (direction: -1 | 1) => {
        const show = commands.show;
        const to =
            commands.count === null
                ? null
                : changeFrom(changes, commands.count, direction);
        if (!show || !beats || to === null) return;
        const specOf = new Map(beats.map((beat, index) => [beat.id, index]));
        useTimelineSelectionStore
            .getState()
            .seek(countToSpecBeat(to, show.beatIds, specOf));
    };
    for (const [id, direction] of CHANGE_STEPS) {
        const there =
            commands.count !== null &&
            changeFrom(changes, commands.count, direction) !== null;
        // eslint-disable-next-line react-hooks/rules-of-hooks -- CHANGE_STEPS never changes
        useActionHandler(id, () => goToChange(direction), {
            enabled: !isPlaying && there,
            disabledReason: isPlaying
                ? tolgee.t("cues.reason.pausedChange")
                : there
                  ? undefined
                  : tolgee.t(
                        direction < 0
                            ? "cues.reason.noEarlierChange"
                            : "cues.reason.noLaterChange",
                    ),
        });
    }

    useEquipmentIconsChoice("off");
    useEquipmentIconsChoice("changed");
    useEquipmentIconsChoice("everyone");
    useEquipmentPlaceChoice("beside");
    useEquipmentPlaceChoice("dot");
    useEquipmentPlaceChoice("label");

    const basic = useIsBasicMode();
    for (const lane of TIMELINE_LANES)
        // eslint-disable-next-line react-hooks/rules-of-hooks -- TIMELINE_LANES never changes
        useLaneToggle(lane, basic);
}
