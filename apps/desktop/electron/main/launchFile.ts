/**
 * The show asked for from outside the app before startup has chosen which show to open: by macOS
 * (`open-file`), as when a double-click in Finder launches the app, or by a second launch on
 * Windows or Linux (`second-instance`). Startup opens it after it clears the working
 * copies and save snapshots an earlier run left. Opening it on arrival raced that clean-up, which
 * deleted the working copy the open had just made ("unable to open database file").
 */
export interface LaunchFile {
    /**
     * Keeps `path` for startup to open and returns true, or returns false once startup has chosen
     * its show, when the caller opens it now. The last file asked for wins: startup opens one.
     * When several shows are opened together from Finder, macOS sends them in no fixed order,
     * so which one opens isn't defined; the app holds one show at a time either way.
     */
    holdForStartup(path: string): boolean;
    /** Startup's choice: the file held, if any. Every later file is opened when it arrives. */
    takeAtStartup(): string | null;
}

export function createLaunchFile(): LaunchFile {
    let held: string | null = null;
    let startupHasChosen = false;
    return {
        holdForStartup(path) {
            if (startupHasChosen) return false;
            held = path;
            return true;
        },
        takeAtStartup() {
            startupHasChosen = true;
            const path = held;
            held = null;
            return path;
        },
    };
}
