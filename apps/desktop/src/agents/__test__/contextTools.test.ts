import { describe, expect, it } from "vitest";
import { reportFromStatements } from "@/db-functions/historyReport";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { pagesCovered, playheadPlace } from "../tools/contextTools";
import {
    issueContextToken,
    resetContextTokens,
    resolveContextToken,
    type ContextSnapshot,
} from "../contextToken";

/**
 * The pure parts of the context and history tools (fork #1600): the time selection as pages and
 * counts, the playhead's page and count, a step's change report and context tokens.
 */

/** Pages as `readShowTiming` gives them: the first holds beat 0; the others `counts` beats each */
function pages(...counts: number[]) {
    let next = 1;
    return counts.map((count, i) => {
        const beats =
            i === 0
                ? [{ index: 0 }]
                : Array.from({ length: count }, () => ({ index: next++ }));
        return {
            id: 100 + i,
            name: String(i + 1),
            counts: count,
            order: i,
            beats,
        };
    });
}

// Page 1 is home; page 2 is beats 1–8 (box 1 to 9), page 3 is 9–16 (box 9 to 17), page 4 17–20
const flags = pageFlags(pages(0, 8, 8, 4));

describe("the time selection as pages and counts", () => {
    it("Home covers the first page; nothing covers none", () => {
        expect(pagesCovered({ kind: "home" }, flags)).toEqual([
            {
                id: 100,
                name: "1",
                counts: 0,
                covered_counts: { from: 0, to: 0 },
                whole: true,
            },
        ]);
        expect(pagesCovered({ kind: "none" }, flags)).toEqual([]);
    });

    it("a page's own range covers it whole", () => {
        expect(
            pagesCovered({ kind: "range", start: 9, end: 17 }, flags),
        ).toEqual([
            {
                id: 102,
                name: "3",
                counts: 8,
                covered_counts: { from: 1, to: 8 },
                whole: true,
            },
        ]);
    });

    it("a range across a flag covers part of each page", () => {
        const covered = pagesCovered(
            { kind: "range", start: 5, end: 11 },
            flags,
        );
        expect(covered.map((p) => [p.id, p.covered_counts, p.whole])).toEqual([
            [101, { from: 5, to: 8 }, false],
            [102, { from: 1, to: 2 }, false],
        ]);
    });

    it("the playhead names its page and count; a flag is the end of its page", () => {
        expect(playheadPlace(0, flags)).toMatchObject({
            page_id: 100,
            count: 0,
        });
        expect(playheadPlace(4, flags)).toMatchObject({
            page_id: 101,
            count: 3,
        });
        expect(playheadPlace(9, flags)).toMatchObject({
            page_id: 101,
            count: 8,
        });
        expect(playheadPlace(10, flags)).toMatchObject({
            page_id: 102,
            count: 1,
        });
        expect(playheadPlace(40, flags)).toMatchObject({
            page_id: null,
            count: null,
        });
    });
});

describe("a step's change report", () => {
    it("reads the undo stack's statements as the changes they take back", () => {
        expect(
            reportFromStatements(
                [
                    'DELETE FROM "marchers" WHERE rowid=7',
                    'UPDATE "marchers" SET "name"=\'A\' WHERE rowid=7',
                    'UPDATE "marchers" SET "name"=\'B\' WHERE rowid=3',
                    'UPDATE "marchers" SET "name"=\'C\' WHERE rowid=3',
                    'INSERT INTO "pages" ("id","name") VALUES (4,\'4\')',
                    "something else",
                ],
                "undo",
            ),
        ).toEqual({
            // 7 was added (and changed in the same step); 3 changed twice
            marchers: { added: 1, changed: 1, removed: 0 },
            pages: { added: 0, changed: 0, removed: 1 },
        });
    });

    it("reads the redo stack's statements as the changes they put back", () => {
        expect(
            reportFromStatements(
                [
                    'INSERT INTO "pages" ("id","name") VALUES (4,\'4\')',
                    'DELETE FROM "beats" WHERE rowid=2',
                ],
                "redo",
            ),
        ).toEqual({
            beats: { added: 0, changed: 0, removed: 1 },
            pages: { added: 1, changed: 0, removed: 0 },
        });
    });
});

describe("context tokens", () => {
    const snapshot: ContextSnapshot = {
        marcherIds: [3, 1],
        time: { kind: "range", start: 9, end: 17 },
        isolatedMoveId: null,
        windowMoveId: null,
    };

    it("a token means what it froze while the person's context is the same", () => {
        resetContextTokens();
        const token = issueContextToken(snapshot);
        expect(
            resolveContextToken(token, { ...snapshot, marcherIds: [1, 3] }),
        ).toEqual({ ok: true, snapshot });
    });

    it("a changed selection or time selection is refused with the new context", () => {
        const token = issueContextToken(snapshot);
        const moved = { ...snapshot, time: { kind: "home" as const } };
        expect(resolveContextToken(token, moved)).toEqual({
            ok: false,
            code: "context_changed",
            current: moved,
        });
        expect(
            resolveContextToken(token, { ...snapshot, marcherIds: [3] }),
        ).toMatchObject({ code: "context_changed" });
        // Another move over the same range (a clip the person clicked) is a change too
        expect(
            resolveContextToken(token, { ...snapshot, windowMoveId: 7 }),
        ).toMatchObject({ code: "context_changed" });
    });

    it("an unknown or forgotten token is unknown_context", () => {
        const token = issueContextToken(snapshot);
        resetContextTokens();
        expect(resolveContextToken(token, snapshot)).toEqual({
            ok: false,
            code: "unknown_context",
        });
        expect(resolveContextToken("cx_never", snapshot)).toMatchObject({
            code: "unknown_context",
        });
    });
});
