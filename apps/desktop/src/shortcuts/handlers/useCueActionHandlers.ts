import { equipmentCatalog, EQUIPMENT_NONE } from "@openmarch/core";
import { showPropsPanel } from "@/components/items/openProps";
import { parseShowAssetRef } from "@/showAssets/ref";
import { publishCueCommands } from "@/cues/latestCueCommands";
import { useIsPlaying } from "@/context/IsPlayingContext";
import tolgee from "@/global/singletons/Tolgee";
import { useIsBasicMode } from "@/stores/EditorModeStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { EquipmentIconPlace, EquipmentIcons } from "@/cues/equipmentIcons";
import { useCueCommands, type CueCommands } from "@/cues/useCueCommands";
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
    equipmentActionOf,
    selectFamilyActionOf,
    selectHoldingActionOf,
    type ActionId,
} from "../definitions";
import { useActionHandler, useActionHandlerGroup } from "../useActionHandler";
import { askActionParams } from "../palette/actionSource";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import type { FacingChoice, FacingPick } from "@/cues/facing";
import {
    useSideNamesStore,
    useTurnPopoverStore,
} from "@/cues/turnPopoverStore";
import { useEffect, useLayoutEffect } from "react";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    cuesToMove,
    keyTargetIn,
    nudgedCount,
    useFacingKeyStore,
} from "@/cues/facingKeys";
import { setEquipmentIcons } from "@/field/fieldShow";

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
    travel: "facingTravel",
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
        disabledReason:
            setReason(
                commands,
                isPlaying,
                false,
                "cues.reason.pausedFacing",
                commands.facingIds,
            ) ?? (checked ? tolgee.t("cues.reason.alreadyFacing") : undefined),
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
    // With the handlers, so a menu opened by the key that caught them up (`catchUpPlayhead`) reads these
    useLayoutEffect(() => {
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
    useSetFacing("travel", commands, isPlaying, undefined);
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
    const facingCue = commands.cue?.type === "facing";
    useActionHandler(
        "cueEditTurn",
        () =>
            commands.cue &&
            useTurnPopoverStore.getState().open(commands.cue.id),
        {
            enabled: !isPlaying && facingCue,
            disabledReason:
                cueWhy ??
                (facingCue ? undefined : tolgee.t("cues.reason.notFacing")),
        },
    );

    const editable = !isPlaying && commands.cue !== null;
    const visibleCue = commands.cue?.type === "visible";
    // Who the picked cue's Add/Remove selected reaches: Facing and Visible cues take props too
    const reachedIds =
        facingCue || visibleCue ? commands.facingIds : commands.selectedIds;
    useActionHandler("cueAddSelected", () => commands.editPerformers("add"), {
        enabled: editable && commands.edited("add") !== null,
        disabledReason:
            cueWhy ??
            (reachedIds.length === 0
                ? tolgee.t("actions.shape.noMarchersSelected")
                : commands.edited("add") === null
                  ? tolgee.t("cues.reason.allIn")
                  : undefined),
    });
    useActionHandler(
        "cueRemoveSelected",
        () => commands.editPerformers("remove"),
        {
            enabled: editable && commands.edited("remove") !== null,
            disabledReason:
                cueWhy ??
                (reachedIds.length === 0
                    ? tolgee.t("actions.shape.noMarchersSelected")
                    : commands.edited("remove") === null
                      ? tolgee.t("cues.reason.noneIn")
                      : undefined),
        },
    );
    const lasting = commands.cue?.length === null;
    // Facing cues are lasting only (#993), and Visible cues (#1245)
    const lastingOnly = facingCue
        ? tolgee.t("cues.reason.facingLasting")
        : visibleCue
          ? tolgee.t("cues.reason.visibleLasting")
          : undefined;
    useActionHandler("cueMakeLasting", () => commands.setLength(null), {
        enabled: editable && !lasting,
        checked: editable && lasting,
        disabledReason: cueWhy,
    });
    useActionHandler(
        "cueMakeMomentary",
        (args) => {
            const length = Number(args?.length ?? 8);
            if (Number.isInteger(length) && length >= 1)
                commands.setLength(length);
        },
        {
            enabled: editable && !facingCue && !visibleCue,
            disabledReason: cueWhy ?? lastingOnly,
        },
    );
    useActionHandler("cueMoveToPlayhead", () => commands.moveToPlayhead(), {
        enabled:
            editable &&
            commands.beatId !== null &&
            commands.cue?.beatId !== commands.beatId,
        disabledReason:
            cueWhy ??
            (commands.beatId === null
                ? tolgee.t("cues.reason.noCount")
                : commands.cue?.beatId === commands.beatId
                  ? tolgee.t("cues.reason.atPlayhead")
                  : undefined),
    });
    // A Facing keyframe (the lane's diamond last focused, clicked or opened), else the picked
    // Facing cue, to another count without a drag (fork #1381). Without a count, Move to count…
    // asks it in the lane, showing the lane first if it was hidden
    const keyRefs = useFacingKeyStore((s) => s.refs);
    const keyIds = keyTargetIn(commands.show?.cues, keyRefs);
    const facingLaneShown = useLaneShown("facing");
    const keyCues = keyCuesIn(commands.show, keyIds);
    const moveFrom = keyCues[0] ?? (facingCue ? commands.cue : null);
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
        enabled: editable && toPlayhead !== null && endRefused === null,
        disabledReason:
            cueWhy ??
            (endRefused === null
                ? undefined
                : endRefused === "lastingOnly" && visibleCue
                  ? tolgee.t("cues.reason.visibleLasting")
                  : tolgee.t(END_REASONS[endRefused])),
    });
    useActionHandler("cueDelete", () => commands.deleteCue(), {
        enabled: editable,
        disabledReason: cueWhy,
    });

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
