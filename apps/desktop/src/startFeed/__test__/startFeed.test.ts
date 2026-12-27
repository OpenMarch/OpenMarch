import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    fetchStartFeed,
    formatPublished,
    newestPublished,
    panelItems,
    readCachedStartFeed,
} from "../startFeed";

const item = (id: string, kind: string, published: string) => ({
    id,
    kind,
    title: id,
    url: `https://openmarch.com/${id}`,
    published,
});

const respondWith = (body: unknown, ok = true) =>
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
            ok,
            status: ok ? 200 : 500,
            json: async () => body,
        })),
    );

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("fetchStartFeed", () => {
    it("skips entries this version can't show and keeps the rest", async () => {
        respondWith({
            version: 1,
            items: [
                item("a", "video", "2026-12-25T00:00:00.000Z"),
                item("b", "poll", "2026-12-25T00:00:00.000Z"),
                { ...item("c", "post", "2026-12-24T00:00:00Z"), image: "x" },
                {
                    ...item("d", "video", "2026-12-24T00:00:00Z"),
                    url: "javascript:alert(1)",
                },
                null,
            ],
            tutorials: [],
            guides: [{ title: "Shapes", url: "file:///etc/passwd" }],
        });
        const feed = await fetchStartFeed();
        expect(feed.items.map(({ id }) => id)).toEqual(["a", "c"]);
        expect(feed.items[1].image).toBeUndefined();
        expect(feed.guides).toEqual([]);
    });

    it("keeps the last feed that loaded when a later one fails", async () => {
        respondWith({
            items: [item("a", "video", "2026-12-25T00:00:00Z")],
            tutorials: [],
            guides: [],
        });
        const feed = await fetchStartFeed();
        respondWith("<html>", false);
        await expect(fetchStartFeed()).rejects.toThrow();
        expect(readCachedStartFeed()).toEqual(feed);
    });

    it("has no cached feed at first, or when the stored one is broken", () => {
        expect(readCachedStartFeed()).toBeUndefined();
        localStorage.setItem("openmarch:startFeed", "{");
        expect(readCachedStartFeed()).toBeUndefined();
    });
});

describe("what the page picks from the feed", () => {
    const feed = {
        items: [
            item("pinned", "post", "2026-01-01T00:00:00Z"),
            item("short", "short", "2026-12-26T00:00:00Z"),
            ...["1", "2", "3", "4"].map((id) =>
                item(id, "video", "2026-12-25T00:00:00Z"),
            ),
        ] as ReturnType<typeof panelItems>,
        tutorials: [],
        guides: [],
    };

    it("puts four videos and posts in the panel, never Shorts", () => {
        expect(panelItems(feed).map(({ id }) => id)).toEqual([
            "pinned",
            "1",
            "2",
            "3",
        ]);
        expect(panelItems(undefined)).toEqual([]);
    });

    it("takes the newest date from the whole feed, not the pinned item", () => {
        expect(newestPublished(feed)).toBe("2026-12-26T00:00:00Z");
        expect(newestPublished(undefined)).toBeNull();
    });
});

describe("formatPublished", () => {
    const now = new Date(2026, 11, 27, 9);
    const at = (...date: [number, number, number, number]) =>
        formatPublished(new Date(...date).toISOString(), now, "en-US");

    it("counts calendar days for a week, then gives the date", () => {
        expect(at(2026, 11, 27, 1)).toBe("Today");
        expect(at(2026, 11, 26, 23)).toBe("Yesterday");
        expect(at(2026, 11, 21, 12)).toBe("6 days ago");
        expect(at(2026, 11, 20, 12)).toBe("Dec 20");
        expect(at(2025, 11, 2, 12)).toBe("Dec 2, 2025");
        expect(at(2026, 11, 28, 12)).toBe("Dec 28");
    });
});
