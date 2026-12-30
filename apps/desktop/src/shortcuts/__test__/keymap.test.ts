// cspell:words AZERTY QWERTZ
import { describe, expect, it } from "vitest";
import {
    ACTIONS,
    NUDGE_ACTION_IDS,
    type ActionDefinition,
    type ActionId,
} from "../definitions";
import {
    buildKeymap,
    compileKeymap,
    findBindingOwners,
    findConflicts,
    getDisplayBindings,
    getEffectiveBindings,
    normalizeOverrides,
    pickAction,
    resolveKeyEvent,
    withBinding,
    withoutBinding,
    type ShortcutContext,
} from "../keymap";
import { getActionShortcutLabel } from "../labels";

const canvas: ShortcutContext = {
    inTextInput: false,
    modalOpen: false,
};
const always = () => true;

const fixture: Record<string, ActionDefinition> = {
    a: {
        labelKey: "x",
        category: "ui",
        scope: "canvas",
        defaultBindings: ["E"],
    },
    c: {
        labelKey: "x",
        category: "ui",
        scope: "global",
        defaultBindings: ["$mod+Z"],
    },
    d: {
        labelKey: "x",
        category: "ui",
        scope: "global",
        defaultBindings: ["e"],
    },
};

describe("getEffectiveBindings", () => {
    it("uses overrides when present, including empty", () => {
        expect(getEffectiveBindings("nextPage")).toEqual(["E"]);
        expect(getEffectiveBindings("nextPage", { nextPage: ["K"] })).toEqual([
            "K",
        ]);
        expect(getEffectiveBindings("nextPage", { nextPage: [] })).toEqual([]);
    });
});

describe("findConflicts", () => {
    it("flags a canvas action and a global one on the same key", () => {
        const conflicts = findConflicts({}, fixture);
        expect(conflicts).toEqual([{ binding: "E", actionIds: ["a", "d"] }]);
    });

    it("shipped defaults have no conflicts", () => {
        expect(findConflicts()).toEqual([]);
    });

    it("every shipped binding compiles", () => {
        expect(() => compileKeymap(buildKeymap())).not.toThrow();
        expect(compileKeymap(buildKeymap()).length).toBe(buildKeymap().length);
    });
});

describe("pickAction", () => {
    const entries = buildKeymap({}, fixture);

    it("prefers the canvas action over a global one", () => {
        const e = entries.filter((x) => x.binding === "E");
        expect(pickAction(e, canvas, always)?.id).toBe("a");
    });

    it("blocks non-input actions while typing and in modals", () => {
        const e = entries.filter((x) => x.binding === "Control+Z");
        expect(
            pickAction(e, { ...canvas, inTextInput: true }, always),
        ).toBeUndefined();
        expect(
            pickAction(e, { ...canvas, modalOpen: true }, always),
        ).toBeUndefined();
    });

    it("skips actions that are not runnable", () => {
        const e = entries.filter((x) => x.binding === "E");
        expect(
            pickAction(e, canvas, (id: ActionId) => id !== ("a" as ActionId))
                ?.id,
        ).toBe("d");
    });
});

