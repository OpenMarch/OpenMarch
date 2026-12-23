import { describe, expect, it } from "vitest";
import {
    DRILL_FILE_ACCEPT,
    drillFileProblem,
    drillUpload,
} from "../drillReportFiles";
import { MAX_DRILL_CHART_BYTES, MAX_DRILL_FILE_BYTES } from "../reportDraft";

const bytes = (n: number) => new ArrayBuffer(n);

describe("drillFileProblem", () => {
    it("takes .3dz and .drl drills, and PDFs or pictures as charts", () => {
        expect(drillFileProblem("drill_file", "Fall Show.3DZ", 10)).toBeNull();
        expect(drillFileProblem("drill_file", "show.drl", 10)).toBeNull();
        expect(drillFileProblem("drill_file", "show.pdf", 10)).toBe("type");
        expect(drillFileProblem("coordinate_sheets", "a.pdf", 10)).toBeNull();
        expect(drillFileProblem("drill_charts", "page 4.JPG", 10)).toBeNull();
        expect(drillFileProblem("drill_charts", "charts.docx", 10)).toBe(
            "type",
        );
        expect(drillFileProblem("drill_charts", "no-extension", 10)).toBe(
            "type",
        );
    });

    it("refuses files over the server's caps", () => {
        expect(
            drillFileProblem("drill_file", "a.3dz", MAX_DRILL_FILE_BYTES),
        ).toBeNull();
        expect(
            drillFileProblem("drill_file", "a.3dz", MAX_DRILL_FILE_BYTES + 1),
        ).toBe("size");
        expect(
            drillFileProblem(
                "coordinate_sheets",
                "a.pdf",
                MAX_DRILL_CHART_BYTES + 1,
            ),
        ).toBe("size");
    });
});

describe("drillUpload", () => {
    it("names uploads by slot, not by the file's own name", () => {
        expect(
            drillUpload({
                slot: "drill_file",
                name: "Lincoln High 2026.3dz",
                bytes: bytes(4),
            }),
        ).toEqual({
            filename: "drill.3dz",
            contentType: "application/octet-stream",
        });
        expect(
            drillUpload({
                slot: "coordinate_sheets",
                name: "Lincoln coords.PDF",
                bytes: bytes(4),
            }),
        ).toEqual({
            filename: "coordinate-sheets.pdf",
            contentType: "application/pdf",
        });
    });

    it("refuses a file that can't go in its slot, or an unknown slot", () => {
        expect(
            drillUpload({ slot: "drill_file", name: "a.pdf", bytes: bytes(4) }),
        ).toBeNull();
        expect(
            drillUpload({
                slot: "show_file" as never,
                name: "a.3dz",
                bytes: bytes(4),
            }),
        ).toBeNull();
    });
});

describe("DRILL_FILE_ACCEPT", () => {
    it("offers every kind of drill file the app reads", () => {
        expect(DRILL_FILE_ACCEPT.split(",").sort()).toEqual([
            ".3dj",
            ".3dz",
            ".drl",
        ]);
    });
});
