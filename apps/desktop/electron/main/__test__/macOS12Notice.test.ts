// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    FORCE_MACOS_12_NOTICE_ENV,
    shouldShowMacOS12Notice,
    type MacOS12NoticeInput,
} from "../macOS12Notice";

const base: MacOS12NoticeInput = {
    platform: "darwin",
    systemVersion: "12.7.6",
    osRelease: "21.6.0",
    isPackaged: true,
    env: {},
};

describe("shouldShowMacOS12Notice", () => {
    it("shows on macOS 12", () => {
        expect(shouldShowMacOS12Notice(base)).toBe(true);
        expect(
            shouldShowMacOS12Notice({
                ...base,
                systemVersion: "12.0",
                osRelease: "21.0.1",
            }),
        ).toBe(true);
    });

    it.each([
        ["11.7.10", "20.6.0"],
        ["13.6.9", "22.6.0"],
        ["14.7", "23.6.0"],
        ["15.1", "24.1.0"],
        ["26.0", "25.0.0"],
    ])("doesn't show on macOS %s", (systemVersion, osRelease) => {
        expect(
            shouldShowMacOS12Notice({ ...base, systemVersion, osRelease }),
        ).toBe(false);
    });

    it("reads the Darwin version when the macOS version is unknown or 10.16", () => {
        expect(shouldShowMacOS12Notice({ ...base, systemVersion: "" })).toBe(
            true,
        );
        expect(
            shouldShowMacOS12Notice({ ...base, systemVersion: "10.16" }),
        ).toBe(true);
        expect(
            shouldShowMacOS12Notice({
                ...base,
                systemVersion: "10.16",
                osRelease: "22.1.0",
            }),
        ).toBe(false);
    });

    it.each([
        ["win32", "10.0.22631", "10.0.22631"],
        ["linux", "6.12.0", "6.12.0"],
        // A Linux 21.x kernel version mustn't read as Darwin 21
        ["linux", "", "21.0.0"],
    ] as const)("doesn't show on %s", (platform, systemVersion, osRelease) => {
        expect(
            shouldShowMacOS12Notice({
                ...base,
                platform,
                systemVersion,
                osRelease,
            }),
        ).toBe(false);
    });

    it("can be forced on in a development build", () => {
        expect(
            shouldShowMacOS12Notice({
                ...base,
                platform: "linux",
                systemVersion: "6.12.0",
                osRelease: "6.12.0",
                isPackaged: false,
                env: { [FORCE_MACOS_12_NOTICE_ENV]: "1" },
            }),
        ).toBe(true);
    });

    it("ignores the force switch in a packaged app", () => {
        expect(
            shouldShowMacOS12Notice({
                ...base,
                systemVersion: "15.1",
                osRelease: "24.1.0",
                env: { [FORCE_MACOS_12_NOTICE_ENV]: "1" },
            }),
        ).toBe(false);
    });
});
