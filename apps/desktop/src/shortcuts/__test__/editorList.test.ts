// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ACTION_IDS, getActionDefinition, type ActionId } from "../definitions";
import {
    familyOf,
    foldFamilies,
    foldedFamilyOf,
    ROW_FAMILIES,
    rowsChanged,
    rowsOnKey,
    type ListItem,
} from "../editorList";
import { getDisplayBindings, type ShortcutOverrides } from "../keymap";
import { searchItems } from "../search";

interface Row {
    id: ActionId;
    bindings: string[];
}

/** Every action's row as Settings › Shortcuts builds it, on a Mac unless told otherwise */
function rowsFor(overrides: ShortcutOverrides = {}, isMac = true): Row[] {
    return ACTION_IDS.map((id) => ({
        id,
        bindings: getDisplayBindings(id, overrides, isMac),
    }));
}

const ids = (rows: readonly Row[]) => rows.map((row) => row.id);

function familyItem(items: readonly ListItem<Row>[], id: string) {
    const item = items.find(
        (item) => item.kind === "family" && item.family.id === id,
    );
    if (item?.kind !== "family") throw new Error(`No folded family "${id}"`);
    return item;
}

const outside = (items: readonly ListItem<Row>[]) =>
    items.flatMap((item) => (item.kind === "row" ? [item.row.id] : []));

describe("rowsChanged", () => {
    it("lists nothing until the user changes a shortcut", () => {
        expect(rowsChanged(rowsFor(), {})).toEqual([]);
    });

    it("lists only the rows with a user override, in their order", () => {
        const overrides: ShortcutOverrides = {
            equipmentRifle: ["R"],
            // Every key removed is a change too
            nextPage: [],
        };
        expect(ids(rowsChanged(rowsFor(overrides), overrides))).toEqual([
            "nextPage",
            "equipmentRifle",
        ]);
    });
});

describe("rowsOnKey", () => {
    it("lists every action on the key, whatever its scope", () => {
        const found = ids(rowsOnKey(rowsFor(), "ArrowUp", true));
        expect(found).toContain("moveSelectedMarchersUp");
        // The Edit field mode's arrow: another scope, the same key
        expect(found).toContain("fieldEditNudgeUp");
        expect(
            new Set(found.map((id) => getActionDefinition(id).scope)).size,
        ).toBeGreaterThan(1);
        // Not the same arrow with a modifier
        expect(found).not.toContain("moveSelectedMarchersUpFree");
        expect(found).not.toContain("moveSelectedMarchersDown");
    });

    it("matches a key with its modifiers exactly", () => {
        expect(ids(rowsOnKey(rowsFor(), "Alt+ArrowLeft", true))).toEqual(
            expect.arrayContaining([
                "moveSelectedMarchersLeftFree",
                "cueMoveEarlier",
            ]),
        );
    });

    it("takes $mod as the platform's key", () => {
        // Off a Mac, Ctrl is $mod: the recorder gives "$mod+Z", and "Control+Z" is the same key
        expect(ids(rowsOnKey(rowsFor({}, false), "Control+Z", false))).toEqual(
            ids(rowsOnKey(rowsFor({}, false), "$mod+Z", false)),
        );
        expect(ids(rowsOnKey(rowsFor({}, false), "$mod+Z", false))).not.toEqual(
            [],
        );
    });

    it("follows the user's keys, not the defaults", () => {
        const overrides: ShortcutOverrides = { equipmentRifle: ["ArrowUp"] };
        const found = ids(rowsOnKey(rowsFor(overrides), "ArrowUp", true));
        expect(found).toContain("equipmentRifle");
    });

    it("finds nothing on a key nothing uses", () => {
        expect(rowsOnKey(rowsFor(), "$mod+Alt+Shift+F12", true)).toEqual([]);
    });
});

describe("row families", () => {
    it("has the 20 extra nudge sizes, the equipment rows and the who-holds rows", () => {
        const members = (id: string) =>
            ROW_FAMILIES.find((family) => family.id === id)!.members;
        expect(members("nudgeSizes")).toHaveLength(20);
        expect(members("nudgeSizes")).not.toContain("moveSelectedMarchersUp");
        expect(members("nudgeSizes")).toContain("moveSelectedMarchersUpFine");
        expect(members("setEquipment")).toContain("equipmentRifle");
        expect(members("setEquipment")).toContain("equipmentNone");
        // The Equipment icons choices are settings of the field, not equipment to hold
        expect(members("setEquipment")).not.toContain("equipmentIconsOff");
        expect(members("setPosition")).toContain("positionRifleToss");
        expect(members("setPosition")).toContain("positionHornUp");
        expect(members("selectHolding")).toContain("selectHoldingRifle");
    });

    it("keeps each family in one category, and no action in two families", () => {
        const seen = new Set<ActionId>();
        for (const family of ROW_FAMILIES) {
            expect(
                new Set(
                    family.members.map(
                        (id) => getActionDefinition(id).category,
                    ),
                ).size,
            ).toBe(1);
            for (const id of family.members) {
                expect(seen.has(id)).toBe(false);
                seen.add(id);
            }
        }
    });

    it("takes the equipment rows from the catalog: every Equipment, Position, Lower body and Select-holding action, and no other", () => {
        const members = new Set(
            ROW_FAMILIES.flatMap((family) =>
                family.id === "nudgeSizes" ? [] : family.members,
            ),
        );
        const generated = ACTION_IDS.filter(
            (id) =>
                id.startsWith("selectHolding") ||
                /^position[A-Z]/.test(id) ||
                /^lowerBody[A-Z]/.test(id) ||
                (id.startsWith("equipment") &&
                    getActionDefinition(id).category === "batchEdit"),
        );
        expect([...members].sort()).toEqual([...generated].sort());
    });

    it("says which family a row is folded inside, if any", () => {
        const row = (id: ActionId, overrides: ShortcutOverrides = {}) => ({
            id,
            bindings: getDisplayBindings(id, overrides, true),
        });
        expect(foldedFamilyOf(row("equipmentRifle"), {})?.id).toBe(
            "setEquipment",
        );
        const bound: ShortcutOverrides = { equipmentRifle: ["R"] };
        expect(
            foldedFamilyOf(row("equipmentRifle", bound), bound),
        ).toBeUndefined();
        expect(
            foldedFamilyOf(row("moveSelectedMarchersUp"), {}),
        ).toBeUndefined();
    });

    it("names an action's family", () => {
        expect(familyOf("equipmentRifle")?.id).toBe("setEquipment");
        expect(familyOf("moveSelectedMarchersUp")).toBeUndefined();
    });
});

