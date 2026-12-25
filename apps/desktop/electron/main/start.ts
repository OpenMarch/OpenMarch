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
 * Keep this one file, with no static `import` or `export`. With one, the bundler makes it load
 * another chunk first, for a helper it keeps there; `vite.main.mjs` fails the build if that
 * happens.
 */
const { app, dialog } = require("electron") as typeof import("electron");

const RELAY_FLAG = "--mcp-stdio";

/**
 * Ends the process when the app couldn't load. Left running, it would hold the lock with no window,
 * and every later launch would quit without a word.
 */
async function quitAfterFailedLoad(error: unknown) {
    try {
        console.error("OpenMarch couldn't start:", error);
        // First, so a launch while the message is open (after an update, say) can start
        app.releaseSingleInstanceLock();
        // On Linux this only writes to the terminal, as Electron isn't ready yet
        if (!process.env.PLAYWRIGHT_SESSION)
            dialog.showErrorBox(
                // i18n-ignore: the translations are part of the app that didn't load
                "OpenMarch couldn't start",
                error instanceof Error ? error.message : String(error),
            );
        const { reportFailedLoad } = await import("./reportFailedLoad");
        await reportFailedLoad(error);
    } catch {
        // Reporting the failure failed too: quitting still matters
    } finally {
        app.exit(1);
    }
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
        .catch((error: unknown) => {
            // Its client would wait for an answer that never comes
            console.error("OpenMarch relay couldn't start:", error);
            app.exit(1);
        });
} else if (app.requestSingleInstanceLock()) {
    // Loads before Electron's `ready`: the build makes this a `require` in a microtask, and those
    // run before Electron starts its event loop
    import("./index").catch(quitAfterFailedLoad);
} else {
    // Before `ready` this ends the process here, without starting the rest of Chromium
    app.exit(0);
}
