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
const { app, dialog } = require("electron") as typeof import("electron");

const RELAY_FLAG = "--mcp-stdio";

/**
 * Ends the process when what it is for couldn't load. Left running, the app would hold the lock
 * with no window, and every later launch would quit without a word; the relay's client would wait
 * for an answer that never comes.
 */
function quitAfterFailedLoad(error: unknown) {
    console.error("OpenMarch couldn't start:", error);
    app.exit(1);
}

if (process.argv.includes(RELAY_FLAG)) {
    // On Linux the client's command also passes `--ozone-platform=headless`, so the relay runs
    // with no display; it is too late to set that from here
    const toStderr = (...args: unknown[]) => console.error(...args);
    console.log = toStderr;
    console.info = toStderr;
    console.debug = toStderr;
    console.warn = toStderr;
    import("./agents/relayMain")
        .then(({ runRelayFromElectron }) => runRelayFromElectron())
        .catch(quitAfterFailedLoad);
} else if (app.requestSingleInstanceLock()) {
    // Loads before Electron's `ready`: the build makes this a `require` in a microtask, and those
    // run before Electron starts its event loop
    import("./index").catch((error: unknown) => {
        // In English: the translations are part of the app that didn't load
        dialog.showErrorBox("OpenMarch couldn't start", String(error));
        quitAfterFailedLoad(error);
    });
} else {
    // Before `ready` this ends the process here, without starting the rest of Chromium
    app.exit(0);
}
