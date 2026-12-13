// cspell:ignore appimage
// Posts OpenMarch's scheduled Discord reports. Run by .github/workflows/discord-reports.yaml.
//
//   digest  Every night at 9 pm Eastern: the issues closed in the last day.
//   stats   Every Sunday at noon Eastern: unique users and release downloads.
//
// GitHub cron is UTC only, so each report has two crons, one for daylight time and one for
// standard time. The run whose cron lands on the Eastern target hour posts; the other exits.
//
// Local try-out (prints the message instead of posting):
//   GITHUB_TOKEN=$(gh auth token) node .github/scripts/discord-reports.mjs digest --dry-run
//   GITHUB_TOKEN=$(gh auth token) node .github/scripts/discord-reports.mjs digest --dry-run --end 2026-12-12T02:00:00Z

import { pathToFileURL } from "node:url";

export const TIME_ZONE = "America/New_York";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const DIGEST_HOUR = 21;
export const STATS_HOUR = 12;
const DEFAULT_DIGEST_REPOS = ["OpenMarch/OpenMarch"];
const SKIP_LABELS = new Set(["area:infra-ci"]);
const FIXED_LABEL = "bug";
const MAX_ITEMS_PER_SECTION = 15;
const MAX_DESCRIPTION_LENGTH = 4000; // Discord's embed description limit is 4096.

const AVATAR_URL = "https://openmarch.com/inverted-marcher.png";
const POSTHOG_QUERY_URL = "https://us.posthog.com/api/projects/172667/query";
const RELEASE_URL =
    "https://api.github.com/repos/openmarch/openmarch/releases/latest";

// ---------------------------------------------------------------------------
// Time

/** The wall-clock parts of `date` in Eastern time. */
export function easternParts(date) {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
            timeZone: TIME_ZONE,
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "numeric",
            minute: "numeric",
            weekday: "short",
            hourCycle: "h23",
        })
            .formatToParts(date)
            .map((p) => [p.type, p.value]),
    );
    return {
        year: Number(parts.year),
        month: Number(parts.month),
        day: Number(parts.day),
        hour: Number(parts.hour),
        minute: Number(parts.minute),
        weekday: parts.weekday,
    };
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

/** Which report a cron belongs to: the weekly one runs on Sunday (day-of-week 0). */
export function reportForCron(cron) {
    return cron.trim().split(/\s+/)[4] === "0" ? "stats" : "digest";
}

/** Whether a scheduled run should post: its cron must land on the Eastern target hour. */
export function cronHitsEasternHour(cron, now, targetHour) {
    return easternParts(scheduledInstant(cron, now)).hour === targetHour;
}

/**
 * The digest window ending at `end`: from the same Eastern clock time the day before. On the
 * two daylight-saving days that is 23 or 25 hours, so nights never overlap or leave a gap.
 */
export function digestWindow(end) {
    const endHour = easternParts(end).hour;
    let start = new Date(end.getTime() - DAY_MS);
    const startHour = easternParts(start).hour;
    if (startHour !== endHour) {
        const shift = ((endHour - startHour + 36) % 24) - 12; // -1 or +1
        start = new Date(start.getTime() + shift * HOUR_MS);
    }
    return { start, end };
}

// ---------------------------------------------------------------------------
// Digest

/** Sorts one repo's issues from the window into fixed, done and opened. */
export function classifyIssues(issues, { start, end }) {
    const inWindow = (iso) => {
        const t = new Date(iso).getTime();
        return t >= start.getTime() && t < end.getTime();
    };
    const fixed = [];
    const done = [];
    let opened = 0;
    for (const issue of issues) {
        if (issue.pull_request) continue;
        if (inWindow(issue.created_at)) opened++;
        if (
            issue.state !== "closed" ||
            !issue.closed_at ||
            !inWindow(issue.closed_at)
        )
            continue;
        if (issue.state_reason !== "completed") continue;
        const labels = issue.labels.map((l) =>
            typeof l === "string" ? l : l.name,
        );
        if (labels.some((l) => SKIP_LABELS.has(l))) continue;
        const item = {
            number: issue.number,
            title: issue.title,
            url: issue.html_url,
        };
        (labels.includes(FIXED_LABEL) ? fixed : done).push(item);
    }
    return { fixed, done, opened };
}

