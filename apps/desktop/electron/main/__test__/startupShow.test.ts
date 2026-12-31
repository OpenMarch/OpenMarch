import { describe, expect, it } from "vitest";
import { startupShowToOpen } from "../startupShow";

const pageEra = (path: string) => path.includes("old");

describe("startupShowToOpen", () => {
    it("reopens the show from the last session", () => {
        expect(
            startupShowToOpen({
                remembered: "/shows/new.dots",
                fromLaunch: undefined,
                isPageEraFile: pageEra,
            }),
        ).toEqual({
            path: "/shows/new.dots",
            forgetRemembered: false,
            askedFor: false,
        });
    });

    it("doesn't reopen a 0.1 show after an update, and forgets it", () => {
        expect(
            startupShowToOpen({
                remembered: "/shows/old.dots",
                fromLaunch: undefined,
                isPageEraFile: pageEra,
            }),
        ).toEqual({ path: "", forgetRemembered: true, askedFor: false });
    });

    it("opens a 0.1 show the person launched the app with", () => {
        expect(
            startupShowToOpen({
                remembered: "/shows/new.dots",
                fromLaunch: "/shows/old.dots",
                isPageEraFile: pageEra,
            }),
        ).toEqual({
            path: "/shows/old.dots",
            forgetRemembered: false,
            askedFor: true,
        });
    });

    it("opens nothing when there's nothing to open", () => {
        expect(
            startupShowToOpen({
                remembered: undefined,
                fromLaunch: undefined,
                isPageEraFile: pageEra,
            }),
        ).toEqual({ path: "", forgetRemembered: false, askedFor: false });
    });
});
