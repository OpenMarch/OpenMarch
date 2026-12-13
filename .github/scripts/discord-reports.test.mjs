// Run with: node --test .github/scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    buildDigestPayload,
    classifyIssues,
    cronHitsEasternHour,
    digestWindow,
    DIGEST_HOUR,
    downloadCounts,
    reportForCron,
    scheduledInstant,
    statsMessage,
    STATS_HOUR,
} from "./discord-reports.mjs";

const at = (iso) => new Date(iso);

test("only the cron that lands on 9 pm Eastern posts the digest", () => {
    // Winter (EST, UTC-5): 02:07 UTC is 9:07 pm.
    const winter = at("2026-12-12T02:20:00Z");
    assert.equal(cronHitsEasternHour("7 2 * * *", winter, DIGEST_HOUR), true);
    assert.equal(cronHitsEasternHour("7 1 * * *", winter, DIGEST_HOUR), false);
    // Summer (EDT, UTC-4): 01:07 UTC is 9:07 pm.
    const summer = at("2026-07-10T02:20:00Z");
    assert.equal(cronHitsEasternHour("7 1 * * *", summer, DIGEST_HOUR), true);
    assert.equal(cronHitsEasternHour("7 2 * * *", summer, DIGEST_HOUR), false);
});

test("a run that starts late still reads its own cron slot", () => {
    const late = at("2026-12-12T03:45:00Z"); // the 02:07 run, an hour and a half late
    assert.equal(
        scheduledInstant("7 2 * * *", late).toISOString(),
        "2026-12-12T02:07:00.000Z",
    );
    assert.equal(cronHitsEasternHour("7 2 * * *", late, DIGEST_HOUR), true);
    assert.equal(cronHitsEasternHour("7 1 * * *", late, DIGEST_HOUR), false);
});

test("Sunday stats post at noon Eastern in both seasons", () => {
    assert.equal(reportForCron("3 17 * * 0"), "stats");
    assert.equal(reportForCron("7 2 * * *"), "digest");
    assert.equal(
        cronHitsEasternHour(
            "3 17 * * 0",
            at("2026-12-13T17:10:00Z"),
            STATS_HOUR,
        ),
        true,
    );
    assert.equal(
        cronHitsEasternHour(
            "3 16 * * 0",
            at("2026-12-13T17:10:00Z"),
            STATS_HOUR,
        ),
        false,
    );
    assert.equal(
        cronHitsEasternHour(
            "3 16 * * 0",
            at("2026-07-12T16:10:00Z"),
            STATS_HOUR,
        ),
        true,
    );
});

test("digest windows meet end to end across daylight-saving changes", () => {
    // 9:07 pm Eastern on Sat Mar 7, Sun Mar 8 (clocks went forward that morning) and Mon Mar 9, 2026.
    const sat = at("2026-03-08T02:07:00Z");
    const sun = at("2026-03-09T01:07:00Z");
    const mon = at("2026-03-10T01:07:00Z");
    assert.equal(digestWindow(sun).start.getTime(), sat.getTime());
    assert.equal(digestWindow(mon).start.getTime(), sun.getTime());
    // Clocks go back on Sun Nov 1, 2026.
    const oct31 = at("2026-11-01T01:07:00Z");
    const nov1 = at("2026-11-02T02:07:00Z");
    assert.equal(digestWindow(nov1).start.getTime(), oct31.getTime());
});

const issue = (overrides) => ({
    number: 1,
    title: "An issue",
    html_url: "https://github.com/OpenMarch/OpenMarch/issues/1",
    state: "closed",
    state_reason: "completed",
    created_at: "2026-11-01T00:00:00Z",
    closed_at: "2026-12-12T00:00:00Z",
    labels: [],
    ...overrides,
});

test("classifyIssues sorts fixes, skips CI, not planned, PRs and other days", () => {
    const window = {
        start: at("2026-12-11T02:07:00Z"),
        end: at("2026-12-12T02:07:00Z"),
    };
    const result = classifyIssues(
        [
            issue({ number: 10, labels: [{ name: "bug" }] }),
            issue({ number: 11, labels: [{ name: "enhancement" }] }),
            issue({ number: 12, labels: [{ name: "area:infra-ci" }] }),
            issue({ number: 13, state_reason: "not_planned" }),
            issue({ number: 14, pull_request: {} }),
            issue({ number: 15, closed_at: "2026-12-12T03:00:00Z" }),
            issue({
                number: 16,
                state: "open",
                closed_at: null,
                created_at: "2026-12-11T12:00:00Z",
            }),
        ],
        window,
    );
    assert.deepEqual(
        result.fixed.map((i) => i.number),
        [10],
    );
    assert.deepEqual(
        result.done.map((i) => i.number),
        [11],
    );
    assert.equal(result.opened, 1);
});

test("digest message lists fixes first, caps long lists and stays quiet on empty nights", () => {
    const window = {
        start: at("2026-12-11T02:07:00Z"),
        end: at("2026-12-12T02:07:00Z"),
    };
    const item = (n) => ({
        number: n,
        title: `Title *${n}*`,
        url: `https://example.com/${n}`,
    });
    const done = Array.from({ length: 20 }, (_, i) => item(100 + i));
    const payload = buildDigestPayload(
        { fixed: [item(5)], done, opened: 3 },
        window,
        ["OpenMarch/OpenMarch"],
    );
    const [embed] = payload.embeds;
    assert.equal(embed.title, "Done today, Fri, Dec 11");
    assert.match(
        embed.description,
        /^\*\*🐛 Fixed \(1\)\*\*\n- \[#5\]\(https:\/\/example.com\/5\) Title \\\*5\\\*/,
    );
    assert.match(embed.description, /\*\*✨ Done \(20\)\*\*\n- \[#119\]/);
    assert.match(
        embed.description,
        /…and 5 more → \[GitHub\]\(https:\/\/github.com\/search/,
    );
    assert.ok(embed.description.length <= 4096);
    assert.equal(
        embed.footer.text,
        "3 new issues opened · OpenMarch/OpenMarch",
    );
    assert.deepEqual(payload.allowed_mentions, { parse: [] });

    assert.equal(
        buildDigestPayload({ fixed: [], done: [], opened: 4 }, window, ["a/b"]),
        null,
    );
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
});
