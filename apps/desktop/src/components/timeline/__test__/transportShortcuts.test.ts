import { describe, expect, it } from "vitest";
import { TRANSPORT_SHORTCUTS } from "../TimelinePrimitives";
import { formatBindingKeys } from "@/shortcuts/bindings";
import {
    ACTIONS,
    getActionDefinition,
    type ActionId,
} from "@/shortcuts/definitions";
import {
    EXPORT_MENU_ACTION,
    HELP_MENU_ACTIONS,
    PLAYBACK_MENU_ACTIONS,
    SHOW_ON_FIELD_MENU_ACTIONS,
    VIEW_MENU_ACTIONS,
    isMenuAction,
    parseMenuChecked,
} from "@/global/menuActions";
import { shortcutGroups } from "@/components/ShortcutsDialog";

/** An action's first default binding as the tooltips write it, e.g. "Shift + Space" */
const shown = (id: ActionId) =>
    formatBindingKeys(getActionDefinition(id).defaultBindings[0]!, false).join(
        " + ",
    );

/**
 * The transport tooltips show the same shortcuts as the actions' default bindings (UI-17).
 * `TimelinePrimitives` doesn't import the shortcut registry; this test is the link.
 */
describe("transport shortcuts (UI-17)", () => {
    it("matches the registered playback and page shortcuts", () => {
        expect(TRANSPORT_SHORTCUTS).toEqual({
            previousPage: "Q",
            nextPage: "E",
            firstPage: "Alt + Q",
            lastPage: "Alt + E",
            previousBeat: "Shift + Q",
            nextBeat: "Shift + E",
            play: "Space",
            playPage: "Shift + Space",
            playOn: "Alt + Space",
            loop: "C",
            fit: "Shift + Z",
        });
        expect(TRANSPORT_SHORTCUTS.playOn).toBe(shown("playOn"));
        expect(TRANSPORT_SHORTCUTS.playPage).toBe(shown("playPage"));
        expect(TRANSPORT_SHORTCUTS.play).toBe(shown("playPause"));
        expect(TRANSPORT_SHORTCUTS.previousPage).toBe(shown("previousPage"));
        expect(TRANSPORT_SHORTCUTS.nextPage).toBe(shown("nextPage"));
        expect(TRANSPORT_SHORTCUTS.loop).toBe(shown("toggleLoop"));
        expect(TRANSPORT_SHORTCUTS.firstPage).toBe(shown("firstPage"));
        expect(TRANSPORT_SHORTCUTS.lastPage).toBe(shown("lastPage"));
        expect(TRANSPORT_SHORTCUTS.previousBeat).toBe(shown("previousBeat"));
        expect(TRANSPORT_SHORTCUTS.nextBeat).toBe(shown("nextBeat"));
        expect(TRANSPORT_SHORTCUTS.fit).toBe(shown("timelineFit"));
    });
});