describe("customizing", () => {
    it("normalizeOverrides keeps only real changes", () => {
        expect(
            normalizeOverrides({
                nextPage: ["E"],
                previousPage: ["K", "not+a+++binding"],
                notAnAction: ["X"],
                lockX: "Y",
            }),
        ).toEqual({ previousPage: ["K"] });
    });

    it("normalizeOverrides moves a saved Previous paths binding to start flag positions", () => {
        // Previous paths' action became start flag positions (fork #331)
        expect(
            normalizeOverrides({ togglePreviousPagePaths: ["Shift+N"] }),
        ).toEqual({ toggleStartFlagPositions: ["Shift+N"] });
        expect(normalizeOverrides({ togglePreviousPagePaths: [] })).toEqual({
            toggleStartFlagPositions: [],
        });
        // A binding saved for the new action wins
        expect(
            normalizeOverrides({
                togglePreviousPagePaths: ["Shift+N"],
                toggleStartFlagPositions: ["J"],
            }),
        ).toEqual({ toggleStartFlagPositions: ["J"] });
    });

    it("adds, removes and reassigns bindings", () => {
        let overrides = withBinding({}, "nextPage", "K", false);
        expect(overrides).toEqual({ nextPage: ["E", "K"] });
        expect(withBinding(overrides, "nextPage", "k", false)).toBe(overrides);

        overrides = withoutBinding(overrides, "nextPage", "K", false);
        expect(overrides).toEqual({});

        expect(findBindingOwners("nextPage", "Q", {}, false)).toEqual([
            "previousPage",
        ]);
        overrides = withBinding({}, "nextPage", "Q", false, ["previousPage"]);
        expect(overrides).toEqual({ nextPage: ["E", "Q"], previousPage: [] });
    });

    it("finds owners across $mod and Control off macOS only", () => {
        expect(
            findBindingOwners("flipHorizontal", "Control+Z", {}, false),
        ).toEqual(["performUndo"]);
        expect(
            findBindingOwners("flipHorizontal", "Control+Z", {}, true),
        ).toEqual(["performUndo"]);
        expect(
            findBindingOwners("flipHorizontal", "Meta+Z", {}, false),
        ).toEqual([]);
    });

    it("removing Ctrl+Z off macOS drops both $mod and Control variants", () => {
        expect(withoutBinding({}, "performUndo", "Control+Z", false)).toEqual({
            performUndo: [],
        });
        expect(getDisplayBindings("performUndo", {}, false)).toEqual([
            "$mod+Z",
        ]);
        expect(getDisplayBindings("performUndo", {}, true)).toEqual([
            "$mod+Z",
            "Control+Z",
        ]);
    });
});