function escapeMarkdown(text) {
    return text.replace(/([\\*_~`|[\]])/g, "\\$1");
}

function formatDay(date) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone: TIME_ZONE,
        weekday: "short",
        month: "short",
        day: "numeric",
    }).format(date);
}

/** A GitHub search link listing every issue the digest counts as closed in the window. */
export function closedSearchUrl(repos, { start, end }) {
    const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
    const q = [
        ...repos.map((r) => `repo:${r}`),
        "is:issue",
        "is:closed",
        "reason:completed",
        `closed:${iso(start)}..${iso(end)}`,
    ].join(" ");
    return `https://github.com/search?type=issues&q=${encodeURIComponent(q)}`;
}

/** The Discord webhook body for the nightly digest, or null when nothing was closed. */
export function buildDigestPayload({ fixed, done, opened }, window, repos) {
    if (fixed.length + done.length === 0) return null;

    const sortItems = (items) => [...items].sort((a, b) => b.number - a.number);
    const moreUrl = closedSearchUrl(repos, window);
    const sections = [
        { heading: `🐛 Fixed (${fixed.length})`, items: sortItems(fixed) },
        { heading: `✨ Done (${done.length})`, items: sortItems(done) },
    ].filter((s) => s.items.length > 0);

    // Each section may use what's left, minus a share kept back for the sections after it, so a
    // long Fixed list can't hide Done entirely.
    const reservePerSection = 800;
    let used = 0;
    const blocks = sections.map(({ heading, items }, index) => {
        const budget =
            MAX_DESCRIPTION_LENGTH -
            used -
            reservePerSection * (sections.length - 1 - index);
        const lines = [`**${heading}**`];
        let length = lines[0].length;
        let shown = 0;
        for (const item of items) {
            const line = `- [#${item.number}](${item.url}) ${escapeMarkdown(item.title)}`;
            const moreLine = `- …and ${items.length - shown} more → [GitHub](${moreUrl})`;
            if (
                shown >= MAX_ITEMS_PER_SECTION ||
                length + line.length + moreLine.length + 2 > budget
            )
                break;
            lines.push(line);
            length += line.length + 1;
            shown++;
        }
        if (shown < items.length)
            lines.push(
                `- …and ${items.length - shown} more → [GitHub](${moreUrl})`,
            );
        const block = lines.join("\n");
        used += block.length + 2;
        return block;
    });

    const openedText = `${opened} new issue${opened === 1 ? "" : "s"} opened`;
    return {
        username: "OpenMarch",
        avatar_url: AVATAR_URL,
        allowed_mentions: { parse: [] },
        embeds: [
            {
                title: `Done today, ${formatDay(window.end)}`,
                description: blocks.join("\n\n"),
                color: 0x2ecc71,
                footer: { text: `${openedText} · ${repos.join(", ")}` },
            },
        ],
    };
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

/** Every issue and pull request in `repo` updated since `since` (closing or opening one updates it). */
async function fetchIssuesUpdatedSince(repo, since) {
    const all = [];
    for (let page = 1; ; page++) {
        const url = `https://api.github.com/repos/${repo}/issues?state=all&since=${since.toISOString()}&per_page=100&page=${page}`;
        const batch = await fetchJson(url, { headers: githubHeaders() });
        all.push(...batch);
        if (batch.length < 100) return all;
    }
}

export async function buildDigest(repos, window) {
    const totals = { fixed: [], done: [], opened: 0 };
    for (const repo of repos) {
        const issues = await fetchIssuesUpdatedSince(repo, window.start);
        const { fixed, done, opened } = classifyIssues(issues, window);
        totals.fixed.push(...fixed);
        totals.done.push(...done);
        totals.opened += opened;
    }
    return buildDigestPayload(totals, window, repos);
}

// ---------------------------------------------------------------------------
// Weekly stats (moved from the n8n "Discord stats bot" workflow; the message is unchanged)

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
    return body.results[0][0];
}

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

function requireEnv(name) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set.`);
    return value;
}

async function post(webhookEnv, payload, dryRun) {
    if (dryRun) {
        console.log(JSON.stringify(payload, null, 2));
        return;
    }
    const response = await fetch(`${requireEnv(webhookEnv)}?wait=true`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!response.ok)
        throw new Error(
            `Discord answered ${response.status}: ${await response.text()}`,
        );
    console.log("Posted to Discord.");
}

function parseArgs(argv) {
    const args = { report: undefined, dryRun: false, end: undefined };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--dry-run") args.dryRun = true;
        else if (argv[i] === "--end") args.end = new Date(argv[++i]);
        else args.report = argv[i];
    }
    return args;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const now = new Date();
    const schedule = process.env.SCHEDULE?.trim();
    const dryRun = args.dryRun || process.env.DRY_RUN === "true";

    let report = args.report || process.env.REPORT;
    let end = args.end ?? now;
    if (schedule) {
        report = reportForCron(schedule);
        const target = report === "stats" ? STATS_HOUR : DIGEST_HOUR;
        if (!cronHitsEasternHour(schedule, now, target)) {
            console.log(
                `Skipping: cron "${schedule}" isn't ${target}:00 Eastern today (daylight-time twin).`,
            );
            return;
        }
        end = scheduledInstant(schedule, now);
    }

    if (report === "digest") {
        const repos = (process.env.DIGEST_REPOS ?? "")
            .split(",")
            .map((r) => r.trim())
            .filter(Boolean);
        const payload = await buildDigest(
            repos.length ? repos : DEFAULT_DIGEST_REPOS,
            digestWindow(end),
        );
        if (!payload) {
            console.log("Nothing was closed in the window; not posting.");
            return;
        }
        await post("DISCORD_DIGEST_WEBHOOK_URL", payload, dryRun);
    } else if (report === "stats") {
        await post("DISCORD_STATS_WEBHOOK_URL", await buildStats(now), dryRun);
    } else {
        throw new Error(`Unknown report "${report}". Use "digest" or "stats".`);
    }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
