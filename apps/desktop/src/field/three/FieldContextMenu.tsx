import {
    Fragment,
    useCallback,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
    CaretRightIcon,
    CheckIcon,
    ArrowCounterClockwiseIcon,
    LockOpenIcon,
    ArrowsLeftRightIcon,
    ArrowsMergeIcon,
    ArrowsSplitIcon,
    ArrowsOutLineHorizontalIcon,
    BezierCurveIcon,
    PencilSimpleIcon,
    PlusIcon,
    TrashIcon,
    type Icon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    SUBMENU_TRIGGER_EVENTS,
    TIMELINE_MENU_CONTENT_CLASS,
    TimelineMenuClose,
} from "@/components/timeline/TimelineRangeMenu";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import {
    EQUIPMENT_FAMILY_KEYS,
    EQUIPMENT_ITEM_KEYS,
    equipmentActionOf,
    selectFamilyActionOf,
    selectHoldingActionOf,
    type ActionId,
    type EquipmentItemKey,
} from "@/shortcuts/definitions";
import { equipmentCatalog } from "@openmarch/core";
import { itemKeyOf } from "@/cues/equipmentItems";
import { latestCueCommands } from "@/cues/latestCueCommands";
import type { ShowFlag } from "@/showAssets/flags";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { useSideNamesStore } from "@/cues/turnPopoverStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { getActionLabel } from "@/shortcuts/labels";
import Shortcut from "@/components/ui/Shortcut";
import {
    actionDisabledReason,
    actionLabelNow,
    hasActionHandler,
    isActionChecked,
    isActionEnabled,
    previewAction,
    runAction,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useIsTouchMode } from "@/stores/InputModeStore";
