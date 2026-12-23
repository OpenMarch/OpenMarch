/**
 * The main process's first module. It decides what this process is before any of the app's own
 * startup loads:
 *
 * - `--mcp-stdio` makes it the agents relay (ADR 0022, Implementation notes > Socket and relay):
 *   no single-instance lock, no window, no GPU or Dock setup, and from here on all console output
 *   goes to stderr, so stdout carries only MCP messages.
 * - When OpenMarch is already running, it quits at once. On Windows and Linux a sign-in link
 *   reaches the running app through such a second process: asking for the lock passes on its
 *   command line. Loading the app first made that slow, and sometimes lost it (#1110).
 * - Anything else starts the app, which now holds the lock.
 *
 * The lock belongs to the user data folder, so nothing may change the app's name or `userData`
 * after this.
 *
 * Keep this one file, with no static `import`. With one, the bundler makes it load a 4 MB chunk of
 * the app first, for a helper it keeps there; `vite.main.mjs` fails the build if that happens.
 */
const { app } = require("electron") as typeof import("electron");

const RELAY_FLAG = "--mcp-stdio";

if (process.argv.includes(RELAY_FLAG)) {
    // On Linux the client's command also passes `--ozone-platform=headless`, so the relay runs
    // with no display; it is too late to set that from here
    const toStderr = (...args: unknown[]) => console.error(...args);
    console.log = toStderr;
    console.info = toStderr;
    console.debug = toStderr;
    console.warn = toStderr;
    void import("./agents/relayMain").then(({ runRelayFromElectron }) =>
        runRelayFromElectron(),
    );
} else if (app.requestSingleInstanceLock()) {
    // Loads before Electron's `ready`: the build makes this a `require` in a microtask, and those
    // run before Electron starts its event loop
    void import("./index");
} else {
    // Before `ready` this ends the process here, without starting the rest of Chromium
    app.exit(0);
}
