import { describe, expect, it } from "vitest";
import { parseBinding } from "../bindings";
import { ACTION_IDS, ACTIONS } from "../definitions";
import type { ShortcutOS } from "../platform";
import {
    RESERVED_KEYS,
    reservedBindingCaps,
    reservedUse,
    systemKeyCap,
} from "../reserved";

const SYSTEMS: readonly ShortcutOS[] = ["mac", "windows", "linux"];

describe("reserved keys (fork #1492)", () => {
    it("knows what each system does with its keys", () => {
        expect(reservedUse("$mod+Q", "mac")).toBe("quit");
        expect(reservedUse("$mod+H", "mac")).toBe("hideApp");
        expect(reservedUse("$mod+Alt+H", "mac")).toBe("hideOthers");
        expect(reservedUse("Alt+$mod+H", "mac")).toBe("hideOthers");
        expect(reservedUse("$mod+M", "mac")).toBe("minimize");
        expect(reservedUse("$mod+W", "mac")).toBe("closeWindow");
        expect(reservedUse("$mod+Tab", "mac")).toBe("switchApps");
        expect(reservedUse("$mod+Space", "mac")).toBe("spotlight");
        expect(reservedUse("Alt+F4", "windows")).toBe("closeWindow");
        expect(reservedUse("Alt+F4", "linux")).toBe("closeWindow");
        expect(reservedUse("Meta+E", "windows")).toBe("systemKey");
        expect(reservedUse("Meta+Shift+S", "linux")).toBe("systemKey");
    });

    it("leaves the app the keys the system doesn't take", () => {
        // $mod is Ctrl off macOS, and ⌃ on a Mac isn't ⌘
        expect(reservedUse("$mod+Q", "windows")).toBeUndefined();
        expect(reservedUse("$mod+Q", "linux")).toBeUndefined();
        expect(reservedUse("Control+Q", "mac")).toBeUndefined();
        expect(reservedUse("Control+H", "mac")).toBeUndefined();
        expect(reservedUse("$mod+Shift+H", "mac")).toBeUndefined();
        expect(reservedUse("Alt+F4", "mac")).toBeUndefined();
        expect(reservedUse("F4", "windows")).toBeUndefined();
        expect(reservedUse("Q", "mac")).toBeUndefined();
    });

    it("names the Win / Super key as each system does", () => {
        expect(systemKeyCap("windows")).toBe("Win");
        expect(systemKeyCap("linux")).toBe("Super");
        expect(reservedBindingCaps("Meta+E", "windows")).toEqual(["Win", "E"]);
        expect(reservedBindingCaps("Meta+E", "linux")).toEqual(["Super", "E"]);
        expect(reservedBindingCaps("$mod+Q", "mac")).toEqual(["⌘", "Q"]);
    });

    it("lists only well-formed bindings", () => {
        for (const os of SYSTEMS) {
            for (const { binding } of RESERVED_KEYS[os]) {
                expect(() => parseBinding(binding)).not.toThrow();
            }
        }
    });

    it("ships no default key that any system keeps for itself", () => {
        const reserved = SYSTEMS.flatMap((os) =>
            ACTION_IDS.flatMap((id) =>
                ACTIONS[id].defaultBindings
                    .filter((binding) => reservedUse(binding, os))
                    .map((binding) => `${os}: ${id} ${binding}`),
            ),
        );
        expect(reserved).toEqual([]);
    });
});
