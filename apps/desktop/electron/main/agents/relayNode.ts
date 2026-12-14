// cspell:words mcpb MCPB anysphere deeplink
import { dirname } from "node:path";
import { runRelay } from "./relay";

/**
 * The relay as a plain Node script, for Claude Desktop's `.mcpb` bundle (ADR 0022, Implementation
 * notes > Socket and relay): the same relay as `OpenMarch --mcp-stdio`, run by the client's own
 * Node. The bundle is built at click time and passes this install's socket and the messages in
 * the app's language:
 *
 *     node relay.js --socket <path> --not-running <text> --connection-lost <text> --not-owned <text>
 *
 * Stdout carries only MCP messages.
 */

function argument(name: string): string | undefined {
    const index = process.argv.indexOf(name);
    return index >= 0 ? process.argv[index + 1] : undefined;
}

const toStderr = (...args: unknown[]) => console.error(...args);
console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;
console.warn = toStderr;

const socketPath = argument("--socket");
if (!socketPath) {
    process.stderr.write("OpenMarch relay: no --socket given\n");
    process.exit(2);
}

void runRelay({
    stdin: process.stdin,
    stdout: process.stdout,
    log: (message) => process.stderr.write(`OpenMarch relay: ${message}\n`),
    folder: dirname(socketPath),
    socketPath,
    messages: {
        notRunning:
            argument("--not-running") ??
            "Open OpenMarch and turn on AI agents in Settings > Experimental.", // i18n-ignore: fallback when the bundle passes none
        connectionLost:
            argument("--connection-lost") ??
            "The connection to OpenMarch dropped. Read the show before trying again.", // i18n-ignore: fallback
        notOwned:
            argument("--not-owned") ??
            "OpenMarch's agent connection belongs to another account.", // i18n-ignore: fallback
    },
}).then((code) => process.exit(code));
