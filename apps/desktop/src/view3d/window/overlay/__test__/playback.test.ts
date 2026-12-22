// @vitest-environment node
// cspell:words AZERTY
import { describe, expect, it } from "vitest";
import { playbackActionForKey } from "../playback";

const key = (code: string, mods: Partial<Record<string, boolean>> = {}) => ({
    code,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
});

describe("speed keys", () => {
    it("] and [ hold double and half speed; with Shift they're nothing", () => {
        expect(playbackActionForKey(key("BracketRight"))).toBe(
            "holdFasterPlayback",
        );
        expect(playbackActionForKey(key("BracketLeft"))).toBe(
            "holdSlowerPlayback",
        );
        expect(
            playbackActionForKey(key("BracketRight", { shiftKey: true })),
        ).toBeNull();
    });
});

describe("playbackActionForKey", () => {
    it("uses the editor's shortcuts", () => {
        expect(playbackActionForKey(key("Space"))).toBe("playPause");
        expect(playbackActionForKey(key("KeyQ"))).toBe("previousPage");
        expect(playbackActionForKey(key("KeyE"))).toBe("nextPage");
        expect(playbackActionForKey(key("KeyQ", { shiftKey: true }))).toBe(
            "previousBeat",
        );
        expect(playbackActionForKey(key("KeyE", { shiftKey: true }))).toBe(
            "nextBeat",
        );
        expect(playbackActionForKey(key("KeyQ", { altKey: true }))).toBe(
            "firstPage",
        );
        expect(playbackActionForKey(key("KeyE", { altKey: true }))).toBe(
            "lastPage",
        );
        expect(playbackActionForKey(key("Home"))).toBe("firstPage");
        expect(playbackActionForKey(key("End"))).toBe("lastPage");
    });

    it("Q and E are the keys printed Q and E, like the editor", () => {
        // AZERTY: Q is printed where a US keyboard has A, and A where it has Q
        expect(playbackActionForKey({ ...key("KeyA"), key: "q" })).toBe(
            "previousPage",
        );
        expect(playbackActionForKey({ ...key("KeyQ"), key: "a" })).toBeNull();
        // Option on a Mac types a symbol: the key's position, when the layout isn't known
        expect(
            playbackActionForKey({
                ...key("KeyQ", { altKey: true }),
                key: "œ",
            }),
        ).toBe("firstPage");
        // Russian has no Q or E: their US positions
        expect(playbackActionForKey({ ...key("KeyE"), key: "у" })).toBe(
            "nextPage",
        );
        // The speed keys stay put, whatever they print
        expect(playbackActionForKey({ ...key("BracketRight"), key: "$" })).toBe(
            "holdFasterPlayback",
        );
    });

    it("ignores other keys and modified presses", () => {
        expect(playbackActionForKey(key("KeyF"))).toBeNull();
        expect(playbackActionForKey(key("KeyE", { ctrlKey: true }))).toBeNull();
        expect(playbackActionForKey(key("KeyQ", { metaKey: true }))).toBeNull();
        expect(playbackActionForKey(key("Space", { altKey: true }))).toBeNull();
    });

    it("Shift+Space plays from the playhead, as in the editor", () => {
        expect(playbackActionForKey(key("Space", { shiftKey: true }))).toBe(
            "playPage",
        );
    });
});
