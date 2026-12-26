// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../../i18n/en.json";
import {
    ACTION_IDS,
    getActionDefinition,
    isActionId,
    type ActionId,
} from "../definitions";
import { buildKeymap } from "../keymap";
import { getActionLabel } from "../labels";
import { getActionPaletteItems } from "../palette/actionSource";
import { registerActionHandler } from "../registry";

/** Looks a key up in en.json and fills its `{arguments}`, as the app's `t` does in English */
const t = (key: string, params?: Record<string, string | number>): string => {
    const value = key
        .split(".")
        .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)?.[part],
            en,
        );
    if (typeof value !== "string") return key;
    return value.replace(/\{(\w+)\}/g, (_, name: string) =>
        String(params?.[name] ?? `{${name}}`),
    );
};

/** #1500, part 1: the buttons that became commands, and the name the palette gives each */
const BUTTON_COMMANDS: Partial<Record<ActionId, string>> = {
    fieldZoomIn: "Zoom the field in",
    fieldZoomOut: "Zoom the field out",
    fieldZoomReset: "Reset field zoom and center",
    toggleInspector: "Show or hide inspector",
    sidebarMarchers: "Marchers panel",
    sidebarMetronome: "Metronome panel",
    sidebarAppearance: "Appearance panel",
    sidebarProps: "Props panel",
    sidebarShowSettings: "Show settings panel",
    toolbarTabFile: "File tab",
    toolbarTabAlignment: "Alignment tab",
    toolbarTabShapes: "Shapes tab",
    toolbarTabPaths: "Paths tab",
    toolbarTabSelect: "Select tab",
};
const ids = Object.keys(BUTTON_COMMANDS) as ActionId[];

describe("buttons registered as commands (#1500, part 1)", () => {
    const offs: Array<() => void> = [];
    afterEach(() => offs.splice(0).forEach((off) => off()));

    it("lists Zoom in before Zoom out, as the timeline's zoom does", () => {
        const order = (a: ActionId, b: ActionId) =>
            ACTION_IDS.indexOf(a) < ACTION_IDS.indexOf(b);
        expect(order("fieldZoomIn", "fieldZoomOut")).toBe(true);
        expect(order("fieldZoomOut", "fieldZoomReset")).toBe(true);
        expect(order("timelineZoomIn", "timelineZoomOut")).toBe(true);
    });

    it.each(ids)("%s is an action with no default key", (id) => {
        expect(isActionId(id)).toBe(true);
        expect(getActionDefinition(id).defaultBindings).toEqual([]);
        // No key reaches it until the user gives it one
        expect(
            buildKeymap({}, undefined, true).filter((entry) => entry.id === id),
        ).toEqual([]);
    });

    it.each(ids)("%s is named for its button", (id) => {
        expect(getActionLabel(id, t)).toBe(BUTTON_COMMANDS[id]);
    });

    it("names the inspector command by what it would do, from the tab's own words", () => {
        const def = getActionDefinition("toggleInspector");
        expect(t(def.toggleOnKey!)).toBe("Show inspector");
        expect(t(def.toggleOffKey!)).toBe("Hide inspector");
    });

    it("lists each in the command palette once it has a handler, and can run it", () => {
        const none = getActionPaletteItems({ t }, {}).map((i) => i.id);
        for (const id of ids) expect(none).not.toContain(`action:${id}`);

        for (const id of ids)
            offs.push(
                registerActionHandler(id, {
                    run: vi.fn(),
                    isEnabled: () => true,
                }),
            );
        const items = getActionPaletteItems({ t }, {});
        for (const id of ids) {
            const item = items.find((i) => i.id === `action:${id}`);
            expect(item?.label, id).toBe(BUTTON_COMMANDS[id]);
            expect(item?.disabled, id).toBe(false);
            expect(item?.shortcut, id).toBeUndefined();
        }
    });

    it("shows the key the user gives one", () => {
        offs.push(
            registerActionHandler("fieldZoomIn", {
                run: vi.fn(),
                isEnabled: () => true,
            }),
        );
        const item = getActionPaletteItems(
            { t },
            { fieldZoomIn: ["Alt+Shift+I"] },
        ).find((i) => i.id === "action:fieldZoomIn");
        expect(item?.shortcut?.length).toBeGreaterThan(0);
    });

    it("the toolbar tab commands say which tab", () => {
        expect(
            ids
                .filter((id) => id.startsWith("toolbarTab"))
                .map((id) => getActionDefinition(id).args?.tab),
        ).toEqual(["file", "alignment", "shapes", "paths", "select"]);
    });
});

describe("the dead MusicXML import action (#1500)", () => {
    it("is gone, with its label", () => {
        expect(ACTION_IDS).not.toContain("launchImportMusicXmlFileDialogue");
        expect(
            (en.actions.file as Record<string, string>).importMusicXml,
        ).toBeUndefined();
    });
});
