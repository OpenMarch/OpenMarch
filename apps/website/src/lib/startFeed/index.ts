import { getCollection } from "astro:content";
import { getImage } from "astro:assets";
import type { ImageMetadata } from "astro";
import choices from "@/data/start-page.json";
import {
    buildPayloadUrlFromRelativePath,
    getPayloadInstagramPosts,
    getPayloadPosts,
    parsePayloadPostToListItem,
} from "@/lib/payload";
import { buildFeed, type FeedItem, type StartFeed } from "./buildFeed";
import {
    CHANNEL_FEED,
    TUTORIALS_FEED,
    fetchYouTubeFeed,
    youTubeStamp,
} from "./youtube";

const SITE = "https://openmarch.com";

async function picture(
    src: ImageMetadata | string,
): Promise<string | undefined> {
    const image = await getImage({
        src,
        width: 480,
        height: 270,
        fit: "cover",
        format: "webp",
    });
    return new URL(image.src, SITE).href;
}

async function blogPosts(): Promise<FeedItem[]> {
    const written = (await getCollection("blog")).map((post) => ({
        id: post.id,
        title: post.data.title,
        date: post.data.date,
        image: post.data.image as ImageMetadata | string | undefined,
    }));
    const fromCms = (await getPayloadPosts()).map((post) => {
        const { id, title, date, imageUrl } = parsePayloadPostToListItem(
            post,
            "",
        );
        return { id, title, date, image: imageUrl || undefined };
    });
    return Promise.all(
        [...written, ...fromCms]
            .sort((a, b) => b.date.getTime() - a.date.getTime())
            .slice(0, 8)
            .map(async ({ id, title, date, image }) => ({
                id,
                kind: "post" as const,
                title: title.trim(),
                url: `${SITE}/blog/${id}/`,
                image: image && (await picture(image)),
                published: date.toISOString(),
            })),
    );
}

const instagramPosts = async (): Promise<FeedItem[]> =>
    Promise.all(
        (await getPayloadInstagramPosts()).map(
            async ({ id, url, title, date, picture: media }) => ({
                id: `instagram-${id}`,
                kind: "instagram" as const,
                title: title.trim(),
                url,
                image:
                    media && typeof media === "object"
                        ? await picture(
                              buildPayloadUrlFromRelativePath(media.url),
                          )
                        : undefined,
                published: new Date(date).toISOString(),
            }),
        ),
    );

async function liveFeed(): Promise<StartFeed | null> {
    try {
        const response = await fetch(`${SITE}/start-feed.json`, {
            signal: AbortSignal.timeout(10_000),
        });
        return response.ok ? ((await response.json()) as StartFeed) : null;
    } catch {
        return null;
    }
}

async function load(): Promise<StartFeed> {
    const [channel, tutorials, posts, instagram, live] = await Promise.all([
        fetchYouTubeFeed(CHANNEL_FEED),
        fetchYouTubeFeed(TUTORIALS_FEED),
        blogPosts(),
        instagramPosts(),
        liveFeed(),
    ]);
    if (!channel || !tutorials)
        console.warn("[start-feed] YouTube didn't answer; keeping its videos");
    return {
        ...buildFeed({
            site: SITE,
            channel,
            tutorials,
            posts,
            instagram,
            choices,
            live,
        }),
        youtube:
            channel && tutorials
                ? youTubeStamp(channel, tutorials)
                : (live?.youtube ?? ""),
    };
}

let feed: Promise<StartFeed> | null = null;

/** The start page's feed, read once per build. */
export const startFeed = (): Promise<StartFeed> => (feed ??= load());
