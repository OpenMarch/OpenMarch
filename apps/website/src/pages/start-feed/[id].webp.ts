// cspell:ignore hqdefault
import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";
import { startFeed } from "@/lib/startFeed";
import { feedVideoIds } from "@/lib/startFeed/buildFeed";

/**
 * The feed's video pictures, served from here so opening the app never contacts YouTube.
 */
export const prerender = true;

export const getStaticPaths = (async () =>
    feedVideoIds(await startFeed()).map((id) => ({
        params: { id },
    }))) satisfies GetStaticPaths;

async function download(url: string): Promise<Buffer | null> {
    try {
        const response = await fetch(url, {
            signal: AbortSignal.timeout(10_000),
        });
        return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
    } catch {
        return null;
    }
}

export const GET: APIRoute = async ({ params }) => {
    const id = params.id!;
    // hqdefault always exists, with black bars that the 16:9 crop removes. The live site's copy
    // is for a build that can't reach YouTube.
    const source =
        (await download(`https://i.ytimg.com/vi/${id}/hq720.jpg`)) ??
        (await download(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`)) ??
        (await download(`https://openmarch.com/start-feed/${id}.webp`));
    // A missing picture mustn't stop the site from deploying: the app draws an icon instead
    if (!source) return new Response(null, { status: 404 });
    const image = await sharp(source)
        .resize(480, 270, { fit: "cover" })
        .webp({ quality: 80 })
        .toBuffer();
    return new Response(new Uint8Array(image), {
        headers: { "Content-Type": "image/webp" },
    });
};
