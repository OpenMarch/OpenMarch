import { app } from "electron";
import { spawn } from "node:child_process";
import { showArgument } from "./showArgument";

/**
 * Closes every file this shell inherited but its standard ones (this app's open sockets,
 * such as a debugging port, would otherwise stay open in the new app), waits for the process
 * in $0 to exit, then runs the command in $@.
 */
const WAIT_THEN_RUN = [
    'for fd in /proc/$$/fd/*; do fd=${fd##*/}; [ "$fd" -gt 2 ] && eval "exec $fd>&-"; done',
    'while kill -0 "$0" 2>/dev/null; do sleep 0.2; done',
    'exec "$@"',
].join("; ");

/**
 * Opens OpenMarch again once this process exits, like `app.relaunch`. The caller still quits.
 * Without `args`, it gets this launch's own, except the show a double-click launched it with:
 * startup would open that one instead of the show open now.
 *
 * Linux: Electron's `app.relaunch` starts the new app with the kernel's "no new privileges"
 * flag set, so it can never run anything as root again: a .deb's next update then fails,
 * because its install runs through pkexec. A detached shell that waits for this process to
 * exit and then starts the app keeps the flag off (fork #1731). Bash, not sh: closing files
 * numbered above 9 needs it.
 */
export function relaunchApp(
    options: { execPath?: string; args?: string[] } = {},
): void {
    const args =
        options.args ??
        process.argv
            .slice(1)
            .filter((argument) => !showArgument([argument], "/"));
    if (process.platform !== "linux") {
        app.relaunch({ ...options, args });
        return;
    }
    const execPath = options.execPath ?? process.execPath;
    spawn(
        "/bin/bash",
        ["-c", WAIT_THEN_RUN, String(process.pid), execPath, ...args],
        { detached: true, stdio: "ignore" },
    ).unref();
}
