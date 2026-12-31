/**
 * What Settings › Shortcuts lists (#1495): the rows the user changed, the rows on a pressed key,
 * and the families of near-copy rows it folds into one row each. Pure functions over the rows, so
 * the page only draws what they return.
 */
import { platformBinding } from "./bindings";
import {
    EQUIPMENT_FAMILY_KEYS,
    EQUIPMENT_ITEM_KEYS,
    NUDGE_ACTION_IDS,
    LOWER_BODY_KEYS,
    POSITION_KEYS,
    equipmentActionOf,
    getActionDefinition,
    lowerBodyActionOf,
    positionActionOf,
    selectFamilyActionOf,
    selectHoldingActionOf,
    type ActionId,
} from "./definitions";
import type { ShortcutOverrides } from "./keymap";

/** What these functions read of a row; the page's rows carry more (label, note, shown keys) */
export interface EditorRow {
    id: ActionId;
    /** The action's keys as the user has them (`getDisplayBindings`) */
    bindings: readonly string[];
}

/** The rows with a user override: what the Changed filter lists */
export function rowsChanged<R extends EditorRow>(
    rows: readonly R[],
    overrides: ShortcutOverrides,
): R[] {
    return rows.filter((row) => overrides[row.id] !== undefined);
}

/**
 * The rows bound to `binding`, a key as the recorder gives it (`bindingFromEvent`), in any scope:
 * the plain ↑ lists the marchers' nudge and the Edit field mode's line nudge alike
 */
export function rowsOnKey<R extends EditorRow>(
    rows: readonly R[],
    binding: string,
    isMac: boolean,
): R[] {
    const target = platformBinding(binding, isMac);
    return rows.filter((row) =>
        row.bindings.some((b) => platformBinding(b, isMac) === target),
    );
}

export type RowFamilyId =
    | "nudgeSizes"
    | "setEquipment"
    | "setPosition"
    | "setLowerBody"
    | "selectHolding";

/** A family of generated, near-copy rows that the list folds into one row */
export interface RowFamily {
    id: RowFamilyId;
    /** i18n key of the folded row's name, with `{count}` rows inside */
    labelKey: string;
    members: readonly ActionId[];
    /**
     * Whether members on their default keys fold too. The nudge sizes all ship with keys (⌥↑,
     * ⇧↑, …), so they fold until the user changes one; a family that ships without keys folds
     * only its members with no key.
     */
    foldsDefaultKeys: boolean;
}

export const ROW_FAMILIES: readonly RowFamily[] = [
    {
        id: "nudgeSizes",
        labelKey: "settings.shortcuts.family.nudgeSizes",
        // Every nudge but the four plain arrows: the sizes are the ones with a suffix
        members: NUDGE_ACTION_IDS.filter(
            (id) => getActionDefinition(id).labelSuffixKey !== undefined,
        ),
        foldsDefaultKeys: true,
    },
    {
        id: "setEquipment",
        labelKey: "settings.shortcuts.family.setEquipment",
        // The field menu's Equipment submenu, choice by choice: "Equipment: Rifle" and the rest
        // of the catalog, and its three other choices (their own instrument, nothing, one of the
        // show's flags), which are the same kind of row and would be strays left outside
        members: [
            equipmentActionOf("usual"),
            equipmentActionOf("none"),
            "equipmentShowFlag",
            ...EQUIPMENT_ITEM_KEYS.map(equipmentActionOf),
        ],
        foldsDefaultKeys: false,
    },
    {
        id: "setPosition",
        labelKey: "settings.shortcuts.family.setPosition",
        // The field menu's Position submenu: "Position: Rifle toss" and every other value
        members: POSITION_KEYS.map(positionActionOf),
        foldsDefaultKeys: false,
    },
    {
        id: "setLowerBody",
        labelKey: "settings.shortcuts.family.setLowerBody",
        // The field menu's Lower body submenu: "Lower body: Lunge left" and every other shape
        members: LOWER_BODY_KEYS.map(lowerBodyActionOf),
        foldsDefaultKeys: false,
    },
    {
        id: "selectHolding",
        labelKey: "settings.shortcuts.family.selectHolding",
        // "Select rifles" and the rest: the same catalog under Selection, with its empty hands,
        // show's flags and whole-family choices ("Select all brass")
        members: [
            selectHoldingActionOf("none"),
            "selectHoldingShowFlag",
            ...EQUIPMENT_ITEM_KEYS.map(selectHoldingActionOf),
            ...EQUIPMENT_FAMILY_KEYS.map(selectFamilyActionOf),
        ],
        foldsDefaultKeys: false,
    },
];

/** Each list of families' members by action, built once per list */
const FAMILY_INDEXES = new WeakMap<
    readonly RowFamily[],
    ReadonlyMap<ActionId, RowFamily>
>();

function familyIndex(
    families: readonly RowFamily[],
): ReadonlyMap<ActionId, RowFamily> {
    let index = FAMILY_INDEXES.get(families);
    if (!index) {
        const built = new Map<ActionId, RowFamily>();
        for (const family of families)
            for (const id of family.members)
                if (!built.has(id)) built.set(id, family);
        index = built;
        FAMILY_INDEXES.set(families, index);
    }
    return index;
}

export function familyOf(
    id: ActionId,
    families: readonly RowFamily[] = ROW_FAMILIES,
): RowFamily | undefined {
    return familyIndex(families).get(id);
}

/** One entry of the folded list: a row on its own, or a family's folded rows */
export type ListItem<R extends EditorRow> =
    | { kind: "row"; row: R }
    | { kind: "family"; family: RowFamily; rows: R[] };

/**
 * The family `row` sits folded inside, in the unfiltered list. Undefined for a row with no family,
 * and for a member that stays outside its group, out in the list.
 */
export function foldedFamilyOf(
    row: EditorRow,
    overrides: ShortcutOverrides,
    families: readonly RowFamily[] = ROW_FAMILIES,
): RowFamily | undefined {
    const family = familyOf(row.id, families);
    // A row the user changed stays in sight, even with every key removed, so it can be reset
    if (!family || overrides[row.id] !== undefined) return undefined;
    return family.foldsDefaultKeys || row.bindings.length === 0
        ? family
        : undefined;
}

/**
 * `rows` with each family's members folded into one entry, placed where its last folded member
 * was. A member with a key to show (the user's, or a default one in a family that ships without
 * keys) stays outside, in its own place. A family with nothing to fold has no entry.
 *
 * Fold only the unfiltered list: a search or a key search lists its matches as plain rows, so it
 * reaches the rows inside a group.
 */
export function foldFamilies<R extends EditorRow>(
    rows: readonly R[],
    overrides: ShortcutOverrides,
    families: readonly RowFamily[] = ROW_FAMILIES,
): ListItem<R>[] {
    const items: ListItem<R>[] = [];
    const groups = new Map<RowFamilyId, { kind: "family"; rows: R[] }>();
    for (const row of rows) {
        const family = foldedFamilyOf(row, overrides, families);
        if (!family) {
            items.push({ kind: "row", row });
            continue;
        }
        const group = groups.get(family.id);
        if (group) {
            // Move the group down to its latest member, so it follows the rows around them
            items.splice(items.indexOf(group as ListItem<R>), 1);
            group.rows.push(row);
            items.push(group as ListItem<R>);
            continue;
        }
        const created: ListItem<R> = { kind: "family", family, rows: [row] };
        groups.set(family.id, created);
        items.push(created);
    }
    return items;
}
