import { app } from "electron";
import { spawn } from "node:child_process";

/** Waits for the process in $0 to exit, then runs the command in $@ */
const WAIT_THEN_RUN =
    'while kill -0 "$0" 2>/dev/null; do sleep 0.2; done; exec "$@"';

/**
 * Opens OpenMarch again once this process exits, like `app.relaunch`. The caller still quits.
 *
 * Linux: Electron's `app.relaunch` starts the new app with the kernel's "no new privileges"
 * flag set, so it can never run anything as root again: a .deb's next update then fails,
 * because its install runs through pkexec. A detached shell that waits for this process to
 * exit and then starts the app keeps the flag off (fork #1731).
 */
export function relaunchApp(
    options: { execPath?: string; args?: string[] } = {},
): void {
    if (process.platform !== "linux") {
        app.relaunch(options);
        return;
    }
    const execPath = options.execPath ?? process.execPath;
    const args = options.args ?? process.argv.slice(1);
    spawn(
        "/bin/sh",
        ["-c", WAIT_THEN_RUN, String(process.pid), execPath, ...args],
        { detached: true, stdio: "ignore" },
    ).unref();
}
