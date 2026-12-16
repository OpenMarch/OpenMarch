import * as fs from "node:fs";
import { join } from "node:path";

/**
 * The `agents` folder in the app's user data (ADR 0022, Implementation notes > Socket and relay):
 * owner-only (`0700`), holding the socket the relay connects to and `connection.json` for the URL
 * route. Nothing else is created for agents.
 */

export const AGENTS_FOLDER = "agents";
export const SOCKET_NAME = "mcp.sock";

/**
 * The longest Unix socket path the system takes: `sun_path` is 104 bytes on macOS and 108 on
 * Linux, with its terminating zero
 */
const SOCKET_PATH_MAX = process.platform === "darwin" ? 103 : 107;

export function agentsFolderPath(userData: string): string {
    return join(userData, AGENTS_FOLDER);
}

export function socketPathIn(folder: string): string {
    return join(folder, SOCKET_NAME);
}

/** Whether `path` fits in a Unix socket address */
export function socketPathFits(path: string): boolean {
    return Buffer.byteLength(path) <= SOCKET_PATH_MAX;
}

/** Why the folder can't be used */
export class AgentsFolderError extends Error {
    constructor(
        readonly reason:
            | "not_a_folder"
            | "not_owned"
            | "not_private"
            | "unsupported",
    ) {
        super(`The agents folder can't be used: ${reason}`);
        this.name = "AgentsFolderError";
    }
}

const currentUid = (): number | undefined => process.getuid?.();

/**
 * Checks that `folder` is a real folder (not a symlink), owned by this user, that only this user
 * can open. Throws `AgentsFolderError` otherwise. Not on Windows, which has no socket route yet.
 */
export function checkOwnerOnlyFolder(folder: string): void {
    const uid = currentUid();
    if (uid === undefined) throw new AgentsFolderError("unsupported");
    const stat = fs.lstatSync(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink())
        throw new AgentsFolderError("not_a_folder");
    if (stat.uid !== uid) throw new AgentsFolderError("not_owned");
    if ((stat.mode & 0o077) !== 0) throw new AgentsFolderError("not_private");
}

/**
 * Makes the `agents` folder if it is missing, with mode `0700`, and makes an existing one
 * owner-only again. Then checks it (`checkOwnerOnlyFolder`). macOS and Linux only.
 */
export function ensureAgentsFolder(folder: string): void {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(folder);
    if (
        stat.isDirectory() &&
        !stat.isSymbolicLink() &&
        stat.uid === currentUid() &&
        (stat.mode & 0o077) !== 0
    )
        fs.chmodSync(folder, 0o700);
    checkOwnerOnlyFolder(folder);
}

/** What the relay finds at the socket's path */
export type SocketCheck = "ok" | "missing" | "not_owned";

/**
 * Whether the socket at `path` is one this user's OpenMarch made: a socket, owned by this user,
 * in an owner-only folder owned by this user. The relay checks this before it sends anything.
 */
export function checkSocket(path: string, folder: string): SocketCheck {
    let stat: fs.Stats;
    try {
        checkOwnerOnlyFolder(folder);
        stat = fs.lstatSync(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return "missing";
        return "not_owned";
    }
    if (!stat.isSocket() || stat.uid !== currentUid()) return "not_owned";
    return "ok";
}
