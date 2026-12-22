/**
 * The launch page's note that updates for macOS 12 Monterey end: Electron 44
 * and later (Chromium) drop macOS 12, so after the move past Electron 43 in
 * January 2027 those Macs keep their last OpenMarch and get no new versions.
 */

/**
 * Asks the main process whether to show the note (renderer → main,
 * `invoke`, answers a boolean).
 */
export const MACOS_12_NOTICE_CHANNEL = "system:macos12-notice";

/**
 * Set to `1` to show the note on any system, so it can be checked and
 * captured in screenshots away from a Mac. Honored only when the app isn't packaged.
 */
export const FORCE_MACOS_12_NOTICE_ENV = "OPENMARCH_FORCE_MACOS12_NOTICE";

export interface MacOS12NoticeInput {
    platform: NodeJS.Platform;
    /** `process.getSystemVersion()`: "12.7.6" on macOS 12 */
    systemVersion: string;
    /** `os.release()`, the Darwin version: "21.6.0" on macOS 12 */
    osRelease: string;
    /** Whether the app is packaged (`app.isPackaged`) */
    isPackaged: boolean;
    env: Record<string, string | undefined>;
}

function majorVersion(version: string): number | undefined {
    const major = Number.parseInt(version.split(".")[0] ?? "", 10);
    return Number.isFinite(major) ? major : undefined;
}

/**
 * True only on macOS 12 (Darwin 21), or when a development build forces it.
 * The macOS version decides; the Darwin version is the fallback when the
 * system version can't be read, or reads "10.16" (what macOS 11 and later
 * report to apps built against an old SDK).
 */
export function shouldShowMacOS12Notice({
    platform,
    systemVersion,
    osRelease,
    isPackaged,
    env,
}: MacOS12NoticeInput): boolean {
    if (!isPackaged && env[FORCE_MACOS_12_NOTICE_ENV] === "1") return true;
    if (platform !== "darwin") return false;
    const macOS = majorVersion(systemVersion);
    if (macOS !== undefined && macOS !== 10) return macOS === 12;
    return majorVersion(osRelease) === 21;
}