describe("a default that moves onto a key the user already uses (fork #1491)", () => {
    const systems = [true, false];

    it("ships Save now on Cmd/Ctrl+S, Swap on Cmd/Ctrl+Shift+S and Metronome on K", () => {
        expect(getEffectiveBindings("saveNow")).toEqual(["$mod+S"]);
        expect(getEffectiveBindings("swapMarchers")).toEqual(["$mod+Shift+S"]);
        expect(getEffectiveBindings("toggleMetronome")).toEqual([
            "K",
            "Control+M",
        ]);
        expect(getEffectiveBindings("timelineHoldFromPrevious")).toEqual([
            "Control+H",
        ]);
        for (const isMac of systems)
            expect(findConflicts({}, ACTIONS, isMac)).toEqual([]);
    });

    it("runs each on its key, and tooltips show the first", () => {
        const key = (
            code: string,
            held: { ctrlKey?: true; metaKey?: true; shiftKey?: true } = {},
        ) =>
            new KeyboardEvent("keydown", { key: code.slice(3), code, ...held });
        for (const isMac of systems) {
            const compiled = compileKeymap(buildKeymap({}, ACTIONS, isMac));
            const run = (event: KeyboardEvent) =>
                resolveKeyEvent(event, compiled, canvas, always)?.id;
            const mod = isMac
                ? ({ metaKey: true } as const)
                : { ctrlKey: true };
            expect(run(key("KeyK"))).toBe("toggleMetronome");
            expect(run(key("KeyM", { ctrlKey: true }))).toBe("toggleMetronome");
            expect(run(key("KeyH", { ctrlKey: true }))).toBe(
                "timelineHoldFromPrevious",
            );
            expect(run(key("KeyS", mod))).toBe("saveNow");
            expect(run(key("KeyS", { ...mod, shiftKey: true }))).toBe(
                "swapMarchers",
            );
        }
        // ⌘M and ⌘H stay the Mac's (Minimize, Hide)
        const mac = compileKeymap(buildKeymap({}, ACTIONS, true));
        for (const code of ["KeyM", "KeyH"])
            expect(
                resolveKeyEvent(
                    key(code, { metaKey: true }),
                    mac,
                    canvas,
                    always,
                ),
            ).toBeUndefined();

        const shown = (id: ActionId, isMac: boolean) =>
            getActionShortcutLabel(id, { isMac });
        expect(shown("toggleMetronome", true)).toBe("K");
        expect(shown("toggleMetronome", false)).toBe("K");
        expect(shown("timelineHoldFromPrevious", true)).toBe("⌃H");
        expect(shown("timelineHoldFromPrevious", false)).toBe("Ctrl+H");
        expect(shown("saveNow", true)).toBe("⌘S");
        expect(shown("saveNow", false)).toBe("Ctrl+S");
        expect(shown("swapMarchers", true)).toBe("⇧⌘S");
        expect(shown("swapMarchers", false)).toBe("Ctrl+Shift+S");
    });

    /** Each action that holds `binding` (resolved for the platform) */
    const holders = (
        overrides: Parameters<typeof buildKeymap>[0],
        binding: string,
        isMac: boolean,
        actions: Record<string, ActionDefinition> = ACTIONS,
    ) =>
        buildKeymap(overrides, actions, isMac)
            .filter((entry) => entry.binding === binding)
            .map((entry) => entry.id);

    it("leaves the new defaults alone when the user's keys don't touch them", () => {
        for (const isMac of systems) {
            const overrides = { nextPage: ["E", "J"] };
            expect(
                getEffectiveBindings("saveNow", overrides, ACTIONS, isMac),
            ).toEqual(["$mod+S"]);
            expect(
                getEffectiveBindings(
                    "toggleMetronome",
                    overrides,
                    ACTIONS,
                    isMac,
                ),
            ).toEqual(["K", "Control+M"]);
        }
    });

    it("a saved Swap that still holds Cmd/Ctrl+S keeps it, and Save now gives it up", () => {
        // Saved before the change: the old default less its Control twin, and with a key added
        for (const saved of [["$mod+S"], ["$mod+S", "Control+S", "J"]]) {
            for (const isMac of systems) {
                const overrides = normalizeOverrides({ swapMarchers: saved });
                // Nothing is added to what was saved
                expect(overrides).toEqual({ swapMarchers: saved });
                expect(
                    getEffectiveBindings("saveNow", overrides, ACTIONS, isMac),
                ).toEqual([]);
                expect(
                    getActionShortcutLabel("saveNow", { overrides, isMac }),
                ).toBeUndefined();
                expect(getDisplayBindings("saveNow", overrides, isMac)).toEqual(
                    [],
                );
                expect(findConflicts(overrides, ACTIONS, isMac)).toEqual([]);
                const modS = isMac ? "Meta+S" : "Control+S";
                expect(holders(overrides, modS, isMac)).toEqual([
                    "swapMarchers",
                ]);
                expect(
                    findBindingOwners("saveNow", "$mod+S", overrides, isMac),
                ).toEqual(["swapMarchers"]);
            }
        }
    });

    it("an edit to another shortcut doesn't save Save now's yielded key", () => {
        for (const isMac of systems) {
            let overrides = normalizeOverrides({ swapMarchers: ["$mod+S"] });
            overrides = withBinding(overrides, "nextPage", "J", isMac);
            overrides = withoutBinding(overrides, "nextPage", "J", isMac);
            overrides = withBinding(overrides, "previousPage", "J", isMac);
            expect(overrides).toEqual({
                swapMarchers: ["$mod+S"],
                previousPage: ["Q", "J"],
            });
            expect("saveNow" in overrides).toBe(false);
        }
    });

    it("taking the key back for Save now in Settings moves it off Swap and saves nothing for Save now", () => {
        // Settings asks first (findBindingOwners), then reassigns from the owners
        for (const isMac of systems) {
            const overrides = withBinding(
                { swapMarchers: ["$mod+S", "J"] },
                "saveNow",
                "$mod+S",
                isMac,
                ["swapMarchers"],
            );
            expect(overrides).toEqual({ swapMarchers: ["J"] });
            expect(
                getEffectiveBindings("saveNow", overrides, ACTIONS, isMac),
            ).toEqual(["$mod+S"]);
        }
    });

    it("leaves the reassign flow's result as it was: the owner keeps an override without the key", () => {
        // A key the user gives an action that is another's default: Settings asks, then reassigns
        for (const isMac of systems) {
            expect(findBindingOwners("nextPage", "$mod+S", {}, isMac)).toEqual([
                "saveNow",
            ]);
            const overrides = withBinding({}, "nextPage", "$mod+S", isMac, [
                "saveNow",
            ]);
            expect(overrides).toEqual({
                nextPage: ["E", "$mod+S"],
                saveNow: [],
            });
            expect(findConflicts(overrides, ACTIONS, isMac)).toEqual([]);
        }
    });

    it("Control+S alone is another key on a Mac, and Cmd/Ctrl+S elsewhere", () => {
        const overrides = { swapMarchers: ["Control+S"] };
        expect(
            getEffectiveBindings("saveNow", overrides, ACTIONS, true),
        ).toEqual(["$mod+S"]);
        expect(
            getEffectiveBindings("saveNow", overrides, ACTIONS, false),
        ).toEqual([]);
    });

    it("a key the user gave another action isn't taken by Swap's or Metronome's new default", () => {
        for (const isMac of systems) {
            const overrides = {
                flipHorizontal: ["Alt+F", "$mod+Shift+S"],
                nextPage: ["E", "K"],
            };
            expect(
                getEffectiveBindings("swapMarchers", overrides, ACTIONS, isMac),
            ).toEqual([]);
            expect(
                getEffectiveBindings(
                    "toggleMetronome",
                    overrides,
                    ACTIONS,
                    isMac,
                ),
            ).toEqual(["Control+M"]);
            expect(findConflicts(overrides, ACTIONS, isMac)).toEqual([]);
        }
    });

    it("never changes keys the user set on both actions", () => {
        const overrides = { swapMarchers: ["$mod+S"], saveNow: ["F5"] };
        expect(
            getEffectiveBindings("saveNow", overrides, ACTIONS, true),
        ).toEqual(["F5"]);
        expect(
            getEffectiveBindings("swapMarchers", overrides, ACTIONS, true),
        ).toEqual(["$mod+S"]);
    });

    it("only gives way to a key in a scope it shares", () => {
        const actions: Record<string, ActionDefinition> = {
            ...fixture,
            lane: {
                labelKey: "x",
                category: "ui",
                scope: "cueLane",
                defaultBindings: [],
            },
        };
        const c = "c" as ActionId;
        // A cue lane's key works only on a focused cue: the global Z stays
        expect(
            getEffectiveBindings(
                c,
                { lane: ["$mod+Z"] } as never,
                actions,
                true,
            ),
        ).toEqual(["$mod+Z"]);
        expect(
            getEffectiveBindings(c, { a: ["$mod+Z"] } as never, actions, true),
        ).toEqual([]);
        expect(
            findConflicts({ a: ["$mod+Z"] } as never, actions, true),
        ).toEqual([]);
    });
});

