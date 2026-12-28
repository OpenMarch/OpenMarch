import { describe, expect, it } from "vitest";
import { ACTIONS, type ActionDefinition } from "../definitions";
import { normalizeOverrides, type ShortcutOverrides } from "../keymap";
import { MAX_SHORTCUTS_FILE_BYTES } from "../shortcutsFileProtocol";
import {
    SHORTCUTS_FILE_VERSION,
    parseShortcutsFile,
    sameOverrides,
    serializeShortcutsFile,
} from "../shortcutsFile";

function imported(text: string, os: "mac" | "windows" | "linux" = "mac") {
    const result = parseShortcutsFile(text, os);
    if (!result.ok) throw new Error(`refused: ${result.problem}`);
    return result.imported;
}

function file(overrides: Record<string, unknown>, version: unknown = 1) {
    return JSON.stringify({ version, overrides });
}

describe("serializeShortcutsFile", () => {
    it("writes the version and the overrides, ids sorted", () => {
        const text = serializeShortcutsFile({
            toggleStartFlagPositions: ["Shift+N"],
            nextPage: ["K", "$mod+K"],
        });
        expect(JSON.parse(text)).toEqual({
            version: SHORTCUTS_FILE_VERSION,
            overrides: {
                nextPage: ["K", "$mod+K"],
                toggleStartFlagPositions: ["Shift+N"],
            },
        });
        expect(Object.keys(JSON.parse(text).overrides)).toEqual([
            "nextPage",
            "toggleStartFlagPositions",
        ]);
        expect(text.endsWith("\n")).toBe(true);
    });

    it("writes an empty set as an empty object", () => {
        expect(JSON.parse(serializeShortcutsFile({}))).toEqual({
            version: 1,
            overrides: {},
        });
    });
});

