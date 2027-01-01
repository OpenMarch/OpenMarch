import { describe, expect, it } from "vitest";
import {
    buildFeed,
    feedVideoIds,
    type FeedItem,
    type FeedSources,
} from "../buildFeed";
import { parseYouTubeFeed, youTubeStamp, type YouTubeVideo } from "../youtube";

const XML = `<feed><title>OpenMarch</title><published>2024-10-23T02:55:12+00:00</published>
 <entry><yt:videoId>abc-1</yt:videoId><title>Sets &amp; Pages | Free Software</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abc-1"/>
  <published>2026-12-25T19:56:58+00:00</published></entry>
 <entry><yt:videoId>_s2</yt:videoId><title>It&#39;s a short</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/_s2"/>
  <published>2026-12-24T00:00:00+00:00</published></entry></feed>`;

const video = (id: string, published: string, short = false): YouTubeVideo => ({
    id,
    title: `${id} | Free`,
    published,
    short,
});
const post = (id: string, published: string): FeedItem => ({
    id,
    kind: "post",
    title: id,
    url: `https://site/blog/${id}/`,
    published,
});

const sources = (changes: Partial<FeedSources> = {}): FeedSources => ({
    site: "https://site",
    channel: [
        video("new", "2026-12-25T00:00:00.000Z"),
        video("joke", "2026-12-24T00:00:00.000Z", true),
        video("old", "2026-12-20T00:00:00.000Z"),
    ],
    tutorials: [
        video("t1", "2025-08-14T00:00:00.000Z"),
        video("new", "2026-12-25T00:00:00.000Z"),
    ],
    posts: [post("post", "2026-12-22T00:00:00.000Z")],
    instagram: [],
    choices: {
        hide: ["joke"],
        pin: [],
        titles: { old: "Renamed" },
        firstTutorial: {
            id: "start",
            title: "Start here",
            published: "2026-12-23T00:00:00.000Z",
        },
        guides: [{ title: "Shapes", path: "/guides/shapes/" }],
    },
    live: null,
    ...changes,
});

describe("parseYouTubeFeed", () => {
    it("reads each video, its decoded title and whether it's a Short", () => {
        expect(parseYouTubeFeed(XML)).toEqual([
            {
                id: "abc-1",
                title: "Sets & Pages | Free Software",
                published: "2026-12-25T19:56:58.000Z",
                short: false,
            },
            {
                id: "_s2",
                title: "It's a short",
                published: "2026-12-24T00:00:00.000Z",
                short: true,
            },
        ]);
    });

    it("finds nothing in a page that isn't a feed", () => {
        expect(parseYouTubeFeed("<html>Sorry</html>")).toEqual([]);
    });
});

describe("buildFeed", () => {
    it("mixes videos and posts newest first, hides, renames and trims titles", () => {
        const { items } = buildFeed(sources());
        expect(items.map(({ id, title }) => [id, title])).toEqual([
            ["new", "new"],
            ["post", "post"],
            ["old", "Renamed"],
        ]);
    });

    it("puts pinned items first", () => {
        const { choices } = sources();
        const { items } = buildFeed(
            sources({ choices: { ...choices, pin: ["old", "gone"] } }),
        );
        expect(items.map((item) => item.id)).toEqual(["old", "new", "post"]);
    });

    it("leads the tutorials with the first one and marks those that show 0.1", () => {
        const { tutorials } = buildFeed(sources());
        expect(tutorials.map((item) => [item.id, item.appVersion])).toEqual([
            ["start", undefined],
            ["new", undefined],
            ["t1", "0.1"],
        ]);
    });

    it("keeps the live site's videos, but this build's posts, when YouTube is down", () => {
        const live = buildFeed(sources());
        const feed = buildFeed(
            sources({
                channel: null,
                tutorials: null,
                posts: [post("newer", "2026-12-26T00:00:00.000Z")],
                live,
            }),
        );
        expect(feed.items.map((item) => item.id)).toEqual([
            "newer",
            "new",
            "old",
        ]);
        expect(feed.tutorials).toEqual(live.tutorials);
    });

    it("sorts Instagram posts in by date and never takes them for videos", () => {
        const photo: FeedItem = {
            id: "instagram-1",
            kind: "instagram",
            title: "At Midwest",
            url: "https://www.instagram.com/p/abc/",
            published: "2026-12-23T12:00:00.000Z",
        };
        const live = buildFeed(sources({ instagram: [photo] }));
        expect(live.items.map(({ id }) => id)).toEqual([
            "new",
            "instagram-1",
            "post",
            "old",
        ]);
        expect(feedVideoIds(live)).not.toContain("instagram-1");
        // Unpublished, it goes even while YouTube is down
        const later = buildFeed(sources({ channel: null, live }));
        expect(later.items.map(({ id }) => id)).not.toContain("instagram-1");
    });

    it("lists each video's picture once, and none for posts", () => {
        expect(feedVideoIds(buildFeed(sources())).sort()).toEqual([
            "new",
            "old",
            "start",
            "t1",
        ]);
    });
});

describe("youTubeStamp", () => {
    it("changes with a title or a new video, not with the order", () => {
        const [a, b] = [video("a", "x"), video("b", "x")];
        const stamp = youTubeStamp([a, b], []);
        expect(youTubeStamp([b, a], [])).toBe(stamp);
        expect(youTubeStamp([a], [])).not.toBe(stamp);
        expect(youTubeStamp([a, { ...b, title: "new" }], [])).not.toBe(stamp);
    });
});
