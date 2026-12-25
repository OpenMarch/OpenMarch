import { afterEach, describe, expect, it, vi } from "vitest";
import { appleTouchDeviceName, hasOpfs, isAppleTouchDevice } from "../device";
import { touchSafeAccept } from "../fileAccept";

const ipadOs = {
    userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
    maxTouchPoints: 5,
};
const mac = { ...ipadOs, maxTouchPoints: 0 };
const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" };
const android = {
    userAgent: "Mozilla/5.0 (Linux; Android 14)",
    maxTouchPoints: 5,
};

describe("isAppleTouchDevice", () => {
    it("knows iPadOS Safari, which says it is a Mac with touch", () => {
        expect(isAppleTouchDevice(ipadOs)).toBe(true);
        expect(isAppleTouchDevice(iphone)).toBe(true);
    });
    it("leaves Macs and other tablets out", () => {
        expect(isAppleTouchDevice(mac)).toBe(false);
        expect(isAppleTouchDevice(android)).toBe(false);
    });
    it("is the check the file pickers use", () => {
        expect(touchSafeAccept(".csv", ipadOs)).toBe("");
        expect(touchSafeAccept(".csv", android)).toBe(".csv");
    });
});

describe("appleTouchDeviceName", () => {
    it("names the device the person is holding", () => {
        expect(appleTouchDeviceName(iphone)).toBe("iPhone");
        expect(
            appleTouchDeviceName(ipadOs, { width: 1024, height: 1366 }),
        ).toBe("iPad");
        expect(
            appleTouchDeviceName({
                userAgent: "Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X)",
            }),
        ).toBe("iPad");
        expect(
            appleTouchDeviceName({
                userAgent: "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_8)",
            }),
        ).toBe("iPod");
    });
    it("tells an iPhone asking for desktop websites from an iPad by its screen", () => {
        // Both say they are a Mac. The largest iPhone, on its side, and the smallest iPad
        expect(appleTouchDeviceName(ipadOs, { width: 956, height: 440 })).toBe(
            "iPhone",
        );
        expect(appleTouchDeviceName(ipadOs, { width: 744, height: 1133 })).toBe(
            "iPad",
        );
    });
    it("has no name for Macs and other tablets", () => {
        expect(appleTouchDeviceName(mac)).toBeNull();
        expect(appleTouchDeviceName(android)).toBeNull();
    });
});

describe("hasOpfs", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("needs workers and the origin private file system", () => {
        vi.stubGlobal("Worker", function Worker() {});
        vi.stubGlobal("navigator", {
            ...navigator,
            storage: { getDirectory: async () => ({}) },
        });
        expect(hasOpfs()).toBe(true);
    });

    it("is false without the file system", () => {
        vi.stubGlobal("Worker", function Worker() {});
        vi.stubGlobal("navigator", { ...navigator, storage: undefined });
        expect(hasOpfs()).toBe(false);
    });
});
