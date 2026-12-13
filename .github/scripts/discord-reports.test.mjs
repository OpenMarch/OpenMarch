// Run with: node --test .github/scripts/discord-reports.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    buildStatsPayload,
    cronHitsEasternHour,
    downloadCounts,
    scheduledInstant,
    statsMessage,
    STATS_HOUR,
} from "./discord-reports.mjs";

const at = (iso) => new Date(iso);

test("only the cron that lands on noon Eastern posts", () => {
    // Winter (EST, UTC-5): 17:17 UTC is 12:17 pm.
    const winter = at("2026-12-13T17:30:00Z");
    assert.equal(cronHitsEasternHour("17 17 * * 0", winter, STATS_HOUR), true);
    assert.equal(cronHitsEasternHour("17 16 * * 0", winter, STATS_HOUR), false);
    // Summer (EDT, UTC-4): 16:17 UTC is 12:17 pm.
    const summer = at("2026-07-12T16:30:00Z");
    assert.equal(cronHitsEasternHour("17 16 * * 0", summer, STATS_HOUR), true);
    assert.equal(cronHitsEasternHour("17 17 * * 0", summer, STATS_HOUR), false);
});

test("a run that starts late still reads its own cron slot", () => {
    const late = at("2026-12-13T18:45:00Z"); // the 17:17 run, an hour and a half late
    assert.equal(
        scheduledInstant("17 17 * * 0", late).toISOString(),
        "2026-12-13T17:17:00.000Z",
    );
    assert.equal(cronHitsEasternHour("17 17 * * 0", late, STATS_HOUR), true);
    assert.equal(cronHitsEasternHour("17 16 * * 0", late, STATS_HOUR), false);
});

test("stats message matches the n8n bot's format", () => {
    const downloads = downloadCounts({
        tag_name: "v0.1.7",
        assets: [
            {
                browser_download_url: "https://x/OpenMarch-Setup.exe",
                download_count: 100,
            },
            {
                browser_download_url: "https://x/OpenMarch-Setup.exe.blockmap",
                download_count: 5,
            },
            {
                browser_download_url: "https://x/OpenMarch-arm64.dmg",
                download_count: 40,
            },
            {
                browser_download_url: "https://x/OpenMarch.AppImage",
                download_count: 7,
            },
        ],
    });
    assert.equal(
        statsMessage(downloads, 1200, 1000),
        "## 📥 Download Stats `v0.1.7`\n\n**🚀 Total Downloads:** 152\n\n**Platform Breakdown:**\n- 🪟 Windows: `105`\n- 🍎 macOS: `40`\n- 🐧 Linux: `7`\n" +
            "## 🧑‍💻 Unique Users\n\n- 📅 **Past 30 Days:** `1200` unique users\n- 📈 **Weekly Growth:** `+200` users (+20.00%)",
    );
    assert.match(
        statsMessage(downloads, 900, 1000),
        /📉 .*`-100` users \(-10\.00%\)/,
    );
    assert.match(statsMessage(downloads, 5, 0), /\(\+∞%\)/);
});

test("the payload keeps the bot's name, header and Eastern date", () => {
    const payload = buildStatsPayload("body", at("2026-12-13T17:03:00Z"));
    assert.equal(payload.username, "OpenMarch Stats Bot");
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.deepEqual(payload.embeds[0], {
        author: { name: "Sunday Status Report for Nerds" },
        title: "📊 December 13, 2026",
        description: "body",
    });
});