describe("parseShortcutsFile", () => {
    it("round trips every override, keeping $mod so the file works on any system", () => {
        const overrides: ShortcutOverrides = normalizeOverrides({
            nextPage: ["K", "$mod+Shift+K"],
            toggleStartFlagPositions: [],
            performUndo: ["$mod+Alt+Z"],
        });
        const text = serializeShortcutsFile(overrides);
        for (const os of ["mac", "windows", "linux"] as const) {
            const result = imported(text, os);
            expect(result.overrides).toEqual(overrides);
            expect(result.unknownIds).toEqual([]);
            expect(result.reserved).toEqual([]);
            expect(result.unreadable).toEqual([]);
        }
    });

    it("maps a renamed command to its new id and counts it", () => {
        const result = imported(file({ togglePreviousPagePaths: ["Shift+N"] }));
        expect(result.overrides).toEqual({
            toggleStartFlagPositions: ["Shift+N"],
        });
        expect(result.renamed).toBe(1);
        expect(result.unknownIds).toEqual([]);
    });

    it("prefers the new id when the file has both", () => {
        const result = imported(
            file({
                togglePreviousPagePaths: ["Shift+N"],
                toggleStartFlagPositions: ["Alt+N"],
            }),
        );
        expect(result.overrides).toEqual({
            toggleStartFlagPositions: ["Alt+N"],
        });
        expect(result.renamed).toBe(0);
        expect(result.unknownIds).toEqual([]);
    });

    it("skips commands this version doesn't have and lists them, without failing", () => {
        const result = imported(
            file({
                nextPage: ["K"],
                someFutureCommand: ["J"],
                anotherGoneCommand: ["L"],
            }),
        );
        expect(result.overrides).toEqual({ nextPage: ["K"] });
        expect(result.unknownIds).toEqual([
            "someFutureCommand",
            "anotherGoneCommand",
        ]);
    });

    it("treats object prototype names as unknown commands, not actions", () => {
        const result = imported(
            '{"version":1,"overrides":{"__proto__":["K"],"toString":["J"],"constructor":["L"],"nextPage":["K"]}}',
        );
        expect(result.overrides).toEqual({ nextPage: ["K"] });
        expect(result.unknownIds).toEqual([
            "__proto__",
            "toString",
            "constructor",
        ]);
        expect(Object.getPrototypeOf(result.overrides)).toBe(Object.prototype);
    });

    it("drops keys this system keeps for itself and lists them", () => {
        const text = file({ nextPage: ["K", "$mod+W"], lastPage: ["$mod+Q"] });

        const onMac = imported(text, "mac");
        expect(onMac.overrides).toEqual({ nextPage: ["K"] });
        expect(onMac.reserved).toEqual([
            { id: "nextPage", binding: "$mod+W", use: "closeWindow" },
            { id: "lastPage", binding: "$mod+Q", use: "quit" },
        ]);

        // Off macOS $mod is Ctrl, which the system doesn't keep
        const onWindows = imported(text, "windows");
        expect(onWindows.overrides).toEqual({
            nextPage: ["K", "$mod+W"],
            lastPage: ["$mod+Q"],
        });
        expect(onWindows.reserved).toEqual([]);
    });

    it("drops the Win key off macOS, where the system keeps it", () => {
        const text = file({ nextPage: ["Meta+K"] });
        expect(imported(text, "mac").overrides).toEqual({
            nextPage: ["Meta+K"],
        });
        const onLinux = imported(text, "linux");
        expect(onLinux.overrides).toEqual({});
        expect(onLinux.reserved).toEqual([
            { id: "nextPage", binding: "Meta+K", use: "systemKey" },
        ]);
    });

    it("leaves a command at its default when every key it had in the file was dropped", () => {
        const result = imported(file({ nextPage: ["$mod+Q"] }), "mac");
        expect(result.overrides).toEqual({});
        expect(result.reserved).toHaveLength(1);
    });

    it("keeps a command the file left with no keys", () => {
        expect(imported(file({ nextPage: [] })).overrides).toEqual({
            nextPage: [],
        });
    });

    it("drops keys it can't read and lists them", () => {
        const result = imported(
            file({ nextPage: ["K", "Hyper+K", "Shift+", ""] }),
        );
        expect(result.overrides).toEqual({ nextPage: ["K"] });
        expect(result.unreadable).toEqual([
            { id: "nextPage", binding: "Hyper+K" },
            { id: "nextPage", binding: "Shift+" },
            { id: "nextPage", binding: "" },
        ]);
    });

    it("drops entries equal to the defaults", () => {
        expect(imported(file({ nextPage: ["E"] })).overrides).toEqual({});
    });

    it("lists keys the imported set gives to two commands", () => {
        const result = imported(
            file({ nextPage: ["K"], lastPage: ["K"] }),
            "windows",
        );
        expect(result.overrides).toEqual({
            nextPage: ["K"],
            lastPage: ["K"],
        });
        expect(result.conflicts).toEqual(["K"]);
    });

    it("accepts an empty set, which resets every shortcut", () => {
        const result = imported(file({}));
        expect(result.overrides).toEqual({});
        expect(result.inFile).toBe(0);
    });

    it("counts the commands in the file", () => {
        expect(
            imported(file({ nextPage: ["K"], gone: ["J"], lastPage: ["E"] }))
                .inFile,
        ).toBe(3);
    });

    it("refuses a file from a newer version", () => {
        expect(parseShortcutsFile(file({}, 2), "mac")).toEqual({
            ok: false,
            problem: "newerVersion",
        });
        // Even when the newer version's shape is different
        expect(parseShortcutsFile('{"version":7,"keys":[]}', "mac")).toEqual({
            ok: false,
            problem: "newerVersion",
        });
    });

    it("refuses text that isn't JSON", () => {
        for (const text of ["", "not json", "{version: 1}", '{"version":1,']) {
            expect(parseShortcutsFile(text, "mac")).toEqual({
                ok: false,
                problem: "notJson",
            });
        }
    });

    it("refuses JSON of the wrong shape", () => {
        const wrong = [
            "null",
            "[]",
            '"text"',
            "{}",
            '{"overrides":{}}',
            '{"version":1}',
            '{"version":0,"overrides":{}}',
            '{"version":1.5,"overrides":{}}',
            '{"version":"1","overrides":{}}',
            '{"version":1,"overrides":[]}',
            '{"version":1,"overrides":null}',
            '{"version":1,"overrides":{"nextPage":"K"}}',
            '{"version":1,"overrides":{"nextPage":[1]}}',
            '{"version":1,"overrides":{"nextPage":[null]}}',
        ];
        for (const text of wrong) {
            expect(parseShortcutsFile(text, "mac"), text).toEqual({
                ok: false,
                problem: "wrongShape",
            });
        }
    });

    it("refuses a file too large to be shortcuts without parsing it", () => {
        const text = " ".repeat(MAX_SHORTCUTS_FILE_BYTES + 1);
        expect(parseShortcutsFile(text, "mac")).toEqual({
            ok: false,
            problem: "tooLarge",
        });
    });

    it("takes the actions to check against", () => {
        const actions: Record<string, ActionDefinition> = {
            a: {
                labelKey: "x",
                category: "ui",
                scope: "global",
                defaultBindings: ["E"],
            },
        };
        const result = parseShortcutsFile(
            file({ a: ["K"], nextPage: ["J"] }),
            "mac",
            actions,
        );
        expect(result.ok && result.imported.overrides).toEqual({ a: ["K"] });
        expect(result.ok && result.imported.unknownIds).toEqual(["nextPage"]);
    });

    it("reads a file that starts with a byte-order mark", () => {
        expect(
            imported(`\uFEFF${file({ nextPage: ["K"] })}`).overrides,
        ).toEqual({ nextPage: ["K"] });
    });

    it("counts the limit in UTF-8 bytes, as the file is on disk", () => {
        // Under the limit in UTF-16 units, over it in bytes
        const text = file({
            nextPage: ["K"],
            pad: ["é".repeat(MAX_SHORTCUTS_FILE_BYTES / 2)],
        });
        expect(text.length).toBeLessThan(MAX_SHORTCUTS_FILE_BYTES);
        expect(parseShortcutsFile(text, "mac")).toEqual({
            ok: false,
            problem: "tooLarge",
        });
    });

    it("stores keys as the recorder writes them, each once", () => {
        expect(
            imported(file({ nextPage: ["K", "k", "K", "shift+k", "Shift+K"] }))
                .overrides,
        ).toEqual({ nextPage: ["K", "Shift+K"] });
        expect(
            imported(file({ nextPage: ["cmd+alt+z", "Mod+Esc"] })).overrides,
        ).toEqual({ nextPage: ["Meta+Alt+Z", "$mod+Escape"] });
    });

    it("counts keys the recorder can't make as unreadable", () => {
        const result = imported(
            file({ nextPage: ["K", "\u202E", "$mod+😀", "?", "Shift+é"] }),
        );
        expect(result.overrides).toEqual({ nextPage: ["K"] });
        expect(result.unreadable.map((u) => u.binding)).toEqual([
            "\u202E",
            "$mod+😀",
            "?",
            "Shift+é",
        ]);
    });

    it("reads every default key the app ships", () => {
        const all = Object.fromEntries(
            Object.entries(ACTIONS).map(([id, def]) => [
                id,
                [...def.defaultBindings],
            ]),
        );
        const result = imported(file(all), "windows");
        expect(result.unreadable).toEqual([]);
    });

    it("falls back to an old id's keys when the new id's were all skipped", () => {
        const result = imported(
            file({
                togglePreviousPagePaths: ["Shift+N"],
                toggleStartFlagPositions: ["$mod+Q"],
            }),
            "mac",
        );
        expect(result.overrides).toEqual({
            toggleStartFlagPositions: ["Shift+N"],
        });
        expect(result.reserved).toHaveLength(1);
        expect(result.renamed).toBe(1);
    });

    it("doesn't count a key the defaults already share, or one the file takes off them, but counts one the file gives two commands", () => {
        const actions: Record<string, ActionDefinition> = {
            a: {
                labelKey: "x",
                category: "ui",
                scope: "global",
                defaultBindings: ["K"],
            },
            b: {
                labelKey: "x",
                category: "ui",
                scope: "global",
                defaultBindings: ["K"],
            },
            c: {
                labelKey: "x",
                category: "ui",
                scope: "global",
                defaultBindings: ["J"],
            },
        };
        const shared = parseShortcutsFile(
            file({ a: ["K", "L"] }),
            "mac",
            actions,
        );
        expect(shared.ok && shared.imported.conflicts).toEqual([]);
        // A key the file chooses moves off the commands that only have it by default
        const added = parseShortcutsFile(file({ c: ["K"] }), "mac", actions);
        expect(added.ok && added.imported.conflicts).toEqual([]);
        const twice = parseShortcutsFile(
            file({ a: ["L"], b: ["L"] }),
            "mac",
            actions,
        );
        expect(twice.ok && twice.imported.conflicts).toEqual(["L"]);
    });
});

describe("sameOverrides", () => {
    it("compares the keys each command gets, in any order or spelling", () => {
        expect(sameOverrides({}, {})).toBe(true);
        expect(
            sameOverrides({ nextPage: ["K", "J"] }, { nextPage: ["j", "K"] }),
        ).toBe(true);
        expect(sameOverrides({ nextPage: [] }, {})).toBe(false);
        expect(sameOverrides({ nextPage: ["K"] }, { lastPage: ["K"] })).toBe(
            false,
        );
        expect(sameOverrides({ nextPage: ["K"] }, { nextPage: ["J"] })).toBe(
            false,
        );
    });
});