describe("app menu actions (docs/adr/0003-menu-actions-ipc.md)", () => {
    const items = [
        ...PLAYBACK_MENU_ACTIONS,
        ...VIEW_MENU_ACTIONS,
        ...HELP_MENU_ACTIONS,
        EXPORT_MENU_ACTION,
    ];

    it("lists Play, Play from Playhead / Pause and Loop (Play On and Loop Expert only), plus the shortcuts list (UI-17)", () => {
        expect(PLAYBACK_MENU_ACTIONS).toEqual([
            {
                action: "playPause",
                labelKey: "menu.playback.playPause",
                accelerator: "Space",
            },
            {
                action: "playPage",
                labelKey: "menu.playback.playPage",
                accelerator: "Shift+Space",
            },
            {
                action: "playOn",
                labelKey: "menu.playback.playOn",
                accelerator: "Alt+Space",
                expertOnly: true,
            },
            {
                action: "toggleLoop",
                labelKey: "menu.playback.toggleLoop",
                accelerator: "C",
                expertOnly: true,
            },
        ]);
        expect(HELP_MENU_ACTIONS).toEqual([
            {
                action: "openHelp",
                labelKey: "menu.help.openHelp",
                accelerator: "F1",
            },
            {
                action: "showShortcuts",
                labelKey: "menu.help.showShortcuts",
                accelerator: "Shift+/",
            },
            { action: "reportFeedback", labelKey: "menu.help.reportFeedback" },
            { action: "viewMyReports", labelKey: "menu.help.viewMyReports" },
        ]);
    });

    it("names actions and shows their default shortcuts", () => {
        for (const item of items) {
            expect(item.action in ACTIONS, item.action).toBe(true);
            const [binding] = getActionDefinition(
                item.action as ActionId,
            ).defaultBindings;
            // Actions without a default shortcut show none in the menu
            if (binding === undefined) {
                expect(item.accelerator, item.action).toBeUndefined();
                continue;
            }
            // Electron's accelerators name the slash "/"; the bindings name it by key code
            expect(item.accelerator, item.action).toBe(
                binding!.replace("Slash", "/"),
            );
        }
    });

    it("lets the renderer run only those", () => {
        for (const item of items) expect(isMenuAction(item.action)).toBe(true);
        expect(isMenuAction("deleteAllMarchers")).toBe(false);
        expect(isMenuAction(undefined)).toBe(false);
    });

    it("ticks Line order under View › Show on field, like the panel's row (#1104)", () => {
        expect(SHOW_ON_FIELD_MENU_ACTIONS.map((item) => item.action)).toContain(
            "toggleMarcherOrder",
        );
        expect(isMenuAction("toggleMarcherOrder")).toBe(true);
        expect(
            parseMenuChecked({ toggleMarcherOrder: true }).toggleMarcherOrder,
        ).toBe(true);
    });

    it("ticks Hidden under View › Show on field, like the panel's row (fork #1245)", () => {
        expect(SHOW_ON_FIELD_MENU_ACTIONS.map((item) => item.action)).toContain(
            "toggleHiddenOnField",
        );
        expect(isMenuAction("toggleHiddenOnField")).toBe(true);
    });
});

