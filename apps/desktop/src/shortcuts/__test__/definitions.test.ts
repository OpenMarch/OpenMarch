import { equipmentCatalog } from "@openmarch/core";
import { offeredValues, valueKey } from "@/cues/libraryCues";
import { describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { getActionLabel } from "../labels";
import en from "../../../i18n/en.json";
import { SAVE_NOW_ACCELERATOR } from "@/global/menuActions";
import { canonicalBinding } from "../bindings";
import {
    ACTIONS,
    ACTION_IDS,
    NUDGE_ACTION_IDS,
    EQUIPMENT_ITEM_KEYS,
    POSITION_VALUE_KEYS,
    POSTURE_VALUE_KEYS,
    positionActionOf,
    postureActionOf,
    type ActionId,
} from "../definitions";

/**
 * The actions with a default shortcut that the command palette leaves out (#411), and why. Every
 * other action with a shortcut is listed (once it has a handler).
 */
const NOT_IN_PALETTE: Partial<Record<ActionId, string>> = {
    holdFasterPlayback: "plays faster only while its key is held",
    holdSlowerPlayback: "plays slower only while its key is held",
    openCommandPalette: "opens the palette itself",
    openCommandBar: "opens the palette itself",
    openFieldMenu:
        "the keyboard's right-click: opens the field's menu at the selection, which the palette would cover",
    shapeBlock: "listed as Shape › Box, which asks the box's numbers",
    shapeCircle: "listed as Shape › Circle, which asks the circle's numbers",
    shapeLine: "listed as Shape › Line, which asks the line's numbers",
    shapeRemoveLastPoint:
        "works only between clicks while drawing a line point by point",
};

function lookup(key: string): unknown {
    return key
        .split(".")
        .reduce<unknown>(
            (node, part) =>
                node && typeof node === "object"
                    ? (node as Record<string, unknown>)[part]
                    : undefined,
            en,
        );
}

describe("ACTIONS", () => {
    it("every binding parses", () => {
        for (const id of ACTION_IDS) {
            for (const binding of ACTIONS[id].defaultBindings) {
                expect(
                    () => canonicalBinding(binding),
                    `${id}: ${binding}`,
                ).not.toThrow();
            }
        }
    });

    it("every label key exists in en.json", () => {
        for (const id of ACTION_IDS) {
            const def = ACTIONS[id];
            for (const key of [
                def.labelKey,
                def.labelSuffixKey,
                "labelItemKey" in def ? def.labelItemKey : undefined,
                def.keywordsKey,
                def.toggleOnKey,
                def.toggleOffKey,
            ]) {
                if (key)
                    expect(typeof lookup(key), `${id}: ${key}`).toBe("string");
            }
        }
    });

    it("has an Equipment action for every catalog item, and only those (#992)", () => {
        const keys = equipmentCatalog().map((v) =>
            v.id.replace("builtin:equipment.", ""),
        );
        expect([...EQUIPMENT_ITEM_KEYS]).toEqual(keys);
        for (const key of keys) {
            const id = `equipment${key[0]!.toUpperCase()}${key.slice(1)}`;
            expect(ACTIONS[id as keyof typeof ACTIONS]?.args).toEqual({
                equipment: key,
            });
        }
    });

    // The lists are written out in definitions.ts, which the main process bundles too: a
    // value added to the cue library fails here until its action is added (UI-36)
    it("has a Position and a Posture action for every library value, and only those", async () => {
        await tolgee.run();
        const t = (key: string, params?: Record<string, unknown>) =>
            tolgee.t(key, params as never);
        // The values offered when adding: the old double toss is read, never added (UI-40)
        const keysOf = (type: "position" | "posture") =>
            offeredValues(type).map((v) => valueKey(v.id));
        expect([...POSITION_VALUE_KEYS]).toEqual(keysOf("position"));
        expect([...POSTURE_VALUE_KEYS]).toEqual(keysOf("posture"));
        const names = en.cues.pose as Record<string, string>;
        for (const key of POSITION_VALUE_KEYS) {
            const action = ACTIONS[positionActionOf(key)];
            expect(action.args).toEqual({ pose: key });
            expect(action.defaultBindings).toEqual([]);
            expect(getActionLabel(positionActionOf(key), t)).toBe(
                `Position: ${names[key]}`,
            );
        }
        for (const key of POSTURE_VALUE_KEYS) {
            expect(ACTIONS[postureActionOf(key)].args).toEqual({ pose: key });
            expect(getActionLabel(postureActionOf(key), t)).toBe(
                `Posture: ${names[key]}`,
            );
        }
        // Each value has a name and typed short forms of its own in the translations
        const words = en.cues.poseWords as Record<string, string>;
        for (const key of [...POSITION_VALUE_KEYS, ...POSTURE_VALUE_KEYS]) {
            expect(names[key], key).toBeTruthy();
            expect(words[key], key).toBeTruthy();
        }
    });

    it("preserves legacy defaults", () => {
        expect(ACTIONS.performUndo.defaultBindings).toEqual([
            "$mod+Z",
            "Control+Z",
        ]);
        expect(ACTIONS.performRedo.defaultBindings).toEqual([
            "$mod+Shift+Z",
            "Control+Shift+Z",
        ]);
        expect(ACTIONS.nextPage.defaultBindings).toEqual(["E"]);
        expect(ACTIONS.playPause.defaultBindings).toEqual(["Space"]);
        expect(ACTIONS.flipVertical.defaultBindings).toEqual(["Alt+Shift+F"]);
        // F for flag; Shift for the smaller step, a subset page (UI-9)
        expect(ACTIONS.timelineCreatePageAtPlayhead.defaultBindings).toEqual([
            "F",
        ]);
        expect(ACTIONS.timelineCreateSubsetAtPlayhead.defaultBindings).toEqual([
            "Shift+F",
        ]);
        // The arrows alone nudge: W, A, S and D sat beside Q and E (pages) and X
        expect(ACTIONS.moveSelectedMarchersUp.defaultBindings).toEqual([
            "ArrowUp",
        ]);
    });

    it("gives the Mac's own keys back and saves on Cmd/Ctrl+S (fork #1491)", () => {
        // K first: tooltips show an action's first key, and ⌘M minimizes on a Mac
        expect(ACTIONS.toggleMetronome.defaultBindings).toEqual([
            "K",
            "Control+M",
        ]);
        // ⌘H hides the app on a Mac
        expect(ACTIONS.timelineHoldFromPrevious.defaultBindings).toEqual([
            "Control+H",
        ]);
        expect(ACTIONS.saveNow.defaultBindings).toEqual(["$mod+S"]);
        expect(ACTIONS.swapMarchers.defaultBindings).toEqual(["$mod+Shift+S"]);
        // File ▸ Save Now shows the same key
        expect(SAVE_NOW_ACCELERATOR).toBe(
            ACTIONS.saveNow.defaultBindings[0].replace("$mod", "CmdOrCtrl"),
        );
    });

    it("lists every action with a default shortcut in the palette, except those that can't work from it (#411)", () => {
        const hidden = ACTION_IDS.filter(
            (id) =>
                ACTIONS[id].defaultBindings.length > 0 &&
                (ACTIONS[id] as { hiddenFromPalette?: boolean })
                    .hiddenFromPalette,
        );
        expect(hidden.sort()).toEqual(
            (Object.keys(NOT_IN_PALETTE) as ActionId[]).sort(),
        );
    });

    it("registers the hold commands next to Clear this page, named from the hold terms", async () => {
        await tolgee.run();
        const t = (key: string, params?: Record<string, unknown>) =>
            tolgee.t(key, params as never);
        expect(getActionLabel("timelineDefineAsShown", t)).toBe(
            "Define as shown",
        );
        expect(getActionLabel("timelineHoldFromPrevious", t)).toBe(
            "Hold from last keyframe",
        );
        const clear = ACTIONS.setSelectedMarchersToPreviousPage;
        for (const id of [
            "timelineDefineAsShown",
            "timelineHoldFromPrevious",
        ] as const) {
            const def = ACTIONS[id] as {
                category: string;
                scope: string;
                hiddenFromPalette?: boolean;
            };
            expect(def).toMatchObject({
                category: clear.category,
                scope: clear.scope,
            });
            expect(def.hiddenFromPalette).toBeUndefined();
        }
        expect(ACTIONS.timelineHoldFromPrevious.defaultBindings).toEqual([
            "Control+H",
        ]);
        expect(ACTIONS.timelineDefineAsShown.defaultBindings).toEqual([]);
        // ⌘H, ⌃H and Ctrl+H are no other action's key; plain H stays the shape editor's hide-marchers
        const keys = ["$mod+H", "Control+H"].map(canonicalBinding);
        expect(
            ACTION_IDS.filter((id) =>
                ACTIONS[id].defaultBindings.some((b) =>
                    keys.includes(canonicalBinding(b)),
                ),
            ),
        ).toEqual(["timelineHoldFromPrevious"]);
        expect(ACTIONS.shapeHideMarchers.defaultBindings).toEqual(["H"]);
    });

    it("generates 24 nudge actions", () => {
        expect(NUDGE_ACTION_IDS).toHaveLength(24);
        expect(ACTIONS.moveSelectedMarchersLeftFine.args).toEqual({
            direction: "left",
            step: "quarter",
            snap: false,
        });
    });
});
