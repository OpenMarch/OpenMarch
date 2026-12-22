/**
 * The main process's first module. `--mcp-stdio` makes the app the agents relay (ADR 0022,
 * Implementation notes > Socket and relay): it is checked here, before the app's own startup runs
 * (no single-instance lock, no window, no GPU or Dock setup), and from here on all console output
 * goes to stderr, so stdout carries only MCP messages. Anything else starts the app.
 */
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
} else {
    void import("./index");
}
