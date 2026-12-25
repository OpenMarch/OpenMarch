import { join, resolve } from "path";
import { pathToFileURL } from "url";
import { describe, expect, it } from "vitest";
import { showArgument } from "../showArgument";

const folder = resolve("/shows");
const show = join(folder, "Fall Show 100%.dots");

describe("the show a launch asks for", () => {
    it("is the .dots file among the arguments", () => {
        expect(
            showArgument(["openmarch", "--no-sandbox", show, "x.txt"], "/"),
        ).toBe(show);
    });

    it("is read from the address a Linux file manager passes", () => {
        expect(showArgument(["openmarch", pathToFileURL(show).href], "/")).toBe(
            show,
        );
    });

    it("is read from an address with one slash", () => {
        const address = pathToFileURL(show).href.replace("file:///", "file:/");
        expect(showArgument(["openmarch", address], "/")).toBe(show);
    });

    it("is found from the folder the launch was made in", () => {
        expect(showArgument(["openmarch", "Fall Show 100%.dots"], folder)).toBe(
            show,
        );
    });

    it("may end in .DOTS", () => {
        expect(showArgument(["openmarch", "A.DOTS"], folder)).toBe(
            join(folder, "A.DOTS"),
        );
    });

    it("is none without one, or with an address that isn't a file here", () => {
        for (const argument of [
            ".",
            "openmarch://auth/callback?code=a.dots",
            "--open=a.dots",
            "file://%zz/a.dots",
        ])
            expect(
                showArgument(["openmarch", argument], folder),
                argument,
            ).toBeUndefined();
    });
});
