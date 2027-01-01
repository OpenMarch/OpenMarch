import type { APIRoute } from "astro";
import { startFeed } from "@/lib/startFeed";

/** What the app's start page shows under What's New and Learn (README, "Start page feed"). */
export const prerender = true;

export const GET: APIRoute = async () =>
    new Response(JSON.stringify(await startFeed()), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
    });
