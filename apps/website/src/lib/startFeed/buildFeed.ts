import type { YouTubeVideo } from "./youtube";

/**
 * The feed behind the app's start page (`/start-feed.json`). Released apps read it, so fields
 * may be added but never renamed or removed; the app's side is
 * `apps/desktop/src/startFeed/startFeed.ts`.
 */
export interface StartFeed {
    version: 1;
    /** Newest first, pinned ones before them */
    items: FeedItem[];
    /** Newest first, the one to start with before them */
    tutorials: FeedItem[];
    guides: { title: string; url: string }[];
    /** `youTubeStamp` of the lists this was made from; empty when YouTube couldn't be read */
    youtube: string;
}

export interface FeedItem {
    id: string;
    kind: "video" | "short" | "post" | "instagram";
    title: string;
    url: string;
    image?: string;
    /** ISO 8601 */
    published: string;
    /** The OpenMarch version a tutorial shows, when it isn't the current one */
    appVersion?: string;
}

/** A post picked by hand: Instagram has no public feed to read */
export interface InstagramPost {
    url: string;
    title: string;
    /** The day it was posted, as 2026-12-29 */
    date: string;
    /** A file in `src/assets/start-page` */
    image: string;
}

/** `src/data/start-page.json`, edited by hand */
export interface StartPageChoices {
    hide: string[];
    pin: string[];
    instagram: InstagramPost[];
    titles: Record<string, string>;
    firstTutorial: { id: string; title: string; published: string };
    guides: { title: string; path: string }[];
}

export interface FeedSources {
    site: string;
    /** Null when YouTube couldn't be read */
    channel: YouTubeVideo[] | null;
    tutorials: YouTubeVideo[] | null;
    posts: FeedItem[];
    instagram: FeedItem[];
    choices: StartPageChoices;
    /** The feed on the live site, whose videos stay when YouTube can't be read */
    live: StartFeed | null;
}

/** 0.2's release: tutorials older than this show 0.1 */
const RELEASED_0_2 = "2026-12-14";
const MAX_POSTS = 8;

/** YouTube titles end in search words: "Creating Shapes | Free Drill Writing Software" */
const shortTitle = (title: string) => title.split(" | ")[0].trim();

const isVideo = ({ kind }: FeedItem) => kind === "video" || kind === "short";

/** The feed's entry for a picked post. Throws on a mistake, so the pull request's build fails. */
export function instagramItem(
    { url, title, date }: InstagramPost,
    image: string,
): FeedItem {
    const id =
        /^https:\/\/www\.instagram\.com\/(?:[\w.]+\/)?(?:p|reel)\/([\w-]+)/.exec(
            url,
        )?.[1];
    if (!id) throw new Error(`start-page.json: not an Instagram post: ${url}`);
    if (!title.trim()) throw new Error(`start-page.json: ${url} needs a title`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
        throw new Error(`start-page.json: ${url} needs a date like 2026-12-29`);
    return {
        id,
        kind: "instagram",
        title: title.trim(),
        url,
        image,
        // Midday, so it's the same day in nearly every time zone
        published: new Date(`${date}T12:00:00Z`).toISOString(),
    };
}

const newestFirst = (a: FeedItem, b: FeedItem) =>
    b.published.localeCompare(a.published);

export function buildFeed({
    site,
    channel,
    tutorials,
    posts,
    instagram,
    choices,
    live,
}: FeedSources): StartFeed {
    const shown = (item: { id: string }) => !choices.hide.includes(item.id);

    const toItem = (video: YouTubeVideo): FeedItem => ({
        id: video.id,
        kind: video.short ? "short" : "video",
        title: choices.titles[video.id] ?? shortTitle(video.title),
        url: video.short
            ? `https://www.youtube.com/shorts/${video.id}`
            : `https://www.youtube.com/watch?v=${video.id}`,
        image: `${site}/start-feed/${video.id}.webp`,
        published: video.published,
    });

    const videos = channel?.map(toItem) ?? live?.items.filter(isVideo) ?? [];
    const items = [
        ...videos,
        ...[...posts].sort(newestFirst).slice(0, MAX_POSTS),
        ...instagram,
    ]
        .filter(shown)
        .sort(newestFirst);
    const pinned = choices.pin.flatMap(
        (id) => items.find((item) => item.id === id) ?? [],
    );

    const first = toItem({ ...choices.firstTutorial, short: false });
    const lessons =
        tutorials?.map((video) => ({
            ...toItem(video),
            ...(video.published < RELEASED_0_2 && { appVersion: "0.1" }),
        })) ??
        live?.tutorials ??
        [];

    return {
        version: 1,
        items: [...pinned, ...items.filter((item) => !pinned.includes(item))],
        tutorials: [
            first,
            ...lessons
                .filter((item) => shown(item) && item.id !== first.id)
                .sort(newestFirst),
        ],
        guides: choices.guides.map(({ title, path }) => ({
            title,
            url: `${site}${path}`,
        })),
        youtube: "",
    };
}

/** The feed's videos, each once: the pictures the site has to serve. */
export const feedVideoIds = (feed: StartFeed): string[] => [
    ...new Set(
        [...feed.items, ...feed.tutorials]
            .filter(isVideo)
            .map((item) => item.id),
    ),
];
