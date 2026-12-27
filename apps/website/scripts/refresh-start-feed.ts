/* eslint-disable no-console -- a command-line script: it reports progress */
// Rebuilds openmarch.com when OpenMarch's YouTube channel has something the live start page
// feed doesn't. Run by .github/workflows/start-feed.yaml:
//   WEBSITE_DEPLOY_HOOK_URL=... node apps/website/scripts/refresh-start-feed.ts
import {
    CHANNEL_FEED,
    TUTORIALS_FEED,
    fetchYouTubeFeed,
    youTubeStamp,
} from "../src/lib/startFeed/youtube.ts";

const [channel, tutorials] = await Promise.all([
    fetchYouTubeFeed(CHANNEL_FEED),
    fetchYouTubeFeed(TUTORIALS_FEED),
]);
if (!channel || !tutorials) {
    console.log("::warning::YouTube didn't answer; the next run tries again");
    process.exit(0);
}

const response = await fetch("https://openmarch.com/start-feed.json", {
    signal: AbortSignal.timeout(10_000),
});
if (!response.ok) throw new Error(`start-feed.json: ${response.status}`);
const live = (await response.json()) as { youtube?: string };

if (live.youtube === youTubeStamp(channel, tutorials)) {
    console.log("The start page feed is up to date");
    process.exit(0);
}

const hook = process.env.WEBSITE_DEPLOY_HOOK_URL;
if (!hook) throw new Error("WEBSITE_DEPLOY_HOOK_URL is not set");
const deploy = await fetch(hook, { method: "POST" });
if (!deploy.ok) throw new Error(`Deploy hook: ${deploy.status}`);
console.log("YouTube has changes; the website is rebuilding");
