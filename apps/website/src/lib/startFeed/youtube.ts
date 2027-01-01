// cspell:ignore PLQYV
/**
 * Reads OpenMarch's public YouTube feeds, which need no key and list each feed's 15 newest
 * videos. Plain TypeScript with no imports, so `scripts/refresh-start-feed.ts` can run it
 * without a build.
 */

const FEED = "https://www.youtube.com/feeds/videos.xml";
export const CHANNEL_FEED = `${FEED}?channel_id=UCtDQuvHRnj-GQ_GrNbpNYhQ`;
export const TUTORIALS_FEED = `${FEED}?playlist_id=PLQYV6VxuRWjz-1XwK9aDtEvHqdBJunZHn`;

export interface YouTubeVideo {
    id: string;
    title: string;
    /** ISO 8601 */
    published: string;
    short: boolean;
}

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
};

const decode = (text: string) =>
    text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
        if (dec) return String.fromCodePoint(Number(dec));
        if (hex) return String.fromCodePoint(parseInt(hex, 16));
        return ENTITIES[name] ?? all;
    });

/** The videos in a feed's XML, in the feed's order. */
export function parseYouTubeFeed(xml: string): YouTubeVideo[] {
    return xml
        .split("<entry>")
        .slice(1)
        .flatMap((entry) => {
            const pick = (pattern: RegExp) => pattern.exec(entry)?.[1];
            const id = pick(/<yt:videoId>([\w-]+)</);
            const title = pick(/<title>([^<]*)</);
            const published = pick(/<published>([^<]+)</);
            if (!id || !title || !published) return [];
            return [
                {
                    id,
                    title: decode(title),
                    published: new Date(published).toISOString(),
                    short: entry.includes("youtube.com/shorts/"),
                },
            ];
        });
}

/** The videos in a feed, or null when YouTube can't be reached or sends something else. */
export async function fetchYouTubeFeed(
    url: string,
): Promise<YouTubeVideo[] | null> {
    try {
        const response = await fetch(url, {
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return null;
        const videos = parseYouTubeFeed(await response.text());
        return videos.length > 0 ? videos : null;
    } catch {
        return null;
    }
}

/**
 * What the YouTube part of a feed was made from. The refresh job compares it with YouTube to
 * see whether the site needs a rebuild, so it covers hidden videos too.
 */
export const youTubeStamp = (
    channel: YouTubeVideo[],
    tutorials: YouTubeVideo[],
): string =>
    [channel, tutorials]
        .map((videos) =>
            videos
                .map(({ id, title }) => `${id} ${title}`)
                .sort()
                .join("\n"),
        )
        .join("\n\n");
