// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseCsv } from "../csvFile";

describe("parseCsv", () => {
    it("handles quotes, doubled quotes, embedded newlines, CRLF and a BOM", () => {
        const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"l1\nl2",z\n');
        expect(rows.map((r) => r.cells)).toEqual([
            ["a", "b"],
            ["x, y", 'say "hi"'],
            ["l1\nl2", "z"],
        ]);
        expect(rows.map((r) => r.line)).toEqual([1, 2, 3]);
    });

    it("skips blank lines", () => {
        expect(parseCsv("a\n\n,\nb")).toHaveLength(2);
    });

    it("keeps a quote inside a cell, without swallowing what follows", () => {
        expect(parseCsv('a,b\n1,6" step\n2,x\n').map((r) => r.cells)).toEqual([
            ["a", "b"],
            ["1", '6" step'],
            ["2", "x"],
        ]);
    });

    it("marks a row whose quoted cell isn't closed, or goes on after its closing quote", () => {
        const bad = (text: string) => parseCsv(text).map((r) => !!r.badQuotes);
        expect(bad('a,b\n1,"x\n2,y\n')).toEqual([false, true]);
        expect(bad('a,b\n1,"5" step\n2,y\n')).toEqual([false, true, false]);
        expect(bad('a,b\n1,"')).toEqual([false, true]);
        expect(bad('a,b\n1, "x" \n2,""\n')).toEqual([false, false, false]);
    });

    it("says when a quote out of place took in the lines after its row", () => {
        const runsOn = (text: string) => parseCsv(text).map((r) => !!r.runsOn);
        expect(runsOn('a,b\n1,"x\n2,y\n')).toEqual([false, true]);
        expect(runsOn('a,b\r\n1,"x\r\n2,"y"\r\n3,z\r\n')).toEqual([
            false,
            true,
            false,
        ]);
        expect(runsOn('a,b\n1,"5" step\n2,y\n')).toEqual([false, false, false]);
        expect(runsOn('a,b\n1,"x\n\n')).toEqual([false, false]);
        // A closed cell may hold several lines
        expect(runsOn('a,b\n1,"x\ny"\n')).toEqual([false, false]);
    });

    it("reads files separated by semicolons or tabs", () => {
        expect(parseCsv("a;b\n1;x, y\n")[1]?.cells).toEqual(["1", "x, y"]);
        expect(parseCsv("a\tb\n1\tx\n")[1]?.cells).toEqual(["1", "x"]);
    });
});
