import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";

/**
 * `connection.json` in the agents folder (ADR 0022, Implementation notes > URL route): the URL
 * route's port and token, the app's version and its process id. It is where the token is kept until
 * the person presses New token; it isn't encrypted at rest. Never log it or its token.
 */

export const CONNECTION_FILE = "connection.json";

export interface ConnectionInfo {
    readonly port: number;
    readonly token: string;
    readonly version: string;
    readonly pid: number;
}

/** A new token: 256 random bits, URL-safe */
export function newToken(): string {
    return randomBytes(32).toString("base64url");
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function isToken(value: unknown): value is string {
    return typeof value === "string" && TOKEN_SHAPE.test(value);
}

/** The token kept in `folder`'s `connection.json`, or null when there is none or it is damaged */
export function readToken(folder: string): string | null {
    try {
        const parsed = JSON.parse(
            fs.readFileSync(join(folder, CONNECTION_FILE), "utf8"),
        ) as { token?: unknown };
        return isToken(parsed.token) ? parsed.token : null;
    } catch {
        return null;
    }
}

/**
 * One of Windows's own tools, by its full path: a `whoami` earlier on `PATH`, such as the one Git for
 * Windows installs, takes other arguments
 */
const system32 = (tool: string) =>
    join(process.env.SystemRoot ?? "C:\\Windows", "System32", tool);

/** Restricts `path` to its owner on Windows, as Jupyter does its runtime files */
function ownerOnlyOnWindows(path: string): void {
    const sid = execFileSync(
        system32("whoami.exe"),
        ["/user", "/fo", "csv", "/nh"],
        {
            encoding: "utf8",
            windowsHide: true,
        },
    )
        .trim()
        .split(",")
        .pop()
        ?.replace(/"/g, "");
    if (!sid || !/^S-\d-(\d+-){1,14}\d+$/.test(sid))
        throw new Error("Couldn't read the user's SID");
    execFileSync(
        system32("icacls.exe"),
        [path, "/inheritance:r", "/grant:r", `*${sid}:F`],
        {
            windowsHide: true,
            stdio: "ignore",
        },
    );
}

/**
 * Writes `info` to `folder`'s `connection.json`: into a new temp file opened with the exclusive
 * flag and mode `0600` (owner-only on Windows too), checked, then renamed into place. Throws if any
 * step fails; the URL route doesn't start then.
 */
export function writeConnectionFile(
    folder: string,
    info: ConnectionInfo,
): void {
    const target = join(folder, CONNECTION_FILE);
    const temp = join(
        folder,
        `.${CONNECTION_FILE}.${process.pid}.${randomBytes(6).toString("hex")}`,
    );
    const text = `${JSON.stringify(info, null, 4)}\n`;
    let fd: number | undefined;
    try {
        fd = fs.openSync(temp, "wx", 0o600);
        if (process.platform === "win32") ownerOnlyOnWindows(temp);
        fs.writeSync(fd, text);
        fs.fsyncSync(fd);
        const stat = fs.fstatSync(fd);
        if (process.platform !== "win32") {
            if ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())
                throw new Error("The connection file isn't owner-only");
        }
        fs.closeSync(fd);
        fd = undefined;
        if (fs.readFileSync(temp, "utf8") !== text)
            throw new Error("The connection file didn't read back the same");
        fs.renameSync(temp, target);
    } catch (error) {
        if (fd !== undefined) fs.closeSync(fd);
        fs.rmSync(temp, { force: true });
        throw error;
    }
}
