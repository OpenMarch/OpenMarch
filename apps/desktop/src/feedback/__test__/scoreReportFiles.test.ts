import { describe, expect, it } from "vitest";
import { scoreFileProblem, scoreUpload } from "../scoreReportFiles";
import { MAX_SCORE_FILE_BYTES } from "../reportDraft";

const bytes = (n: number) => new ArrayBuffer(n);

describe("scoreFileProblem", () => {
    it("takes the files MusicXML import reads, whatever the case of the extension", () => {
        expect(scoreFileProblem("Fall Show.mxl", 10)).toBeNull();
        expect(scoreFileProblem("Fall Show.MusicXML", 10)).toBeNull();
        expect(scoreFileProblem("score.XML", 10)).toBeNull();
    });

    it("refuses other kinds of file", () => {
        expect(scoreFileProblem("score.pdf", 10)).toBe("type");
        expect(scoreFileProblem("score.mid", 10)).toBe("type");
        expect(scoreFileProblem("score.mxl.zip", 10)).toBe("type");
        expect(scoreFileProblem("no-extension", 10)).toBe("type");
        expect(scoreFileProblem("score.toString", 10)).toBe("type");
    });

    it("refuses a score over the server's 50 MB cap", () => {
        expect(MAX_SCORE_FILE_BYTES).toBe(50 * 1024 * 1024);
        expect(scoreFileProblem("a.mxl", MAX_SCORE_FILE_BYTES)).toBeNull();
        expect(scoreFileProblem("a.mxl", MAX_SCORE_FILE_BYTES + 1)).toBe(
            "size",
        );
    });
});

describe("scoreUpload", () => {
    it("names the upload score.<ext>, never the file's own name, with its MusicXML type", () => {
        expect(
            scoreUpload({ name: "Lincoln High 2026.mxl", bytes: bytes(4) }),
        ).toEqual({
            filename: "score.mxl",
            contentType: "application/vnd.recordare.musicxml",
        });
        expect(
            scoreUpload({ name: "Lincoln High.MUSICXML", bytes: bytes(4) }),
        ).toEqual({
            filename: "score.musicxml",
            contentType: "application/vnd.recordare.musicxml+xml",
        });
        expect(scoreUpload({ name: "part.xml", bytes: bytes(4) })).toEqual({
            filename: "score.xml",
            contentType: "application/xml",
        });
    });

    it("refuses a file that can't be sent", () => {
        expect(scoreUpload({ name: "a.pdf", bytes: bytes(4) })).toBeNull();
        expect(
            scoreUpload({
                name: "a.mxl",
                bytes: bytes(MAX_SCORE_FILE_BYTES + 1),
            }),
        ).toBeNull();
    });
});
