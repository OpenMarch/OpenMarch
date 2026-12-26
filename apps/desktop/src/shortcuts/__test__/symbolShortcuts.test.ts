/* cspell: disable */
/**
 * Shortcuts bound to a symbol key (`/` opens the command bar, `?` lists the shortcuts, `[` and
 * `]` change the playback speed) follow the symbol the key prints, so they work where the symbol
 * isn't on its US key: Dvorak prints "/" where a US keyboard has "[" (#1715).
 */
import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, type ActionDefinition } from "../definitions";
import { bindingFromEvent, typesBindingSymbol } from "../bindings";
import { refreshKeyboardLayout } from "../keyboardLayout";
import { buildKeymap, compileKeymap, resolveKeyEvent } from "../keymap";

const press = (
    key: string,
    code: string,
    shiftKey = false,
    mods: KeyboardEventInit = {},
) => new KeyboardEvent("keydown", { key, code, shiftKey, ...mods });

const resolveIn = (
    event: KeyboardEvent,
    actions: Record<string, ActionDefinition> = ACTIONS,
) =>
    resolveKeyEvent(
        event,
        compileKeymap(buildKeymap({}, actions, true)),
        { inTextInput: false, modalOpen: false },
        () => true,
    )?.id;
const resolve = (event: KeyboardEvent) => resolveIn(event);

/** An action of this scope with these keys, for a test of what a binding matches */
const only = (...defaultBindings: string[]) =>
    ({
        test: { scope: "global", defaultBindings },
    }) as unknown as Record<string, ActionDefinition>;

/** The keys the browser's layout map has for the codes a test presses */
const withLayout = (layout: Record<string, string>) =>
    refreshKeyboardLayout({
        getLayoutMap: () => Promise.resolve(new Map(Object.entries(layout))),
    });

afterEach(() => refreshKeyboardLayout(undefined));

describe("/ and ?", () => {
    it("US QWERTY: the slash key", () => {
        expect(resolve(press("/", "Slash"))).toBe("openCommandBar");
        expect(resolve(press("?", "Slash", true))).toBe("showShortcuts");
    });

    it("Dvorak: / and ? are on the key a US keyboard prints [ on", () => {
        expect(resolve(press("/", "BracketLeft"))).toBe("openCommandBar");
        expect(resolve(press("?", "BracketLeft", true))).toBe("showShortcuts");
    });

    it("Dvorak: [ and ] still change the playback speed, on the keys that print them", () => {
        expect(resolve(press("[", "Minus"))).toBe("holdSlowerPlayback");
        expect(resolve(press("]", "Equal"))).toBe("holdFasterPlayback");
    });

    it("Dvorak: the key printed / doesn't also act as [", () => {
        expect(resolve(press("/", "BracketLeft"))).not.toBe(
            "holdSlowerPlayback",
        );
    });

    // Known limit: the key a US keyboard prints "]" on prints "=" on Dvorak and still goes by
    // position for "]", with or without the layout map
    it("Dvorak: the key printed = is still ] by position", () => {
        expect(resolve(press("=", "BracketRight"))).toBe("holdFasterPlayback");
    });

    it("Dvorak Mac: Option+[ and Option+] (Facing turn) go by position", async () => {
        await withLayout({ BracketLeft: "/", BracketRight: "=", Minus: "[" });
        const idOf = (binding: string) =>
            Object.entries(ACTIONS).find(([, def]) =>
                (def.defaultBindings as string[]).includes(binding),
            )?.[0];
        expect(
            resolve(press("÷", "BracketLeft", false, { altKey: true })),
        ).toBe(idOf("Alt+BracketLeft"));
        expect(
            resolve(press("≠", "BracketRight", false, { altKey: true })),
        ).toBe(idOf("Alt+BracketRight"));
    });

    it("AZERTY: / is Shift on the colon key, ? is Shift on the comma key", async () => {
        await withLayout({ KeyM: ",", Semicolon: "m", Period: ":" });
        expect(resolve(press("/", "Period", true))).toBe("openCommandBar");
        expect(resolve(press("?", "KeyM", true))).toBe("showShortcuts");
    });

    it("AZERTY without a layout map: / works; ? is Shift+M until the map says (known limit)", () => {
        expect(resolve(press("/", "Period", true))).toBe("openCommandBar");
        expect(resolve(press("?", "KeyM", true))).not.toBe("showShortcuts");
    });

    it("QWERTZ: a user's own Shift+7 beats the / that Shift+7 types", () => {
        const actions = {
            ...ACTIONS,
            ...only("Shift+7"),
        } as Record<string, ActionDefinition>;
        expect(resolveIn(press("/", "Digit7", true), actions)).toBe("test");
    });

    it("Cmd or Ctrl with a symbol goes by position, as it did", () => {
        const slash = only("$mod+Slash");
        expect(
            resolveIn(press("/", "Slash", false, { metaKey: true }), slash),
        ).toBe("test");
        // Cmd+Shift+/ is not Cmd+/
        expect(
            resolveIn(press("?", "Slash", true, { metaKey: true }), slash),
        ).toBeUndefined();
        // Cmd+/ typed from another position doesn't count as the slash key
        expect(
            resolveIn(
                press("/", "BracketLeft", false, { metaKey: true }),
                slash,
            ),
        ).toBeUndefined();
    });

    // The key a US keyboard has the slash on prints "-" on QWERTZ and still opens the command bar
    // there, by position: the layout map doesn't say where Shift+7 is
    it("QWERTZ: / is Shift+7, ? is Shift+ß", () => {
        expect(resolve(press("/", "Digit7", true))).toBe("openCommandBar");
        expect(resolve(press("?", "Minus", true))).toBe("showShortcuts");
    });

    it("Hebrew: the slash key's own position still opens the command bar", () => {
        expect(resolve(press(".", "Slash"))).toBe("openCommandBar");
    });

    it.each([
        ["Dvorak /", "/", "BracketLeft", false, "openCommandBar"],
        ["Dvorak ?", "?", "BracketLeft", true, "showShortcuts"],
        ["US /", "/", "Slash", false, "openCommandBar"],
    ])(
        "a key recorded on %s still runs the action it was recorded for",
        (_n, key, code, shift) => {
            const event = press(key, code, shift);
            const recorded = bindingFromEvent(event, true) as string;
            expect(resolveIn(event, only(recorded))).toBe("test");
        },
    );

    it("types the symbol of its binding", () => {
        expect(
            typesBindingSymbol(press("/", "BracketLeft"), "Slash", false),
        ).toBe(true);
        expect(
            typesBindingSymbol(
                press("/", "BracketLeft", false, { altKey: true }),
                "Slash",
                false,
            ),
        ).toBe(false);
    });
});