import {
    isCueTab,
    useToolbarTabStore,
    type MouseToolbarTab,
} from "@/stores/ToolbarTabStore";
import { openToolbarTab } from "@/components/toolbar/openToolbarTab";
import { useShowShortcutHints } from "@/stores/KeyboardSeenStore";
import type { FieldMarchers } from "./fieldMarchers";
import SelectByMenuItems, { addPickProps, pickAdds } from "./SelectByMenuItems";
import { selectByLabelKey } from "@/selection/selectBy";
import { elementToField, fieldToElement, useFieldViewStore } from "./fieldView";
import { useFieldMenuPointStore } from "./fieldMenuPoint";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import {
    MENU_CONTENT_CLASS,
    POINT_MENU_PLACEMENT,
    MENU_ITEM_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";

/**
 * The field's right-click menu (#315). Every entry is a registered action, run
 * through the actions layer, so it does what its shortcut and the command
 * palette do, and is unavailable when they are. It acts on the selection: the
 * editor selects an unselected marcher right-clicked before it opens.
 *
 * - **Edit <name>**, first, while one item (a prop, front ensemble equipment, a podium) is
 *   selected, as right-clicking one does: it opens the item's edit view. Then **Resize and
 *   turn**, which shows its handles, and **Lock <name>** (props epic step 2). A locked item isn't
 *   selected by a click: its right-click opens a menu of its own, **Unlock <name>** and **Edit
 *   <name>** (`LOCKED_ITEM_MENU`).
 * - **Copy**, **Paste**, **Paste exactly** (#961) and **Paste mirrored**: the selection's
 *   formation copied, and pasted onto the marchers selected as an open shape that Enter places.
 *   Unavailable with nobody selected, and the pastes with nothing copied.
 * - **Group** or **Ungroup**, each shown only while it's available: Group with two or
 *   more marchers selected that aren't one placed shape (#603), Ungroup with one selected whole.
 *   With one selected whole and the menu opened on one of its marchers, **Select only this
 *   marcher** goes inside it there, as a double-click on that marcher does (tablet 1.5).
 * - The **Path** group (pathways, interaction system rule 4), in the path bar's order: **Edit
 *   group path** (Edit path), **Edit <name>'s line**, **Rejoin group path**, **Match group**,
 *   **Re-fit path** (Re-center group path), then after a line, as under the bar's ···, **Detach
 *   from group path** (some of the group selected; "Detach 3 from group path"), **Detach all N
 *   marchers** (the whole group selected: it ends the group path), each saying what it does under
 *   its name, and **Remove path**. Edit <name>'s line and Match group stay in their places, greyed
 *   out with the reason, for any path but a trail; the others show only while they apply.
 * - Changing the performers: **Equipment ›** (what they hold) and **Facing ›**, with the picked
 *   cue's entries, in timeline mode with a selection.
 * - The commands that set the selection's state on the current page (holds):
 *   **Hold from last keyframe** (timeline mode only), **Hold from start flag to playhead** while
 *   it's available (Expert with a window, #476), then **Clear this page**. Each says what it
 *   would do for the selection on the current page (`holdEntryStates`, through its handler):
 *   checked and unavailable when every selected marcher is already in the state it sets, and with
 *   a count, "Hold from last keyframe (3 of 5)", when it would change only some of them.
 * - **Hold style** (ADR 0015 D-5, #775), while a selected marcher is Held at the playhead: the
 *   show setting, stand, mark time or high mark time for that hold, the one in effect checked.
 * - A line's order (pathways step 4g), with two or more selected: **Set order**, **Reverse
 *   order** and **Clear order**.
 * - Splitting moves (timeline mode, not Basic): **Split selected marchers into a new move** and
 *   **Split the move at the playhead**. An entry that can't run says why beside it (a split at
 *   a count refused while a line follows a trail), before anyone tries it.
 * - Arranging the selection: align and distribute, Swap (two marchers), and **Move to next
 *   page's spots**. That one is a positioning edit, not a page state (owner decision, holds wave
 *   2): on a Held page it moves the whole hold, as a drag does, so it sits with the other edits.
 * - The selection's own entries, after the copy and paste ones: **Select ›** and **Select all**
 *   (which right-clicking empty field reaches for). Select › picks a group at once: **Select same
 *   section** (everyone in the selected performers' sections; greyed out with its reason with
 *   nobody selected), then the Select tab's "Select by" lists, **Section ›**, **Family ›** and
 *   **Tag ›**, named and picked as the tab picks them (`useSelectBy`; Shift, or Add on the touch
 *   pill, adds to the selection), then, in timeline mode, **Holding ›**: who holds a piece of
 *   equipment at the playhead (each family, the show's flags, nothing).
 * With a mouse the menu is shorter (`MOUSE_GROUPS`): what the toolbar has a tab or the who button
 * for is one entry that goes there, not a submenu.
 *
 * - **Edit field**, which puts the canvas into the Edit field mode (#824).
 *
 * Each entry shows its shortcut, except in the touch layout before a hardware keyboard has been
 * used (`useShowShortcutHints`, #880).
 *
 * A right-click on what a field mode draws can offer its own actions instead (`actions`): on a
 * path's line, the same Path group (pathways), each entry shown only while it applies. That menu
 * is tighter, sized to its words, each entry with its icon, as a shape handle's menu
 * (`HandleMenu`) has.
 */
/** The Path group (pathways), on a marcher and on a path's line: each shown only when it applies */
const PATH: readonly ActionId[] = [
    "editPath",
    "editLine",
    "rejoinPath",
    "adjustResetSpot",
    "reverseTrail",
    "refitPath",
];
/**
 * The Path group's weighty end, kept apart from the routine entries by a line (round 5): Detach
 * (round 6: off the bar, under ···), Detach all, which ends the group path (with the whole group
 * selected), and Remove path
 */
const PATH_END: readonly ActionId[] = [
    "detachPath",
    "detachAllPath",
    "removePath",
];
const PATH_END_SET: ReadonlySet<ActionId> = new Set(PATH_END);
const PATH_SET: ReadonlySet<ActionId> = new Set([...PATH, ...PATH_END]);
/**
 * The path bar's fixed slots (pathways interaction round 2): shown greyed out with their reason
 * where they can't act, so the entries stay in the same places from one marcher to the next. The
 * others show only while they apply: Rejoin, and Detach (off the bar since round 6).
 */
const PATH_SLOTS: ReadonlySet<ActionId> = new Set([
    "editLine",
    "adjustResetSpot",
]);
const pathShown = (id: ActionId) =>
    isActionEnabled(id) ||
    (PATH_SLOTS.has(id) && actionDisabledReason(id) !== undefined);

/** The page state commands: the group whose entries can show checked */
const STATE_GROUP: readonly ActionId[] = [
    "timelineHoldFromPrevious",
    "timelineHoldOverWindow",
    "setSelectedMarchersToPreviousPage",
];

/** What the feet do over the Held hold at the playhead: one of them is in effect */
const HOLD_STYLE_GROUP: readonly ActionId[] = [
    "timelineHoldStyleDefault",
    "timelineHoldStyleStand",
    "timelineHoldStyleMarkTime",
    "timelineHoldStyleHighMarkTime",
];

/** Their names in the Hold style submenu, in the same order */
const HOLD_STYLE_NAMES = [
    "default",
    "stand",
    "markTime",
    "highMarkTime",
] as const;

/** A line's order (pathways step 4g) */
const ORDER_GROUP: readonly ActionId[] = [
    "setMarcherOrder",
    "reverseMarcherOrder",
    "clearMarcherOrder",
];

/** What Align and space… stands for in the mouse layout's menu */
const ARRANGE_ACTIONS: readonly ActionId[] = [
    "alignHorizontally",
    "alignVertically",
    "evenlyDistributeHorizontally",
    "evenlyDistributeVertically",
];

/** Where the Select submenu goes among the entries (`selectMenu`) */
const SELECT_MENU = "submenu:select";
/** The mouse layout's entries that go to the toolbar tab with everything of that kind */
const TAB_ENTRIES = {
    "tab:equipment": "equipment",
    "tab:facing": "facing",
    "tab:alignment": "alignment",
} as const satisfies Record<string, MouseToolbarTab>;
type TabEntry = keyof typeof TAB_ENTRIES;
/** The mouse layout's small submenus: a group used now and then, one entry in the menu */
const HOLD_STYLE_MENU = "submenu:holdStyle";
const ORDER_MENU = "submenu:order";
type MenuEntry =
    | ActionId
    | typeof SELECT_MENU
    | typeof HOLD_STYLE_MENU
    | typeof ORDER_MENU
    | TabEntry;
const isTabEntry = (id: MenuEntry): id is TabEntry => id in TAB_ENTRIES;
const isAction = (id: MenuEntry): id is ActionId => !id.includes(":");

const GROUPS: readonly (readonly MenuEntry[])[] = [
    // An item right-clicked: its edit view, its handles and its lock (props epic step 2). A
    // locked one's right-click offers Unlock and Edit alone (`LOCKED_ITEM_MENU`)
    ["editSelectedItem", "resizeSelectedItem", "lockSelectedItem"],
    // #961: a formation copied, and pasted onto the marchers selected
    [
        "copyFormation",
        "pasteFormation",
        "pasteFormationInPlace",
        "pasteMirrored",
    ],
    // The selection's own: Select › (a group at once), and everyone
    [SELECT_MENU, "selectAllMarchers"],
    [
        "shapeGroup",
        "shapeUngroup",
        "shapeEnterBox",
        "shapeSplitHere",
        "shapeSplitFromHere",
        "shapeSplit",
    ],
    PATH,
    PATH_END,
    STATE_GROUP,
    HOLD_STYLE_GROUP,
    ["splitSelectedIntoNewMove", "timelineSplitMoveAtPlayhead"],
    // A line's order (pathways step 4g), shown with two or more selected
    ORDER_GROUP,
    [
        "alignHorizontally",
        "alignVertically",
        "evenlyDistributeHorizontally",
        "evenlyDistributeVertically",
        "swapMarchers",
        "setSelectedMarchersToNextPage",
    ],
    // #824: the field's own lines and settings, from where you're looking at it
    ["fieldEditMode"],
];

/**
 * The mouse layout's menu. What the toolbar has a tab for isn't listed again here: Equipment…,
 * Facing… and Align and space… open the tab, where every choice is in sight at once, with the
 * keyboard in its typed box. Selecting by section, tag or equipment is the who button's. The touch
 * layout keeps `GROUPS`: it has the tabs too, but they open in a panel over the field and it has no
 * who button, so a long press sets the value from its submenu, where the finger is.
 */
const MOUSE_GROUPS: readonly (readonly MenuEntry[])[] = [
    ["editSelectedItem", "resizeSelectedItem", "lockSelectedItem"],
    ["tab:equipment", "tab:facing", "hideFromPlayhead", "showFromPlayhead"],
    [
        "copyFormation",
        "pasteFormation",
        "pasteFormationInPlace",
        "pasteMirrored",
    ],
    ["selectSameSection", "selectSameEquipment", "selectAllMarchers"],
    [
        "shapeGroup",
        "shapeUngroup",
        "shapeEnterBox",
        "shapeSplitHere",
        "shapeSplitFromHere",
        "shapeSplit",
    ],
    PATH,
    PATH_END,
    [...STATE_GROUP, HOLD_STYLE_MENU],
    ["splitSelectedIntoNewMove", "timelineSplitMoveAtPlayhead"],
    [
        "tab:alignment",
        ORDER_MENU,
        "swapMarchers",
        "setSelectedMarchersToNextPage",
    ],
    ["fieldEditMode"],
];

/**
 * In the mouse layout's menu only while they can run, to keep it short: Paste stays, greyed out
 * with its reason, for the other pastes, and Swap is for two marchers
 */
const MOUSE_WHILE_AVAILABLE: ReadonlySet<ActionId> = new Set([
    "pasteFormationInPlace",
    "pasteMirrored",
    "swapMarchers",
]);

/** Where the Equipment entries go among `GROUPS`: after the hold styles */
const EQUIPMENT_AT = GROUPS.indexOf(HOLD_STYLE_GROUP) + 1;

/** A family's submenu: its name, and the actions it lists. */
interface FamilyMenu {
    readonly family: (typeof EQUIPMENT_FAMILY_KEYS)[number];
    readonly keys: readonly EquipmentItemKey[];
    readonly set: readonly ActionId[];
    readonly select: readonly ActionId[];
}

/** The catalog's families, in a fixed order whatever the selection's section (fork #992). */
const FAMILY_MENUS: readonly FamilyMenu[] = EQUIPMENT_FAMILY_KEYS.map(
    (family) => {
        const keys = equipmentCatalog(family).map(
            (v) => itemKeyOf(v.id) as EquipmentItemKey,
        );
        return {
            family,
            keys,
            set: keys.map(equipmentActionOf),
            select: [
                selectFamilyActionOf(family),
                ...keys.map(selectHoldingActionOf),
            ],
        };
    },
);

/** The picked cue's entries (the Equipment lane), shown only while they can run */
const CUE_EDITS: readonly ActionId[] = ["cueAddSelected", "cueRemoveSelected"];

const USUAL = equipmentActionOf("usual");
const NOTHING = equipmentActionOf("none");
const SELECT_NOTHING = selectHoldingActionOf("none");
/** Select entries that Shift (or Add on the touch pill) adds to the selection, as the Select tab does */
const ADDS_TO_SELECTION = (id: ActionId) =>
    id === "selectSameSection" ||
    id === "selectSameEquipment" ||
    id.startsWith("selectHolding");

/** The Select submenu's actions: Same section, Section, Family and Tag's lists, and Holding's */
const SELECT_ACTIONS: readonly ActionId[] = [
    "selectSameSection",
    "selectSameEquipment",
    "selectSection",
    "selectFamily",
    "selectTag",
    ...FAMILY_MENUS.flatMap((m) => m.select),
    SELECT_NOTHING,
];
/**
 * Entries shown greyed out with their reason even with nobody selected: picking a group needs no
 * selection, so they'd otherwise vanish where they're looked for
 */
const SHOWN_WITHOUT_SELECTION: ReadonlySet<ActionId> = new Set(SELECT_ACTIONS);

/** The Facing submenu (fork #993): the four directions, the 45° turns, then Angle… */
const FACING_DIRECTIONS: readonly ActionId[] = [
    "facingFront",
    "facingBack",
    "facingSide1",
    "facingSide2",
];
const FACING_TURNS: readonly ActionId[] = [
    "facingTurnLeft",
    "facingTurnRight",
    "facingAngle",
];

/** Visible (fork #1245): the selection off the field from the playhead, or back on */
const VISIBLE_ACTIONS: readonly ActionId[] = [
    "hideFromPlayhead",
    "showFromPlayhead",
];

/** The Equipment and Facing actions: set what the selection holds or faces. */
const EQUIPMENT_ACTIONS: readonly ActionId[] = [
    USUAL,
    ...FAMILY_MENUS.flatMap((m) => m.set),
    NOTHING,
    ...FACING_DIRECTIONS,
    ...FACING_TURNS,
    ...VISIBLE_ACTIONS,
    ...CUE_EDITS,
];

/** The actions the menu offers. */
export const FIELD_MENU_ACTIONS: readonly ActionId[] = [
    ...GROUPS.flat().filter(isAction),
    ...SELECT_ACTIONS,
    ...EQUIPMENT_ACTIONS,
];

/** What the menu watches for changes: its own actions, and a locked item's (`LOCKED_ITEM_MENU`) */
const SNAPSHOT_ACTIONS: readonly ActionId[] = [
    ...FIELD_MENU_ACTIONS,
    "unlockSelectedItem",
    // the show's flags' entries (fork #985)
    "equipmentShowFlag",
    "selectHoldingShowFlag",
];

/** Holds, shown only in timeline mode (unavailable where they can't run) */
const HOLDS: ReadonlySet<ActionId> = new Set(["timelineHoldFromPrevious"]);

/**
 * Splitting moves (UI-25, UI-27), shown only in timeline mode and only where they're offered at
 * all (not in Basic). Unavailable, each says why beside it, as the timeline's menus do, so a
 * refusal (a line that follows a trail, pathways step 4) is read before it's tried
 */
const MOVES: ReadonlySet<ActionId> = new Set([
    "splitSelectedIntoNewMove",
    "timelineSplitMoveAtPlayhead",
]);

/** A line's order (pathways step 4g): only with a line selected, two or more marchers */
const ORDER: ReadonlySet<ActionId> = new Set(ORDER_GROUP);

/** Shown only while available, as Group is: Hold over the window in Expert with a window (#476) */
const WHILE_AVAILABLE: ReadonlySet<ActionId> = new Set([
    "editSelectedItem",
    "resizeSelectedItem",
    "lockSelectedItem",
    "shapeGroup",
    "shapeUngroup",
    "shapeEnterBox",
    "timelineHoldOverWindow",
]);

/**
 * Entries about the place the menu was opened at (a placed line's Split here, #1336): shown when
 * they can run there, or greyed with why; not at all where they don't apply
 */
const AT_A_PLACE: ReadonlySet<ActionId> = new Set([
    "shapeSplitHere",
    "shapeSplitFromHere",
]);

/**
 * Entries for a menu opened from the keyboard, which points at no place (Split…, #1358): there
 * they stand in for the entries about a place; a right-click offers those instead
 */
const AWAY_FROM_A_PLACE: ReadonlySet<ActionId> = new Set(["shapeSplit"]);

/** Entries about the marcher the menu was opened on: shown only when it was opened on one */
const ON_A_MARCHER: ReadonlySet<ActionId> = new Set(["shapeEnterBox"]);

/** Hold style, shown as a group only while a selected marcher is Held at the playhead */
const HOLD_STYLES: ReadonlySet<ActionId> = new Set(HOLD_STYLE_GROUP);

/** The entries that can show checked: each keeps room for the check, so the words line up */
const CHECKABLE: ReadonlySet<ActionId> = new Set([
    ...STATE_GROUP,
    ...HOLD_STYLE_GROUP,
    USUAL,
    NOTHING,
    ...FAMILY_MENUS.flatMap((m) => m.set),
]);

/** A mode's menu: no wider than its words */
const MODE_CONTENT_CLASS = MENU_CONTENT_CLASS;

/** A mode's entries' icons */
const MODE_ICONS: Partial<Record<ActionId, Icon>> = {
    editPath: PencilSimpleIcon,
    editLine: BezierCurveIcon,
    detachPath: ArrowsSplitIcon,
    detachAllPath: ArrowsSplitIcon,
    rejoinPath: ArrowsMergeIcon,
    adjustResetSpot: ArrowCounterClockwiseIcon,
    refitPath: ArrowsOutLineHorizontalIcon,
    reverseTrail: ArrowsLeftRightIcon,
    removePath: TrashIcon,
    unlockSelectedItem: LockOpenIcon,
    editSelectedItem: PencilSimpleIcon,
};
/** A second line under an entry's name, saying what a weighty one does (its i18n key) */
const NOTES: Partial<Record<ActionId, string>> = {
    detachPath: "pathways.editor.detachNote",
    detachAllPath: "pathways.editor.detachAllNote",
};

/** Entries that delete something: red where highlighted, as a shape handle's Delete */
const DESTRUCTIVE: ReadonlySet<ActionId> = new Set(["removePath"]);

/** The room for a check in front of a checkable entry's words */
const CHECK_SLOT_CLASS = "flex w-[14px] shrink-0 justify-center";

/** Each action's enabled state, live label and reason, as one string, so a change re-renders. */
const handlerSnapshot = () =>
    SNAPSHOT_ACTIONS.map(
        (id) =>
            `${isActionEnabled(id) ? 1 : 0}${isActionChecked(id) ? 1 : 0}${actionLabelNow(id) ?? ""}\t${actionDisabledReason(id) ?? ""}`,
    ).join("\n");

/** Closed, the menu shows nothing, so it reads no handler (a label may run a check) */
const closedSnapshot = () => "";

export default function FieldContextMenu({
    at,
    actions = null,
    marcher = null,
    onClose,
    selectedCount,
    timelineMode,
}: {
    /** Where it opens, in CSS pixels in the field's element; null while closed. */
    at: { x: number; y: number } | null;
    /** The actions it offers instead of the field's own (a mode's, such as a path's), or null */
    actions?: readonly ActionId[] | null;
    /** The marcher it was opened on (a right-click or long press on one), or null. */
    marcher?: number | null;
    onClose: () => void;
    selectedCount: number;
    /** Whether the show's timeline is loaded (the holds need it). */
    timelineMode: boolean;
}) {
    const { t } = useTranslate();
    const touch = useIsTouchMode();
    const recentEquipment = useUiSettingsStore(
        (s) => s.uiSettings.recentEquipment,
    );

    // A finger-only tablet has no keys to press: the caps wait for a hardware keyboard (#880)
    const showHints = useShowShortcutHints();
    const sides = useSideNamesStore();
    const open = at !== null;
    /** Chosen: a cue tab, whose add menu opens once the menu has closed */
    const addAfterClose = useRef(false);
    useSyncExternalStore(
        subscribeToActionHandlers,
        open ? handlerSnapshot : closedSnapshot,
    );
    // The context-menu key and Shift+F10 also fire the browser's own menu
    useEffect(() => {
        if (!open) return;
        const block = (event: Event) => event.preventDefault();
        document.addEventListener("contextmenu", block, true);
        return () => document.removeEventListener("contextmenu", block, true);
    }, [open]);
    // The menu closing takes the entry away without a blur
    useEffect(() => {
        if (!open) return;
        return () =>
            FIELD_MENU_ACTIONS.forEach((id) => previewAction(id, false));
    }, [open]);
    if (!at) return null;

    // The style in effect is checked, so off: the group shows while any of it can run or is
    const holdStyles = HOLD_STYLE_GROUP.some(
        (id) => isActionEnabled(id) || isActionChecked(id),
    );
    const shown = (id: ActionId) =>
        PATH_SET.has(id)
            ? pathShown(id)
            : ON_A_MARCHER.has(id) && marcher === null
              ? false
              : AWAY_FROM_A_PLACE.has(id)
                ? useFieldMenuPointStore.getState().at === null
                : AT_A_PLACE.has(id)
                  ? isActionEnabled(id) ||
                    actionDisabledReason(id) !== undefined
                  : HOLD_STYLES.has(id)
                    ? holdStyles
                    : WHILE_AVAILABLE.has(id)
                      ? isActionEnabled(id)
                      : HOLDS.has(id)
                        ? timelineMode
                        : MOVES.has(id)
                          ? timelineMode && hasActionHandler(id)
                          : ORDER.has(id)
                            ? timelineMode &&
                              selectedCount >= 2 &&
                              hasActionHandler(id)
                            : true;
    // Swap's handler counts the marchers (props aren't swapped), so its own state is the answer
    const enabled = (id: ActionId) => isActionEnabled(id);
    // An entry that can't run and can't say why isn't shown: with nobody selected, that's every
    // selection command (owner rule: no greyed-out entry without a reason)
    const explained = (id: ActionId) =>
        enabled(id) ||
        isActionChecked(id) ||
        ((selectedCount > 0 || SHOWN_WITHOUT_SELECTION.has(id)) &&
            actionDisabledReason(id) !== undefined);
    const entryShown = (id: MenuEntry): boolean => {
        if (isTabEntry(id)) return tabEntryShown(id);
        if (id === HOLD_STYLE_MENU) return holdStyles;
        if (id === ORDER_MENU)
            return ORDER_GROUP.some(
                (order) => shown(order) && explained(order),
            );
        if (id === SELECT_MENU) return true;
        // With a mouse, the who button picks groups with nobody selected, and Hide and Show are
        // for the one of them that changes something
        if (!touch && SHOWN_WITHOUT_SELECTION.has(id) && selectedCount === 0)
            return false;
        if (!touch && MOUSE_WHILE_AVAILABLE.has(id) && !enabled(id))
            return false;
        if (id === "selectSameEquipment" && !timelineMode) return false;
        if (VISIBLE_ACTIONS.includes(id))
            return timelineMode && selectedCount > 0 && enabled(id);
        return shown(id) && explained(id);
    };
    const tabEntryShown = (id: TabEntry) =>
        id === "tab:alignment"
            ? selectedCount >= 2 && ARRANGE_ACTIONS.some(explained)
            : timelineMode &&
              selectedCount > 0 &&
              (id === "tab:equipment"
                  ? [USUAL, NOTHING]
                  : FACING_DIRECTIONS
              ).some(explained);
    const shownGroups = (list: readonly (readonly MenuEntry[])[]) =>
        list
            .map((group) => group.filter(entryShown))
            .filter((group) => group.length > 0);
    // A path's entries show only where they apply, as on a marcher; Detach all and Remove path
    // after a line. A path's menu is only its own: no Equipment
    const modeGroups = actions
        ? [
              actions.filter((id) => !PATH_END_SET.has(id)),
              actions.filter((id) => PATH_END_SET.has(id)),
          ]
              .map((group) =>
                  group.filter((id) => !PATH_SET.has(id) || pathShown(id)),
              )
              .filter((group) => group.length > 0)
        : null;
    const before =
        modeGroups ??
        shownGroups(touch ? GROUPS.slice(0, EQUIPMENT_AT) : MOUSE_GROUPS);
    const after =
        modeGroups || !touch ? [] : shownGroups(GROUPS.slice(EQUIPMENT_AT));
    // Equipment needs a selection and the timeline; the picked cue's entries show while they run
    const equipment = touch && !actions && timelineMode && selectedCount > 0;
    /** A direction's short name in the Facing submenu */
    const facingName = (id: ActionId) =>
        id === "facingSide1"
            ? (sides.side1 ?? t("cues.facing.side1"))
            : id === "facingSide2"
              ? (sides.side2 ?? t("cues.facing.side2"))
              : t(
                    id === "facingBack"
                        ? "cues.facing.back"
                        : "cues.facing.front",
                );
    const cueEdits = equipment ? CUE_EDITS.filter((id) => enabled(id)) : [];
    const recent = recentEquipment
        .filter((key): key is EquipmentItemKey =>
            (EQUIPMENT_ITEM_KEYS as readonly string[]).includes(key),
        )
        .map((key) => ({ id: equipmentActionOf(key), key }));
    /**
     * One entry: checked (in effect), runnable, greyed out with its reason behind a ?, or nothing
     * when it can't run and can't say why (#1039). In a path's menu it has the mode's icon, and a
     * weighty one a note under its name
     */
    const entry = (id: ActionId, keyPrefix = "", shortLabel?: string) => {
        // A path's own entries were picked for where they apply (above)
        if (!actions && !explained(id)) return null;
        const label =
            shortLabel ??
            actionLabelNow(id) ??
            getActionLabel(id, (key, params) => t(key, params as never));
        // Hidden when the action has no key, so it takes no room
        const shortcut = showHints && (
            <span className="ml-auto pl-16 empty:hidden">
                <Shortcut action={id} />
            </span>
        );
        const ModeIcon = actions ? MODE_ICONS[id] : null;
        const note = NOTES[id];
        const testId = `field-menu-${keyPrefix}${id}`;
        if (isActionChecked(id))
            return (
                <DropdownMenu.CheckboxItem
                    key={keyPrefix + id}
                    data-testid={testId}
                    checked
                    disabled
                    className={MENU_ITEM_CLASS}
                >
                    <span className={CHECK_SLOT_CLASS}>
                        <DropdownMenu.ItemIndicator className="flex">
                            <CheckIcon size={14} />
                        </DropdownMenu.ItemIndicator>
                    </span>
                    {label}
                    {shortcut}
                </DropdownMenu.CheckboxItem>
            );
        const run = () =>
            runAction(
                id,
                ON_A_MARCHER.has(id) && marcher !== null
                    ? { marcherId: marcher }
                    : // Shift, or Add on the touch pill, adds the group to the selection
                      ADDS_TO_SELECTION(id)
                      ? { add: pickAdds() }
                      : undefined,
            );
        // Greyed out with a reason: a ? says why, as the timeline's menus do (entries with none aren't shown)
        const reason = enabled(id) ? undefined : actionDisabledReason(id);
        if (reason)
            return (
                <MenuItemWithReason
                    key={keyPrefix + id}
                    testId={testId}
                    reason={reason}
                    reasonTestId={`${testId}-reason`}
                    onSelect={run}
                    className={MENU_ITEM_CLASS}
                >
                    {CHECKABLE.has(id) && <span className={CHECK_SLOT_CLASS} />}
                    {label}
                </MenuItemWithReason>
            );
        return (
            <DropdownMenu.Item
                key={keyPrefix + id}
                data-testid={testId}
                disabled={!enabled(id)}
                {...(ADDS_TO_SELECTION(id) ? addPickProps : {})}
                onSelect={run}
                onFocus={() => previewAction(id, true)}
                onBlur={() => previewAction(id, false)}
                className={clsx(
                    MENU_ITEM_CLASS,
                    actions &&
                        DESTRUCTIVE.has(id) &&
                        "data-[highlighted]:text-red",
                    note && "items-start",
                )}
            >
                {ModeIcon && (
                    <ModeIcon
                        size={14}
                        aria-hidden
                        className={clsx("shrink-0", note && "mt-2")}
                    />
                )}
                {CHECKABLE.has(id) && <span className={CHECK_SLOT_CLASS} />}
                {note ? (
                    <span className="flex flex-col">
                        {label}
                        <span
                            className="text-sub text-text-subtitle"
                            data-testid={`${testId}-note`}
                        >
                            {t(note)}
                        </span>
                    </span>
                ) : (
                    label
                )}
                {shortcut}
            </DropdownMenu.Item>
        );
    };
    // The show's own flags (fork #985), listed with the guard's equipment
    const flags = latestCueCommands()?.show?.flags ?? [];
    /**
     * One of the show's flags, as an entry that hands it to the selection (`equipmentShowFlag`)
     * or selects whoever holds it (`selectHoldingShowFlag`): its picture and name, ticked when
     * the selection already holds it, greyed out with its reason when it can't run.
     */
    const flagEntry = (flag: ShowFlag, select: boolean) => {
        const id: ActionId = select
            ? "selectHoldingShowFlag"
            : "equipmentShowFlag";
        const testId = `field-menu-${select ? "select-" : ""}flag-${flag.id}`;
        const words = (
            <>
                <FlagPicture hash={flag.thumbnail} className="h-16 w-16" />
                <span className="truncate">{flag.name}</span>
            </>
        );
        const holds = !select && latestCueCommands()?.holdsAlready(flag.value);
        if (holds)
            return (
                <DropdownMenu.CheckboxItem
                    key={testId}
                    data-testid={testId}
                    checked
                    disabled
                    className={MENU_ITEM_CLASS}
                >
                    {words}
                    <span className="ml-auto pl-8">
                        <DropdownMenu.ItemIndicator className="flex">
                            <CheckIcon size={14} />
                        </DropdownMenu.ItemIndicator>
                    </span>
                </DropdownMenu.CheckboxItem>
            );
        const run = () =>
            runAction(
                id,
                select
                    ? { value: flag.value, add: pickAdds() }
                    : { value: flag.value },
            );
        const reason = enabled(id) ? undefined : actionDisabledReason(id);
        if (reason)
            return (
                <MenuItemWithReason
                    key={testId}
                    testId={testId}
                    reason={reason}
                    reasonTestId={`${testId}-reason`}
                    onSelect={run}
                    className={MENU_ITEM_CLASS}
                >
                    {words}
                </MenuItemWithReason>
            );
        return (
            <DropdownMenu.Item
                key={testId}
                data-testid={testId}
                {...(select ? addPickProps : {})}
                onSelect={run}
                className={MENU_ITEM_CLASS}
            >
                {words}
            </DropdownMenu.Item>
        );
    };
    /** The Guard submenu's end: the show's flags, then Add flag… (the Assets panel) */
    const showFlagEntries = (select: boolean) => (
        <>
            {flags.length > 0 && (
                <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
            )}
            {flags.map((flag) => flagEntry(flag, select))}
            {!select && (
                <>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    <DropdownMenu.Item
                        data-testid="field-menu-add-flag"
                        onSelect={() => runAction("addFlag")}
                        className={MENU_ITEM_CLASS}
                    >
                        <PlusIcon size={14} aria-hidden />
                        {t("assets.flags.menuAdd")}
                    </DropdownMenu.Item>
                </>
            )}
        </>
    );
    /**
     * Select ›: a group at once. Same section (and same equipment in timeline mode), the Select
     * tab's lists (each mounted only while open), then who holds what at the playhead in timeline
     * mode
     */
    const selectMenu = (
        <SubMenu
            key={SELECT_MENU}
            testId="field-menu-select"
            label={t("field.menu.select")}
            checkSlot={false}
        >
            {entry("selectSameSection")}
            {/* Who holds the same, from one of them (#1382): one level up from Holding › */}
            {timelineMode && entry("selectSameEquipment")}
            <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
            {(["section", "family", "tag"] as const).map((by) => (
                <SubMenu
                    key={by}
                    testId={`field-menu-select-${by}`}
                    label={t(selectByLabelKey(by))}
                    checkSlot={false}
                >
                    <SelectByMenuItems by={by} />
                </SubMenu>
            ))}
            {timelineMode && (
                <>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    <SubMenu
                        testId="field-menu-select-holding"
                        label={t("field.menu.holding")}
                        checkSlot={false}
                    >
                        {FAMILY_MENUS.map((m) => (
                            <SubMenu
                                key={m.family}
                                testId={`field-menu-select-holding-${m.family}`}
                                label={t(`cues.family.${m.family}`)}
                                checkSlot={false}
                            >
                                {entry(m.select[0])}
                                <DropdownMenu.Separator
                                    className={MENU_SEPARATOR_CLASS}
                                />
                                {m.select.slice(1).map((id) => entry(id))}
                                {m.family === "guard" && showFlagEntries(true)}
                            </SubMenu>
                        ))}
                        <DropdownMenu.Separator
                            className={MENU_SEPARATOR_CLASS}
                        />
                        {entry(SELECT_NOTHING)}
                    </SubMenu>
                </>
            )}
        </SubMenu>
    );
    /**
     * Opens the toolbar tab in its mode (a cue tab switches to Animate), with a cue tab's add
     * menu next to open, ready to type in
     */
    const tabEntry = (id: TabEntry) => {
        const tab = TAB_ENTRIES[id];
        return (
            <DropdownMenu.Item
                key={id}
                data-testid={`field-menu-tab-${tab}`}
                onSelect={() => {
                    // A cue tab is Animate's and a placing tab Write's: its mode shows first
                    openToolbarTab(tab);
                    addAfterClose.current = isCueTab(tab);
                }}
                className={MENU_ITEM_CLASS}
            >
                {t(`field.menu.${tab}Tab`)}
            </DropdownMenu.Item>
        );
    };
    const holdStyleMenu = (
        <SubMenu
            key={HOLD_STYLE_MENU}
            testId="field-menu-hold-style"
            label={t("inspector.marcher.timeline.holdStyle.label")}
        >
            {HOLD_STYLE_GROUP.map((id, i) =>
                entry(
                    id,
                    "",
                    t(
                        `inspector.marcher.timeline.holdStyle.${HOLD_STYLE_NAMES[i]!}`,
                    ),
                ),
            )}
        </SubMenu>
    );
    const orderMenu = (
        <SubMenu
            key={ORDER_MENU}
            testId="field-menu-order"
            label={t("field.menu.lineOrder")}
            checkSlot={false}
        >
            {ORDER_GROUP.map((id) => entry(id))}
        </SubMenu>
    );
    const menuEntry = (id: MenuEntry) =>
        isTabEntry(id)
            ? tabEntry(id)
            : id === SELECT_MENU
              ? selectMenu
              : id === HOLD_STYLE_MENU
                ? holdStyleMenu
                : id === ORDER_MENU
                  ? orderMenu
                  : entry(id);
    const separatedGroups = (list: readonly (readonly MenuEntry[])[]) =>
        list.map((group, i) => (
            <Fragment key={group[0]}>
                {i > 0 && (
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                )}
                {group.map(menuEntry)}
            </Fragment>
        ));

    return (
        <DropdownMenu.Root
            open
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <DropdownMenu.Trigger asChild>
                <div
                    data-testid="field-menu-anchor"
                    aria-hidden
                    className="pointer-events-none absolute h-0 w-0"
                    style={{ left: at.x, top: at.y }}
                />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    data-testid="field-menu"
                    // Like a system's context menu, its top corner at the point, slid up or
                    // across to stay on screen, and scrolled when it's taller than the window
                    // (owner, 2026-11-18: below the point a long menu ran off the bottom). In
                    // the touch layout it stands a little clear of the finger (#928)
                    {...POINT_MENU_PLACEMENT}
                    sideOffset={touch ? 12 : POINT_MENU_PLACEMENT.sideOffset}
                    // Focus isn't returned to the anchor, a hidden div: it falls to the page
                    // body. The shortcuts listen on the window, so the field's
                    // keys still work
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        // Now the closed menu no longer holds the focus
                        if (addAfterClose.current)
                            useToolbarTabStore.getState().setAddNext(true);
                        addAfterClose.current = false;
                    }}
                    {...KEEP_MENU_EVENTS}
                    className={
                        actions
                            ? MODE_CONTENT_CLASS
                            : TIMELINE_MENU_CONTENT_CLASS
                    }
                >
                    {/* One Escape closes an open reason tip and the menu together */}
                    <TimelineMenuClose.Provider value={onClose}>
                        {separatedGroups(before)}
                        {equipment && (
                            <>
                                {before.length > 0 && (
                                    <DropdownMenu.Separator
                                        className={MENU_SEPARATOR_CLASS}
                                    />
                                )}
                                <SubMenu
                                    testId="field-menu-equipment"
                                    label={t("field.menu.equipment")}
                                >
                                    {entry(USUAL, "", t("cues.value.usual"))}
                                    {recent.length > 0 && (
                                        <DropdownMenu.Separator
                                            className={MENU_SEPARATOR_CLASS}
                                        />
                                    )}
                                    {recent.map(({ id, key }) =>
                                        entry(
                                            id,
                                            "recent-",
                                            t(`cues.item.${key}`),
                                        ),
                                    )}
                                    <DropdownMenu.Separator
                                        className={MENU_SEPARATOR_CLASS}
                                    />
                                    {FAMILY_MENUS.map((m) => (
                                        <SubMenu
                                            key={m.family}
                                            testId={`field-menu-equipment-${m.family}`}
                                            label={t(`cues.family.${m.family}`)}
                                        >
                                            {m.set.map((id, i) =>
                                                entry(
                                                    id,
                                                    "",
                                                    t(`cues.item.${m.keys[i]}`),
                                                ),
                                            )}
                                            {m.family === "guard" &&
                                                showFlagEntries(false)}
                                        </SubMenu>
                                    ))}
                                    <DropdownMenu.Separator
                                        className={MENU_SEPARATOR_CLASS}
                                    />
                                    {entry(NOTHING, "", t("cues.value.none"))}
                                </SubMenu>
                                <SubMenu
                                    testId="field-menu-facing"
                                    label={t("field.menu.facing")}
                                >
                                    {/* The palette's names without "Facing:" (the sides as the
                                        field names them) */}
                                    {FACING_DIRECTIONS.map((id) =>
                                        entry(id, "", facingName(id)),
                                    )}
                                    <DropdownMenu.Separator
                                        className={MENU_SEPARATOR_CLASS}
                                    />
                                    {entry(
                                        "facingTurnLeft",
                                        "",
                                        t("cues.facing.turnLeft"),
                                    )}
                                    {entry(
                                        "facingTurnRight",
                                        "",
                                        t("cues.facing.turnRight"),
                                    )}
                                    {entry(
                                        "facingAngle",
                                        "",
                                        t("cues.facing.angle"),
                                    )}
                                </SubMenu>
                                {VISIBLE_ACTIONS.map((id) => entry(id))}
                                {cueEdits.map((id) => entry(id))}
                            </>
                        )}
                        {after.length > 0 &&
                            (before.length > 0 || equipment) && (
                                <DropdownMenu.Separator
                                    className={MENU_SEPARATOR_CLASS}
                                />
                            )}
                        {separatedGroups(after)}
                    </TimelineMenuClose.Provider>
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

/** A submenu of the field's menu: an entry that opens `children` beside it. */
function SubMenu({
    testId,
    label,
    checkSlot = true,
    children,
}: {
    testId: string;
    label: string;
    /**
     * Room for a check in front of its name, lining it up with checkable entries beside it.
     * Off where nothing beside it can be checked (Select and its lists)
     */
    checkSlot?: boolean;
    children: React.ReactNode;
}) {
    return (
        <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger
                data-testid={testId}
                {...SUBMENU_TRIGGER_EVENTS}
                className={MENU_ITEM_CLASS}
            >
                {checkSlot && <span className={CHECK_SLOT_CLASS} />}
                {label}
                <CaretRightIcon size={12} className="ml-auto" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                    data-testid={`${testId}-content`}
                    sideOffset={4}
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    {children}
                </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
        </DropdownMenu.Sub>
    );
}

type MenuPoint = { x: number; y: number };
/**
 * Where the menu is open, the marcher it was opened on (null for none, or from the keyboard), and
 * the mode's actions it offers there instead of its own, if any
 */
type OpenFieldMenu = {
    at: MenuPoint;
    marcher: number | null;
    actions: readonly ActionId[] | null;
};

/**
 * Where the field's menu is open, in CSS pixels in the field's element, and
 * how it opens: at a right-click or a long press (the editor's `openMenu`
 * port, with `openAt`, and the marcher under it), or from the keyboard (the `openFieldMenu` action: the
 * context-menu key or Shift+F10, while the field has focus and a selection) at
 * the middle of the selected marchers drawn. `takePress` is the field's: a press on the field
 * while the menu is open closes it and does nothing more.
 */
export function useFieldMenu({
    marchers,
    editor,
    hasSelection,
}: {
    marchers: FieldMarchers;
    editor: FieldEditor;
    hasSelection: boolean;
}) {
    const [open, setOpen] = useState<OpenFieldMenu | null>(null);
    // Whether it's open as last drawn, read by the field's presses
    const shown = useRef(false);
    shown.current = open !== null;
    const openAt = useCallback(
        (
            point: MenuPoint,
            marcher: number | null = null,
            actions?: readonly string[],
            kind: PointerKind = "mouse",
        ) => {
            useFieldMenuPointStore.setState({
                at: elementToField(
                    useFieldViewStore.getState(),
                    point.x,
                    point.y,
                ),
                kind,
            });
            setOpen({
                at: point,
                marcher,
                actions: (actions as readonly ActionId[] | undefined) ?? null,
            });
        },
        [],
    );
    const close = useCallback(() => {
        useFieldMenuPointStore.setState({ at: null });
        setOpen(null);
    }, []);
    // A press on the field while the menu is open only closes it, as a click outside a menu
    // does (#315). The menu closes itself on a mouse's press outside it, but after a finger's
    // it waits for a click, which the field's touch handling stops (#876)
    const takePress = useCallback(() => {
        if (!shown.current) return false;
        useFieldMenuPointStore.setState({ at: null });
        setOpen(null);
        return true;
    }, []);
    useActionHandler(
        "openFieldMenu",
        () => {
            // Not while the open shape is being edited (a selected placed box is its marchers)
            if (editor.blocksFieldMenu()) return;
            const center = selectedCenter(marchers);
            const view = useFieldViewStore.getState();
            // From the keyboard it points at no place on the field
            useFieldMenuPointStore.setState({ at: null });
            setOpen({
                at: center
                    ? fieldToElement(view, center.x, center.y)
                    : { x: view.width / 2, y: view.height / 2 },
                marcher: null,
                actions: null,
            });
        },
        { enabled: hasSelection },
    );
    return {
        at: open?.at ?? null,
        marcher: open?.marcher ?? null,
        actions: open?.actions ?? null,
        openAt,
        close,
        takePress,
    };
}

/** The middle of the selected marchers drawn (hidden ones aren't), in field units; null with none. */
function selectedCenter(marchers: FieldMarchers): MenuPoint | null {
    const { selected, hidden, positions } = marchers;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < selected.length; i++) {
        if (!selected[i] || hidden[i]) continue;
        const x = positions[i * 2];
        const y = positions[i * 2 + 1];
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
    }
    return left === Infinity
        ? null
        : { x: (left + right) / 2, y: (top + bottom) / 2 };
}