describe("the shortcuts list (UI-17 follow-up)", () => {
    it("lists the drag keys for shapes and marchers: Shift (fine), Mod (constrain), Alt (from center) (#453)", () => {
        const shapeKeys = (isMac: boolean) =>
            shortcutGroups((key) => key, {}, isMac)
                .find((g) => g.title === "Shapes")!
                .rows.map((row) => row.keys);
        // Bindings, so the shortcut shows ⌘ on a Mac and Ctrl elsewhere
        for (const isMac of [false, true]) {
            expect(shapeKeys(isMac)).toEqual(
                expect.arrayContaining([
                    "Shift + Drag",
                    "Mod + Drag",
                    "Alt + Drag",
                ]),
            );
        }
        const movement = shortcutGroups((key) => key, {}, false)
            .find((g) => g.title === "Move marchers")!
            .rows.map((row) => row.keys);
        expect(movement).toEqual(
            expect.arrayContaining(["Shift + Drag", "Mod + Drag"]),
        );
    });

    it("shows the nudge row with the user's own keys, every key of each direction (#1422, #1493)", () => {
        const nudge = (overrides: Parameters<typeof shortcutGroups>[1]) =>
            shortcutGroups((key) => key, overrides, false)
                .find((g) => g.title === "Move marchers")!
                .rows.find((row) => row.label === "Nudge the selected marchers")
                ?.keys;
        expect(nudge({})).toBe("ArrowUp / ArrowDown / ArrowLeft / ArrowRight");
        // W bound first: the row shows it
        expect(
            nudge({
                moveSelectedMarchersUp: ["W"],
                moveSelectedMarchersLeft: ["A", "ArrowLeft"],
            }),
        ).toBe("W / ArrowDown / A / ArrowLeft / ArrowRight");
        // Added after the arrow, the arrow comes first
        expect(nudge({ moveSelectedMarchersUp: ["ArrowUp", "W"] })).toBe(
            "ArrowUp / W / ArrowDown / ArrowLeft / ArrowRight",
        );
        // A direction with no key is left out; with none at all, so is the row
        expect(nudge({ moveSelectedMarchersDown: [] })).toBe(
            "ArrowUp / ArrowLeft / ArrowRight",
        );
        expect(
            nudge({
                moveSelectedMarchersUp: [],
                moveSelectedMarchersDown: [],
                moveSelectedMarchersLeft: [],
                moveSelectedMarchersRight: [],
            }),
        ).toBeUndefined();
    });

    it("lists every key of an action, not just its first (#1061, #1493)", () => {
        const keysOf = (label: string, isMac: boolean) =>
            shortcutGroups((key) => key, {}, isMac)
                .flatMap((g) => g.rows)
                .find((row) => row.label === label)?.keys;
        // Home and End go to the start and the end, as Alt+Q and Alt+E do
        expect(keysOf("actions.navigation.firstPage", false)).toBe(
            "Alt+Q / Home / Alt+Shift+Q",
        );
        expect(keysOf("actions.navigation.lastPage", false)).toBe(
            "Alt+E / End / Alt+Shift+E",
        );
        // A Mac's Ctrl twin of a Cmd key (kept so Ctrl still works there) isn't a second row key
        for (const isMac of [false, true])
            expect(keysOf("actions.edit.undo", isMac)).toBe("$mod+Z");
    });

    it("lists Fit, Edit music, tap tempo and a cue's count earlier or later, saying where the lane and tempo keys work (#1493)", () => {
        const rows = shortcutGroups((key) => key, {}, false).flatMap(
            (g) => g.rows,
        );
        const row = (label: string) => rows.find((r) => r.label === label);
        expect(row("actions.timeline.fit")).toEqual({
            label: "actions.timeline.fit",
            keys: "Shift+Z",
            action: "timelineFit",
        });
        expect(row("actions.timeline.toggleTempoMode")?.keys).toBe("Shift+T");
        expect(row("actions.timeline.tapTempo")).toEqual({
            label: "actions.timeline.tapTempo",
            keys: "T",
            note: "settings.shortcuts.where.tempo",
            action: "tapTempo",
        });
        expect(row("actions.cues.moveEarlier")).toEqual({
            label: "actions.cues.moveEarlier",
            keys: "Alt+ArrowLeft",
            note: "settings.shortcuts.where.cueLane",
            action: "cueMoveEarlier",
        });
        expect(row("actions.cues.moveLater")?.keys).toBe("Alt+ArrowRight");
        // The hand-written Fit row is gone: the action's own row replaces it
        expect(
            rows.filter((r) => r.keys.split(" / ").includes("Shift+Z")),
        ).toHaveLength(1);
        // Rebinding the lane's key leaves the marchers' nudge alone, and the other way round
        const rebound = shortcutGroups(
            (key) => key,
            {
                cueMoveEarlier: ["Shift+ArrowLeft"],
            },
            false,
        ).flatMap((g) => g.rows);
        expect(
            rebound.find((r) => r.label === "actions.cues.moveEarlier")?.keys,
        ).toBe("Shift+ArrowLeft");
    });

    it("leaves out Play On and Loop in Basic, where they're off (UI-19)", () => {
        const playback = shortcutGroups((key) => key, {}, false, true)[0]!;
        expect(playback.rows.map((row) => row.keys)).not.toContain("Alt+Space");
        expect(playback.rows.map((row) => row.keys)).not.toContain("C");
        expect(playback.rows.map((row) => row.keys)).toContain("Space");
    });

    it("leaves out the timeline's Expert-only keys in Basic", () => {
        const timeline = (basic: boolean) =>
            shortcutGroups((key) => key, {}, false, basic)
                .find((g) => g.title === "Timeline")!
                .rows.map((row) => row.label);
        expect(timeline(false)).toEqual(
            expect.arrayContaining([
                "Leave an isolated move",
                "Draw a range (drag)",
            ]),
        );
        expect(timeline(true)).not.toContain("Leave an isolated move");
        expect(timeline(true)).not.toContain("Draw a range (drag)");
    });

    it("groups every shortcut, playback first, with the timeline's own keys", () => {
        const groups = shortcutGroups((key) => key, {}, false);
        expect(groups[0]?.title).toBe("Playback");
        const playback = groups[0]!.rows.map((row) => row.keys);
        expect(playback).toEqual([
            "Space",
            "Shift+Space",
            "Alt+Space",
            "C",
            "BracketRight",
            "BracketLeft",
            "K / Control+M",
        ]);
        const timeline = groups.find((g) => g.title === "Timeline");
        expect(timeline?.rows).toContainEqual({
            label: "actions.timeline.goTo",
            keys: "G",
            action: "timelineGoTo",
        });
        // K kept the selection on a page until kept spots were removed (holds, #467)
        expect(timeline?.rows.map((row) => row.keys)).not.toContain("K");
        const view = groups.find((g) => g.title === "View");
        expect(view?.rows.map((row) => row.keys)).toContain("?");
        // Nothing without a key, such as the nudge's own actions
        for (const group of groups)
            for (const row of group.rows) expect(row.keys).not.toBe("");
    });
});
