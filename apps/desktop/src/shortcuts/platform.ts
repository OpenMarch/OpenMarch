export function isMacPlatform(): boolean {
    if (
        typeof window !== "undefined" &&
        window.electron?.isMacOS !== undefined
    ) {
        return window.electron.isMacOS;
    }
    return typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
}

/** The operating systems the shortcut tables tell apart. */
export type ShortcutOS = "mac" | "windows" | "linux";

/** The running system, for shortcuts: macOS, Windows, or anything else as Linux. */
export function currentShortcutOS(): ShortcutOS {
    if (isMacPlatform()) return "mac";
    const nav = typeof navigator === "undefined" ? undefined : navigator;
    if (/Win/.test(nav?.platform ?? "") || /Windows/.test(nav?.userAgent ?? ""))
        return "windows";
    return "linux";
}
