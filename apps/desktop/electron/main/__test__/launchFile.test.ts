import { describe, expect, it } from "vitest";
import { createLaunchFile } from "../launchFile";

describe("createLaunchFile", () => {
    it("holds a file macOS sends before startup chooses its show", () => {
        const launchFile = createLaunchFile();
        expect(launchFile.holdForStartup("/shows/Part1.dots")).toBe(true);
        expect(launchFile.takeAtStartup()).toBe("/shows/Part1.dots");
    });

    it("gives startup the last file asked for", () => {
        const launchFile = createLaunchFile();
        launchFile.holdForStartup("/shows/Part1.dots");
        launchFile.holdForStartup("/shows/Part2.dots");
        expect(launchFile.takeAtStartup()).toBe("/shows/Part2.dots");
    });

    it("has nothing for startup when the app launched on its own", () => {
        expect(createLaunchFile().takeAtStartup()).toBeNull();
    });

    it("lets files that arrive after startup has chosen open straight away", () => {
        const launchFile = createLaunchFile();
        launchFile.takeAtStartup();
        expect(launchFile.holdForStartup("/shows/Part1.dots")).toBe(false);
        expect(launchFile.takeAtStartup()).toBeNull();
    });
});
