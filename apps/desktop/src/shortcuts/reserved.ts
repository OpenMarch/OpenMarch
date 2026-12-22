import {
    canonicalBinding,
    formatBindingKeys,
    formatModifier,
    parseBinding,
    platformBinding,
} from "./bindings";
import type { ShortcutOS } from "./platform";

/** What the system does with a key it keeps for itself; each has its own refusal message. */
export type ReservedUse =
    | "quit"
    | "hideApp"
    | "hideOthers"
    | "minimize"
    | "closeWindow"
    | "switchApps"
    | "spotlight"
    | "systemKey";

/**
 * Keys each system takes before the app sees them, written with `Meta` for ⌘ / Win / Super.
 * Keep this to keys that never reach the app (fork #1492).
 */
export const RESERVED_KEYS: Readonly<
    Record<ShortcutOS, readonly { binding: string; use: ReservedUse }[]>
> = {
    mac: [
        { binding: "Meta+Q", use: "quit" },
        { binding: "Meta+H", use: "hideApp" },
        { binding: "Meta+Alt+H", use: "hideOthers" },
        { binding: "Meta+M", use: "minimize" },
        { binding: "Meta+W", use: "closeWindow" },
        { binding: "Meta+Tab", use: "switchApps" },
        { binding: "Meta+Space", use: "spotlight" },
    ],
    windows: [{ binding: "Alt+F4", use: "closeWindow" }],
    linux: [{ binding: "Alt+F4", use: "closeWindow" }],
};

/** Systems where every key with the Win / Super key (`Meta`) belongs to the system. */
const META_IS_SYSTEM_KEY: Readonly<Record<ShortcutOS, boolean>> = {
    mac: false,
    windows: true,
    linux: true,
};

/** What `os` uses `binding` for, or undefined when the app can have it. */
export function reservedUse(
    binding: string,
    os: ShortcutOS,
): ReservedUse | undefined {
    const target = platformBinding(binding, os === "mac");
    const entry = RESERVED_KEYS[os].find(
        (reserved) => canonicalBinding(reserved.binding) === target,
    );
    if (entry) return entry.use;
    if (
        META_IS_SYSTEM_KEY[os] &&
        parseBinding(target).modifiers.includes("Meta")
    )
        return "systemKey";
    return undefined;
}

/** The system's name, as the refusal message says it. Product names, not translated. */
export const OS_NAMES: Readonly<Record<ShortcutOS, string>> = {
    mac: "macOS",
    windows: "Windows",
    linux: "Linux",
};

/** The Win / Super key's cap: Linux calls it Super, where the app's key caps otherwise say Win. */
export function systemKeyCap(os: ShortcutOS): string {
    return os === "linux" ? "Super" : formatModifier("Meta", os === "mac");
}

/** A refused binding's caps, with the Win / Super key named as `os` names it. */
export function reservedBindingCaps(binding: string, os: ShortcutOS): string[] {
    const isMac = os === "mac";
    const winCap = formatModifier("Meta", isMac);
    return formatBindingKeys(binding, isMac).map((key) =>
        key === winCap ? systemKeyCap(os) : key,
    );
}