describe("platform bindings", () => {
    it("treats $mod and Control as the same key off macOS", () => {
        const conflicts = findConflicts(
            {
                performUndo: ["$mod+Z"],
                flipHorizontal: ["Control+Z"],
            },
            undefined,
            false,
        );
        expect(conflicts).toEqual([
            {
                binding: "Control+Z",
                actionIds: ["performUndo", "flipHorizontal"],
            },
        ]);
        expect(
            findConflicts(
                { performUndo: ["$mod+Z"], flipHorizontal: ["Control+Z"] },
                undefined,
                true,
            ),
        ).toEqual([]);
    });

    it("collapses an action's duplicate bindings", () => {
        const undo = (isMac: boolean) =>
            buildKeymap({}, undefined, isMac)
                .filter((e) => e.id === "performUndo")
                .map((e) => e.binding);
        expect(undo(false)).toEqual(["Control+Z"]);
        expect(undo(true)).toEqual(["Meta+Z", "Control+Z"]);
    });
});

describe("resolveKeyEvent", () => {
    it("matches digits on the top row and the numpad", () => {
        const compiled = compileKeymap(buildKeymap());
        const context = {
            inTextInput: false,
            modalOpen: false,
        };
        for (const code of ["Digit1", "Numpad1"]) {
            const event = new KeyboardEvent("keydown", { key: "1", code });
            expect(
                resolveKeyEvent(event, compiled, context, () => true)?.id,
                code,
            ).toBe("snapToNearestCustomFraction");
        }
    });

    it("matches letters by position when Option mangles event.key", () => {
        const compiled = compileKeymap(buildKeymap());
        const event = new KeyboardEvent("keydown", {
            key: "√",
            code: "KeyV",
            altKey: true,
        });
        expect(resolveKeyEvent(event, compiled, canvas, always)?.id).toBe(
            "alignVertically",
        );
    });

    it.each([
        ["KeyA", "a", "selectAllMarchers"],
        ["KeyS", "s", "saveNow"],
    ])(
        "resolves Control+%s to its own action and not a nudge off macOS",
        (code, key, expected) => {
            const compiled = compileKeymap(buildKeymap({}, ACTIONS, false));
            const event = new KeyboardEvent("keydown", {
                key,
                code,
                ctrlKey: true,
            });
            const resolved = resolveKeyEvent(event, compiled, canvas, always);
            expect(resolved?.id).toBe(expected);
            expect(NUDGE_ACTION_IDS).not.toContain(resolved?.id);
        },
    );

    describe("on an AZERTY keyboard", () => {
        const press = (init: KeyboardEventInit) =>
            new KeyboardEvent("keydown", init);
        const resolve = (
            event: KeyboardEvent,
            isMac: boolean,
            overrides = {},
        ) =>
            resolveKeyEvent(
                event,
                compileKeymap(buildKeymap(overrides, ACTIONS, isMac)),
                canvas,
                always,
            )?.id;

        it("Ctrl+Z undoes on the key printed Z, and not on the key printed W", () => {
            expect(
                resolve(
                    press({ key: "z", code: "KeyW", ctrlKey: true }),
                    false,
                ),
            ).toBe("performUndo");
            expect(
                resolve(
                    press({ key: "w", code: "KeyZ", ctrlKey: true }),
                    false,
                ),
            ).not.toBe("performUndo");
            expect(
                resolve(press({ key: "z", code: "KeyW", metaKey: true }), true),
            ).toBe("performUndo");
        });

        it("K toggles the metronome wherever the key printed K is", () => {
            const overrides = { toggleMetronome: ["K"] };
            for (const code of ["KeyK", "KeyV", "KeyT"])
                expect(
                    resolve(press({ key: "k", code }), false, overrides),
                    code,
                ).toBe("toggleMetronome");
            // The key at K's US position, printed with another letter
            expect(
                resolve(press({ key: "t", code: "KeyK" }), false, overrides),
            ).not.toBe("toggleMetronome");
            // Caps Lock
            expect(
                resolve(press({ key: "K", code: "KeyK" }), false, overrides),
            ).toBe("toggleMetronome");
        });

        it("Option+Q runs First page on a Mac", () => {
            expect(
                resolve(press({ key: "œ", code: "KeyQ", altKey: true }), true),
            ).toBe("firstPage");
        });

        it("a key printed with a letter doesn't run the action on that position's punctuation", () => {
            const overrides = { toggleMetronome: ["Semicolon"] };
            expect(
                resolve(
                    press({ key: "m", code: "Semicolon" }),
                    false,
                    overrides,
                ),
            ).not.toBe("toggleMetronome");
            expect(
                resolve(
                    press({ key: ";", code: "Semicolon" }),
                    false,
                    overrides,
                ),
            ).toBe("toggleMetronome");
        });

        it("Shift+digit matches on the digit", () => {
            const overrides = { toggleMetronome: ["Shift+1"] };
            // US: Shift+1 types "!"; AZERTY: Shift+1 types "1"
            for (const key of ["!", "1"])
                expect(
                    resolve(
                        press({ key, code: "Digit1", shiftKey: true }),
                        false,
                        overrides,
                    ),
                    key,
                ).toBe("toggleMetronome");
        });
    });

    it("requires exact modifiers", () => {
        const compiled = compileKeymap(buildKeymap());
        const shiftE = new KeyboardEvent("keydown", {
            key: "E",
            code: "KeyE",
            shiftKey: true,
        });
        expect(resolveKeyEvent(shiftE, compiled, canvas, always)?.id).toBe(
            "nextBeat",
        );
    });
});

