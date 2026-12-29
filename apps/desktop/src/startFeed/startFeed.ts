import { z } from "zod";
import { siteUrl } from "@/global/siteUrl";

/**
 * What the start page shows under What's New and Learn, from openmarch.com. The website builds
 * the file (`apps/website/src/lib/startFeed`), and released apps keep reading it, so an entry
 * this version doesn't understand is skipped rather than failing the whole feed.
 */
const FEED_URL = siteUrl("/start-feed.json");
const CACHE_KEY = "openmarch:startFeed";

const httpsUrl = z.url({ protocol: /^https$/ });

const feedItem = z.object({
    id: z.string(),
    kind: z.enum(["video", "short", "post", "instagram"]),
    title: z.string().min(1),
    url: httpsUrl,
    image: httpsUrl.optional().catch(undefined),
    published: z.iso.datetime(),
    /** The OpenMarch version a tutorial shows, when it isn't the current one */
    appVersion: z.string().optional().catch(undefined),
});

const guide = z.object({ title: z.string().min(1), url: httpsUrl });

/** Plays on YouTube, unlike a blog or Instagram post */
export const isVideo = ({ kind }: FeedItem) =>
    kind === "video" || kind === "short";

/** A list without the entries `schema` turns down */
const listOf = <Schema extends z.ZodType>(schema: Schema) =>
    z.array(z.unknown()).transform((entries) =>
        entries.flatMap((entry) => {
            const result = schema.safeParse(entry);
            return result.success ? [result.data as z.output<Schema>] : [];
        }),
    );

const startFeed = z.object({
    items: listOf(feedItem),
    tutorials: listOf(feedItem),
    guides: listOf(guide),
});

export type FeedItem = z.output<typeof feedItem>;
export type StartFeed = z.output<typeof startFeed>;

/** The last feed that loaded, for starting offline and for showing something at once. */
export function readCachedStartFeed(): StartFeed | undefined {
    try {
        const stored = localStorage.getItem(CACHE_KEY);
        return stored ? startFeed.parse(JSON.parse(stored)) : undefined;
    } catch {
        return undefined;
    }
}

export async function fetchStartFeed(): Promise<StartFeed> {
    const response = await fetch(FEED_URL, {
        signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Start feed: ${response.status}`);
    const feed = startFeed.parse(await response.json());
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(feed));
    } catch {
        // Storage is full or blocked: the feed still shows, it just isn't kept
    }
    return feed;
}

/** The panel's entries: the newest videos and posts. Shorts are only in the What's New tab. */
export const panelItems = (feed: StartFeed | undefined): FeedItem[] =>
    (feed?.items ?? []).filter((item) => item.kind !== "short").slice(0, 4);

/** The newest thing in the feed, whatever is pinned above it */
export const newestPublished = (feed: StartFeed | undefined): string | null =>
    (feed?.items ?? []).reduce<string | null>(
        (newest, { published }) =>
            newest === null || Date.parse(published) > Date.parse(newest)
                ? published
                : newest,
        null,
    );

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Today", "2 days ago" within a week, then "Dec 14", with the year when it isn't this one. */
export function formatPublished(
    published: string,
    now: Date,
    locale: string | undefined,
): string {
    const date = new Date(published);
    const midnight = (day: Date) =>
        Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
    const days = Math.round((midnight(now) - midnight(date)) / DAY_MS);
    if (days >= 0 && days < 7) {
        const text = new Intl.RelativeTimeFormat(locale, {
            numeric: "auto",
        }).format(-days, "day");
        return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    }
    return date.toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }),
    });
}
