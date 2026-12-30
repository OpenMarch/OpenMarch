import { afterEach, describe, expect, it, vi } from "vitest";
import { relaunchApp } from "../relaunch";

const { relaunch, spawn, unref } = vi.hoisted(() => {
    const unref = vi.fn();
    return { relaunch: vi.fn(), unref, spawn: vi.fn(() => ({ unref })) };
});
vi.mock("electron", () => ({
    app: { relaunch },
    default: { app: { relaunch } },
}));
vi.mock("node:child_process", () => ({ spawn, default: { spawn } }));

const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
const setPlatform = (value: string) =>
    Object.defineProperty(process, "platform", { value });

describe("relaunchApp", () => {
    afterEach(() => {
        Object.defineProperty(process, "platform", platform);
        vi.clearAllMocks();
    });

    it("on Linux, starts the app from a detached shell once this process exits", () => {
        setPlatform("linux");
        relaunchApp({ execPath: "/opt/OpenMarch/openmarch", args: ["--a"] });

        expect(relaunch).not.toHaveBeenCalled();
        expect(spawn).toHaveBeenCalledWith(
            "/bin/bash",
            [
                "-c",
                expect.stringContaining('kill -0 "$0"'),
                String(process.pid),
                "/opt/OpenMarch/openmarch",
                "--a",
            ],
            { detached: true, stdio: "ignore" },
        );
        expect(unref).toHaveBeenCalled();
    });

    it("on Linux, reuses this app's path and arguments by default", () => {
        setPlatform("linux");
        relaunchApp();

        const args = (spawn.mock.calls[0] as unknown as [string, string[]])[1];
        expect(args.slice(3)).toEqual([
            process.execPath,
            ...process.argv.slice(1),
        ]);
    });

    it.each(["linux", "win32"])(
        "on %s, leaves out the show this app was launched with",
        (name) => {
            setPlatform(name);
            const argv = process.argv;
            process.argv = [argv[0]!, "--a", "/shows/First Show.dots", "--b"];
            try {
                relaunchApp();
            } finally {
                process.argv = argv;
            }

            const calls = [...relaunch.mock.calls, ...spawn.mock.calls];
            const sent = JSON.stringify(calls);
            expect(sent).toMatch(/"--a","--b"/);
            expect(sent).not.toContain("First Show");
        },
    );

    it("elsewhere, uses Electron's relaunch", () => {
        setPlatform("darwin");
        relaunchApp({ args: [] });

        expect(relaunch).toHaveBeenCalledWith({ args: [] });
        expect(spawn).not.toHaveBeenCalled();
    });
});