describe("foldFamilies", () => {
    it("folds the nudge sizes and the equipment rows by default", () => {
        const items = foldFamilies(rowsFor(), {});
        expect(familyItem(items, "nudgeSizes").rows).toHaveLength(20);
        const equipment = familyItem(items, "setEquipment");
        expect(equipment.rows).toHaveLength(equipment.family.members.length);
        expect(ids(equipment.rows)).toContain("equipmentRifle");
        expect(outside(items)).not.toContain("equipmentRifle");
        expect(outside(items)).not.toContain("positionRifleToss");
        expect(outside(items)).not.toContain("moveSelectedMarchersUpFine");
        // The plain arrows aren't in the family
        expect(outside(items)).toContain("moveSelectedMarchersUp");
    });

    it("keeps every row: folded or outside, never dropped or doubled", () => {
        const items = foldFamilies(rowsFor(), {});
        const all = items.flatMap((item) =>
            item.kind === "row" ? [item.row.id] : ids(item.rows),
        );
        expect([...all].sort()).toEqual([...ACTION_IDS].sort());
    });

    it("keeps a member the user gave a key outside its group", () => {
        const overrides: ShortcutOverrides = { equipmentRifle: ["R"] };
        const items = foldFamilies(rowsFor(overrides), overrides);
        expect(outside(items)).toContain("equipmentRifle");
        const equipment = familyItem(items, "setEquipment");
        expect(ids(equipment.rows)).not.toContain("equipmentRifle");
        expect(equipment.rows).toHaveLength(
            equipment.family.members.length - 1,
        );
    });

    it("keeps a member with a default key outside, in a family that ships without keys", () => {
        const family = {
            id: "setEquipment",
            labelKey: "settings.shortcuts.family.setEquipment",
            members: ["facingFront", "facingAngle"],
            foldsDefaultKeys: false,
        } as const;
        const rows = rowsFor().filter((row) =>
            (family.members as readonly ActionId[]).includes(row.id),
        );
        const items = foldFamilies(rows, {}, [family]);
        // Facing front ships with Alt+0; Facing angle has no key
        expect(outside(items)).toEqual(["facingFront"]);
        expect(ids(familyItem(items, "setEquipment").rows)).toEqual([
            "facingAngle",
        ]);
    });

    it("folds a nudge size on its default keys, and keeps one the user changed outside", () => {
        const overrides: ShortcutOverrides = {
            moveSelectedMarchersUpFine: ["Shift+ArrowUp"],
            // All keys removed: still the user's change, shown so it can be reset
            moveSelectedMarchersDownTenth: [],
        };
        const items = foldFamilies(rowsFor(overrides), overrides);
        expect(outside(items)).toEqual(
            expect.arrayContaining([
                "moveSelectedMarchersUpFine",
                "moveSelectedMarchersDownTenth",
            ]),
        );
        expect(familyItem(items, "nudgeSizes").rows).toHaveLength(18);
    });

    it("puts a group after the rows around its members, which keep their order", () => {
        const movement = rowsFor().filter(
            (row) => getActionDefinition(row.id).category === "movement",
        );
        const items = foldFamilies(movement, {});
        const nudges = items.findIndex((item) => item.kind === "family");
        const right = items.findIndex(
            (item) =>
                item.kind === "row" &&
                item.row.id === "moveSelectedMarchersRight",
        );
        expect(nudges).toBeGreaterThan(right);
        expect(outside(items).slice(0, 4)).toEqual([
            "moveSelectedMarchersUp",
            "moveSelectedMarchersDown",
            "moveSelectedMarchersLeft",
            "moveSelectedMarchersRight",
        ]);
    });

    it("leaves out a group with nothing left to fold", () => {
        const members = ROW_FAMILIES.find(
            (family) => family.id === "setEquipment",
        )!.members;
        const overrides = Object.fromEntries(
            members.map((id, i) => [id, [`$mod+Alt+Shift+F${i + 1}`]]),
        ) as ShortcutOverrides;
        const items = foldFamilies(rowsFor(overrides), overrides);
        expect(
            items.some(
                (item) =>
                    item.kind === "family" && item.family.id === "setEquipment",
            ),
        ).toBe(false);
        expect(outside(items)).toEqual(expect.arrayContaining([...members]));
    });

    it("a search reaches rows inside a folded group", () => {
        const rows = rowsFor().map((row) => ({
            ...row,
            label: row.id === "equipmentRifle" ? "Equipment: Rifle" : row.id,
        }));
        // The folded list has no rifle row outside its group…
        expect(outside(foldFamilies(rows, {}))).not.toContain("equipmentRifle");
        // …and a search runs over every row, before any folding
        expect(ids(searchItems(rows, "rifle", (row) => [row.label]))).toContain(
            "equipmentRifle",
        );
    });
});