describe("page navigation shortcuts", () => {
    const press = (code: string, key: string) =>
        new KeyboardEvent("keydown", { key, code });
    const resolve = (event: KeyboardEvent, context: ShortcutContext) =>
        resolveKeyEvent(
            event,
            compileKeymap(buildKeymap({}, ACTIONS, false)),
            context,
            always,
        )?.id;

    it.each([
        ["KeyE", "e", "nextPage"],
        ["KeyQ", "q", "previousPage"],
    ])("%s resolves to %s", (code, key, id) => {
        expect(resolve(press(code, key), canvas)).toBe(id);
    });

    it("Shift steps a beat, and Alt or Home and End go to the start or end", () => {
        const withMods = (code: string, key: string, mods: KeyboardEventInit) =>
            new KeyboardEvent("keydown", { key, code, ...mods });
        expect(resolve(withMods("KeyE", "E", { shiftKey: true }), canvas)).toBe(
            "nextBeat",
        );
        expect(resolve(withMods("KeyQ", "Q", { shiftKey: true }), canvas)).toBe(
            "previousBeat",
        );
        // macOS types "œ" and "´" with Option; the binding matches the key's position
        expect(resolve(withMods("KeyQ", "œ", { altKey: true }), canvas)).toBe(
            "firstPage",
        );
        expect(resolve(withMods("KeyE", "´", { altKey: true }), canvas)).toBe(
            "lastPage",
        );
        expect(resolve(press("Home", "Home"), canvas)).toBe("firstPage");
        expect(resolve(press("End", "End"), canvas)).toBe("lastPage");
        // Alt wins over Shift, as on the transport's buttons
        const altShift = { altKey: true, shiftKey: true };
        expect(resolve(withMods("KeyQ", "Œ", altShift), canvas)).toBe(
            "firstPage",
        );
        expect(resolve(withMods("KeyE", "E", altShift), canvas)).toBe(
            "lastPage",
        );
    });

    it("arrow keys nudge marchers", () => {
        // Outside the Edit field mode its actions have no handlers, so they can't run
        const outsideFieldEdit = (id: ActionId) => !id.startsWith("fieldEdit");
        for (const key of ["ArrowRight", "ArrowLeft"]) {
            const id = resolveKeyEvent(
                press(key, key),
                compileKeymap(buildKeymap({}, ACTIONS, false)),
                canvas,
                outsideFieldEdit,
            )?.id;
            expect(NUDGE_ACTION_IDS).toContain(id);
        }
    });

    it("the Edit field mode's keys win while it's on (#824)", () => {
        // Its handlers exist only while it's on: then they beat the canvas's on the same key
        expect(resolve(press("ArrowRight", "ArrowRight"), canvas)).toBe(
            "fieldEditNudgeRight",
        );
        expect(resolve(press("Delete", "Delete"), canvas)).toBe(
            "fieldEditDeleteLines",
        );
        expect(resolve(press("KeyH", "h"), canvas)).toBe(
            "fieldEditToggleVisible",
        );
        expect(resolve(press("Escape", "Escape"), canvas)).toBe(
            "fieldEditDone",
        );
    });

    it("default bindings have no conflicts", () => {
        expect(findConflicts()).toEqual([]);
    });
});

