// cspell:ignore appimage
// Posts OpenMarch's weekly stats to Discord every Sunday at noon Eastern: unique users from
// PostHog and the latest release's downloads. Run by .github/workflows/discord-reports.yaml.
// Moved from the n8n "Discord stats bot" workflow; the message is unchanged.
//
// GitHub cron is UTC only, so the workflow has two crons, one for daylight time and one for
// standard time. The run whose cron lands on noon Eastern posts; the other exits.
//
// Local try-out (prints the message instead of posting):
//   POSTHOG_API_KEY=... node .github/scripts/discord-reports.mjs --dry-run

import { pathToFileURL } from "node:url";

export const TIME_ZONE = "America/New_York";
export const STATS_HOUR = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

const AVATAR_URL = "https://openmarch.com/inverted-marcher.png";
const POSTHOG_QUERY_URL = "https://us.posthog.com/api/projects/172667/query";
const RELEASE_URL =
    "https://api.github.com/repos/openmarch/openmarch/releases/latest";

// ---------------------------------------------------------------------------
// Schedule

/** The hour of `date` on an Eastern wall clock (0–23). */
export function easternHour(date) {
    return Number(
        new Intl.DateTimeFormat("en-US", {
            timeZone: TIME_ZONE,
            hour: "numeric",
            hourCycle: "h23",
        }).format(date),
    );
}

/**
 * The instant a scheduled run was meant for: the latest time at or before `now` that matches
 * the cron's UTC hour and minute. Runs can start late, so `now` alone isn't reliable.
 */
export function scheduledInstant(cron, now) {
    const [minute, hour] = cron.trim().split(/\s+/).map(Number);
    const slot = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate(),
            hour,
            minute,
        ),
    );
    if (slot > now) slot.setTime(slot.getTime() - DAY_MS);
    return slot;
}

/** Whether a scheduled run should post: its cron must land on the Eastern target hour. */
export function cronHitsEasternHour(cron, now, targetHour) {
    return easternHour(scheduledInstant(cron, now)) === targetHour;
}

// ---------------------------------------------------------------------------
// Message

export function downloadCounts(release) {
    const sum = (ext) =>
        release.assets
            .filter((a) => a.browser_download_url.toLowerCase().includes(ext))
            .reduce((total, a) => total + a.download_count, 0);
    return {
        windowsDownloads: sum(".exe"),
        macDownloads: sum(".dmg"),
        linuxDownloads: sum(".appimage"),
        version: release.tag_name,
    };
}

function signedDifference(current, previous) {
    if (current === previous) return "0";
    return current > previous
        ? `+${current - previous}`
        : `-${previous - current}`;
}

function percentageDifference(current, previous) {
    if (previous === 0) {
        if (current === 0) return "0.00%";
        return current > 0 ? "+∞%" : "-∞%";
    }
    const diff = ((current - previous) / previous) * 100;
    return `${diff >= 0 ? "+" : ""}${diff.toFixed(2)}%`;
}

export function statsMessage(downloads, current, previous) {
    const total =
        downloads.windowsDownloads +
        downloads.macDownloads +
        downloads.linuxDownloads;
    const downloadText =
        `## 📥 Download Stats \`${downloads.version}\`\n\n` +
        `**🚀 Total Downloads:** ${total}\n\n` +
        `**Platform Breakdown:**\n` +
        `- 🪟 Windows: \`${downloads.windowsDownloads}\`\n` +
        `- 🍎 macOS: \`${downloads.macDownloads}\`\n` +
        `- 🐧 Linux: \`${downloads.linuxDownloads}\``;

    const icon = current === previous ? "➖" : current > previous ? "📈" : "📉";
    const usersText =
        `## 🧑‍💻 Unique Users\n\n` +
        `- 📅 **Past 30 Days:** \`${current}\` unique users\n` +
        `- ${icon} **Weekly Growth:** \`${signedDifference(current, previous)}\` users (${percentageDifference(current, previous)})`;

    return `${downloadText}\n${usersText}`;
}

export function buildStatsPayload(message, now) {
    const date = new Intl.DateTimeFormat("en-US", {
        timeZone: TIME_ZONE,
        month: "long",
        day: "numeric",
        year: "numeric",
    }).format(now);
    return {
        username: "OpenMarch Stats Bot",
        avatar_url: AVATAR_URL,
        allowed_mentions: { parse: [] },
        embeds: [
            {
                author: { name: "Sunday Status Report for Nerds" },
                title: `📊 ${date}`,
                description: message,
            },
        ],
    };
}

// ---------------------------------------------------------------------------
// Data

function requireEnv(name) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set.`);
    return value;
}

async function fetchJson(url, init = {}) {
    const response = await fetch(url, init);
    if (!response.ok) {
        throw new Error(
            `${init.method ?? "GET"} ${url} failed: ${response.status} ${await response.text()}`,
        );
    }
    return response.json();
}

function githubHeaders() {
    const headers = {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    };
    if (process.env.GITHUB_TOKEN)
        headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    return headers;
}

async function uniqueUsers(where) {
    const body = await fetchJson(POSTHOG_QUERY_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${requireEnv("POSTHOG_API_KEY")}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            query: {
                kind: "HogQLQuery",
                query: `SELECT count(DISTINCT distinct_id) AS weekly_active_users FROM events WHERE ${where}`,
            },
        }),
    });
    const count = body.results?.[0]?.[0];
    if (typeof count !== "number") {
        throw new Error(
            `PostHog returned no user count: ${JSON.stringify(body)}`,
        );
    }
    return count;
}

export async function buildStats(now) {
    const [release, current, previous] = await Promise.all([
        fetchJson(RELEASE_URL, { headers: githubHeaders() }),
        uniqueUsers("timestamp >= now() - interval 30 day"),
        uniqueUsers(
            "timestamp >= now() - interval 37 day AND timestamp <= now() - interval 7 day",
        ),
    ]);
    return buildStatsPayload(
        statsMessage(downloadCounts(release), current, previous),
        now,
    );
}

// ---------------------------------------------------------------------------
// Entry point

async function main() {
    const now = new Date();
    const schedule = process.env.SCHEDULE?.trim();
    const dryRun =
        process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";

    if (schedule && !cronHitsEasternHour(schedule, now, STATS_HOUR)) {
        console.log(
            `Skipping: cron "${schedule}" isn't noon Eastern this week (it's the other season's run).`,
        );
        return;
    }

    const payload = await buildStats(now);
    if (dryRun) {
        console.log(JSON.stringify(payload, null, 2));
        return;
    }
    // wait=true makes Discord answer with an error instead of accepting a bad message silently.
    const webhook = new URL(requireEnv("DISCORD_STATS_WEBHOOK_URL"));
    webhook.searchParams.set("wait", "true");
    const response = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!response.ok) {
        throw new Error(
            `Discord answered ${response.status}: ${await response.text()}`,
        );
    }
    console.log("Posted to Discord.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