describe("3D View keys (#1499)", () => {
    it("share keys with editor actions that don't run in the 3D View", () => {
        // F makes a page in the editor and goes fullscreen in the 3D View; C loops and shows the crowd
        expect(findBindingOwners("view3dFullscreen", "F", {}, false)).toEqual(
            [],
        );
        expect(findBindingOwners("toggleLoop", "C", {}, false)).toEqual([]);
        expect(
            findBindingOwners("timelineCreatePageAtPlayhead", "F", {}, false),
        ).toEqual([]);
    });

    it("conflict with the editor's actions the 3D View runs", () => {
        expect(findBindingOwners("view3dCamera1", "E", {}, false)).toEqual([
            "nextPage",
        ]);
        expect(findBindingOwners("playPause", "D", {}, false)).toEqual([
            "view3dBackToCameras",
        ]);
        expect(
            findConflicts({ view3dCrowd: ["$mod+Z"] }, undefined, false),
        ).toEqual([
            {
                binding: "Control+Z",
                actionIds: ["performUndo", "view3dCrowd"],
            },
        ]);
    });

    it("conflict with Open and New, whose keys work with the 3D View in front", () => {
        for (const isMac of [true, false]) {
            expect(
                findBindingOwners("view3dCrowd", "$mod+N", {}, isMac),
            ).toEqual(["launchNewFileDialogue"]);
            expect(
                findBindingOwners("view3dCrowd", "$mod+O", {}, isMac),
            ).toEqual(["launchLoadFileDialogue"]);
        }
        // A key that can type text is never registered for the 3D View (ADR 0003)
        const typed = { launchNewFileDialogue: ["C"] };
        expect(findConflicts(typed, undefined, false)).toEqual([]);
    });

    it("give way to the user's own key on an action the 3D View runs", () => {
        const overrides = { playPause: ["P"] };
        expect(
            getEffectiveBindings("view3dFollowPerformer", overrides),
        ).toEqual([]);
        expect(findConflicts(overrides, undefined, false)).toEqual([]);
        // Not the other way: the user's 3D View key leaves the editor's default, and says so
        const crowd = { view3dCrowd: ["Space"] };
        expect(getEffectiveBindings("playPause", crowd)).toContain("Space");
        expect(findConflicts(crowd, undefined, false)).toHaveLength(1);
    });
});
