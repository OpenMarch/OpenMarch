/**
 * One-way Git → Tolgee sync and backup tooling for OpenMarch desktop translations.
 * Git (`i18n/en.json`, `i18n/*.json`, `i18n-meta/context.json`) is the source of truth;
 * Tolgee serves as the native-speaker review inbox and in-context editor.
 * See docs/conventions/localization.md ("Source of truth and syncing").
 *
 * Authentication: set `TOLGEE_API_KEY` or `TOLGEE_API_KEY_FILE`.
 * Optional env: `TOLGEE_URL` (default https://app.tolgee.io), `TOLGEE_PROJECT_ID` (default from .tolgeerc).
 *
 *   node scripts/i18n/tolgee-sync.mjs status
 *   node scripts/i18n/tolgee-sync.mjs backup --out /tmp/tolgee-backup.json
 *   node scripts/i18n/tolgee-sync.mjs push [--dry-run] [--prune] [--sync-languages] [--enable-protection] [--force-reviewed]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { flatten } from "./ai-translate.mjs";

const ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
);

const APP_LANGUAGE_META = [
    { tag: "en", name: "English", originalName: "English", flagEmoji: "🇺🇸" },
    { tag: "es", name: "Spanish", originalName: "Español", flagEmoji: "🇪🇸" },
    { tag: "fr", name: "French", originalName: "Français", flagEmoji: "🇫🇷" },
    {
        tag: "pt-BR",
        name: "Portuguese (Brazil)",
        originalName: "Português (Brasil)",
        flagEmoji: "🇧🇷",
    },
    {
        tag: "id",
        name: "Indonesian",
        originalName: "Bahasa Indonesia",
        flagEmoji: "🇮🇩",
    },
    {
        tag: "ms",
        name: "Malay",
        originalName: "Bahasa Melayu",
        flagEmoji: "🇲🇾",
    },
    {
        tag: "fil",
        name: "Filipino",
        originalName: "Filipino",
        flagEmoji: "🇵🇭",
    },
    { tag: "ja", name: "Japanese", originalName: "日本語", flagEmoji: "🇯🇵" },
    {
        tag: "zh-Hans",
        name: "Simplified Chinese",
        originalName: "简体中文",
        flagEmoji: "🇨🇳",
    },
    {
        tag: "zh-Hant",
        name: "Traditional Chinese",
        originalName: "繁體中文",
        flagEmoji: "🇹🇼",
    },
    { tag: "th", name: "Thai", originalName: "ไทย", flagEmoji: "🇹🇭" },
];

const readJson = (rel) =>
    JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));

function parseArgs(argv) {
    const flags = {};
    const rest = [];
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith("--")) {
            const name = argv[i].slice(2);
            const next = argv[i + 1];
            if (next === undefined || next.startsWith("--")) flags[name] = true;
            else flags[name] = argv[++i];
        } else rest.push(argv[i]);
    }
    return { flags, rest };
}

function getApiKey() {
    if (process.env.TOLGEE_API_KEY?.trim()) {
        return process.env.TOLGEE_API_KEY.trim();
    }
    if (process.env.TOLGEE_API_KEY_FILE?.trim()) {
        return readFileSync(
            process.env.TOLGEE_API_KEY_FILE.trim(),
            "utf8",
        ).trim();
    }
    throw new Error(
        "Missing Tolgee credentials: set TOLGEE_API_KEY or TOLGEE_API_KEY_FILE",
    );
}

function createClient() {
    const rc = readJson(".tolgeerc");
    const baseUrl = (process.env.TOLGEE_URL || "https://app.tolgee.io").replace(
        /\/+$/,
        "",
    );
    const projectId = Number(process.env.TOLGEE_PROJECT_ID || rc.projectId);
    const apiKey = getApiKey();

    async function request(method, endpoint, body) {
        const url = `${baseUrl}${endpoint}`;
        for (let attempt = 0; attempt < 5; attempt++) {
            const res = await fetch(url, {
                method,
                headers: {
                    "X-API-Key": apiKey,
                    ...(body !== undefined
                        ? { "Content-Type": "application/json" }
                        : {}),
                },
                body: body !== undefined ? JSON.stringify(body) : undefined,
            });
            if (res.status === 429 || res.status >= 500) {
                const waitMs = 1000 * (attempt + 1);
                await new Promise((r) => setTimeout(r, waitMs));
                continue;
            }
            const text = await res.text();
            const parsed = text ? JSON.parse(text) : null;
            if (!res.ok) {
                throw new Error(
                    `${method} ${endpoint} failed (${res.status}): ${text.slice(0, 400)}`,
                );
            }
            return parsed;
        }
        throw new Error(`${method} ${endpoint} failed after retries`);
    }

    return { baseUrl, projectId, request };
}

async function fetchAllRemoteTranslations(client, languageTags) {
    const keys = [];
    let cursor = null;
    let hasMore = true;
    const langQuery = languageTags
        .map((tag) => `languages=${encodeURIComponent(tag)}`)
        .join("&");

    while (hasMore) {
        const cursorParam = cursor
            ? `&cursor=${encodeURIComponent(cursor)}`
            : "";
        const res = await client.request(
            "GET",
            `/v2/projects/${client.projectId}/translations?size=100&${langQuery}${cursorParam}`,
        );
        const batch = res?._embedded?.keys ?? [];
        keys.push(...batch);
        if (!res?.nextCursor || batch.length === 0) {
            hasMore = false;
        } else {
            cursor = res.nextCursor;
        }
    }
    return keys;
}

async function waitForBatchJob(client, jobId) {
    for (let attempt = 0; attempt < 600; attempt++) {
        const job = await client.request(
            "GET",
            `/v2/projects/${client.projectId}/batch-jobs/${jobId}`,
        );
        if (job.status === "SUCCESS") return job;
        if (job.status === "FAILED" || job.status === "CANCELLED") {
            throw new Error(
                `Tolgee batch job ${jobId} ended with status ${job.status}: ${job.errorMessage ?? ""}`,
            );
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`Tolgee batch job ${jobId} timed out`);
}

async function runPool(items, concurrency, worker) {
    let index = 0;
    let completed = 0;
    async function next() {
        while (index < items.length) {
            const current = index++;
            await worker(items[current], current);
            completed++;
            if (completed % 250 === 0 || completed === items.length) {
                console.log(`  progress: ${completed}/${items.length}`);
            }
        }
    }
    await Promise.all(
        Array.from({ length: Math.min(concurrency, items.length) }, () =>
            next(),
        ),
    );
}

async function cmdStatus(client) {
    const project = await client.request(
        "GET",
        `/v2/projects/${client.projectId}`,
    );
    const stats = await client.request(
        "GET",
        `/v2/projects/${client.projectId}/stats`,
    );
    const langsRes = await client.request(
        "GET",
        `/v2/projects/${client.projectId}/languages?size=100`,
    );
    const remoteLangs = (langsRes?._embedded?.languages ?? []).map(
        (l) => l.tag,
    );
    const localLangs = APP_LANGUAGE_META.map((l) => l.tag);
    const missingLangs = localLangs.filter((t) => !remoteLangs.includes(t));
    const localEn = flatten(readJson("i18n/en.json"));

    console.log(`Project: ${project.name} (#${project.id})`);
    console.log(
        `Settings: suggestionsMode=${project.suggestionsMode ?? "unknown"}, translationProtection=${project.translationProtection ?? "unknown"}`,
    );
    console.log(
        `Keys: local=${Object.keys(localEn).length}, remote=${stats.keyCount ?? "unknown"}`,
    );
    console.log(
        `Languages: remote=[${remoteLangs.join(", ")}], missing=[${missingLangs.join(", ") || "none"}]`,
    );
    for (const ls of stats.languageStats ?? []) {
        console.log(
            `  ${ls.languageTag.padEnd(7)}  translated=${String(ls.translatedKeyCount).padStart(4)}  reviewed=${String(ls.reviewedKeyCount).padStart(4)}  untranslated=${String(ls.untranslatedKeyCount).padStart(4)}`,
        );
    }
}

async function cmdBackup(client, outFile) {
    if (!outFile) throw new Error("backup requires --out <file>");
    const project = await client.request(
        "GET",
        `/v2/projects/${client.projectId}`,
    );
    const langsRes = await client.request(
        "GET",
        `/v2/projects/${client.projectId}/languages?size=100`,
    );
    const languages = langsRes?._embedded?.languages ?? [];
    const tags = languages.map((l) => l.tag);
    const keys = await fetchAllRemoteTranslations(client, tags);
    const snapshot = {
        exportedAt: new Date().toISOString(),
        projectId: client.projectId,
        project,
        languages,
        keyCount: keys.length,
        keys,
    };
    writeFileSync(outFile, JSON.stringify(snapshot, null, 2) + "\n");
    console.log(
        `Backed up ${keys.length} keys across ${languages.length} languages → ${outFile}`,
    );
}

async function cmdPush(client, flags) {
    const dryRun = Boolean(flags["dry-run"]);
    const prune = Boolean(flags.prune);
    const syncLanguages = Boolean(flags["sync-languages"]);
    const enableProtection = Boolean(flags["enable-protection"]);
    const forceReviewed = Boolean(flags["force-reviewed"]);

    const project = await client.request(
        "GET",
        `/v2/projects/${client.projectId}`,
    );
    const langsRes = await client.request(
        "GET",
        `/v2/projects/${client.projectId}/languages?size=100`,
    );
    const remoteLangTags = new Set(
        (langsRes?._embedded?.languages ?? []).map((l) => l.tag),
    );

    const missingLangMeta = APP_LANGUAGE_META.filter(
        (m) => !remoteLangTags.has(m.tag),
    );
    if (missingLangMeta.length > 0) {
        if (syncLanguages) {
            for (const lang of missingLangMeta) {
                console.log(
                    `${dryRun ? "[dry-run] " : ""}Creating language ${lang.tag} (${lang.name})`,
                );
                if (!dryRun) {
                    await client.request(
                        "POST",
                        `/v2/projects/${client.projectId}/languages`,
                        {
                            name: lang.name,
                            originalName: lang.originalName,
                            tag: lang.tag,
                            flagEmoji: lang.flagEmoji,
                        },
                    );
                    remoteLangTags.add(lang.tag);
                }
            }
        } else {
            console.log(
                `Note: missing languages in Tolgee (${missingLangMeta.map((m) => m.tag).join(", ")}); pass --sync-languages to create them.`,
            );
        }
    }

    if (enableProtection) {
        console.log(
            `${dryRun ? "[dry-run] " : ""}Enabling suggestionsMode=ENABLED and translationProtection=PROTECT_REVIEWED`,
        );
        if (!dryRun) {
            await client.request("PUT", `/v2/projects/${client.projectId}`, {
                name: project.name,
                description:
                    project.description ||
                    "Desktop app localization for OpenMarch. English keys and context notes are maintained in Git; native speakers review and suggest improvements here.",
                baseLanguageId: project.baseLanguage?.id,
                suggestionsMode: "ENABLED",
                translationProtection: "PROTECT_REVIEWED",
                icuPlaceholders: true,
            });
        }
    }

    const activeLangs = APP_LANGUAGE_META.map((m) => m.tag).filter(
        (tag) => remoteLangTags.has(tag) || (dryRun && syncLanguages),
    );
    const localByLang = Object.fromEntries(
        activeLangs.map((tag) => [tag, flatten(readJson(`i18n/${tag}.json`))]),
    );
    const localEn = localByLang.en;
    const localContext = readJson("i18n-meta/context.json");
    const localKeyNames = Object.keys(localEn);
    const localKeySet = new Set(localKeyNames);

    const fetchTags = [...remoteLangTags];
    console.log(
        `Fetching current Tolgee keys (${fetchTags.length} languages)…`,
    );
    const remoteKeys = await fetchAllRemoteTranslations(client, fetchTags);
    const remoteByName = new Map(remoteKeys.map((k) => [k.keyName, k]));

    const toCreate = localKeyNames.filter((name) => !remoteByName.has(name));
    const toPrune = remoteKeys.filter((k) => !localKeySet.has(k.keyName));
    const existingNames = localKeyNames.filter((name) =>
        remoteByName.has(name),
    );

    const descUpdates = [];
    const translationUpdates = [];
    let skippedReviewed = 0;

    for (const name of existingNames) {
        const remote = remoteByName.get(name);
        const wantedDesc = localContext[name] ?? "";
        if ((remote.keyDescription ?? "") !== wantedDesc) {
            descUpdates.push({
                keyId: remote.keyId,
                keyName: name,
                description: wantedDesc,
            });
        }

        const remoteEn = remote.translations?.en?.text;
        const englishChanged = remoteEn !== localEn[name];
        const changedLangs = {};
        for (const tag of activeLangs) {
            const localVal = localByLang[tag][name];
            if (localVal === undefined) continue;
            const remoteTr = remote.translations?.[tag];
            if (remoteTr?.text === localVal) continue;
            if (
                tag !== "en" &&
                remoteTr?.state === "REVIEWED" &&
                !englishChanged &&
                !forceReviewed
            ) {
                skippedReviewed++;
                continue;
            }
            changedLangs[tag] = localVal;
        }
        if (Object.keys(changedLangs).length > 0) {
            translationUpdates.push({
                keyName: name,
                translations: changedLangs,
            });
        }
    }

    console.log(
        `Plan: create=${toCreate.length}, updateTranslations=${translationUpdates.length}, updateDescriptions=${descUpdates.length}, prune=${prune ? toPrune.length : 0} (orphans found=${toPrune.length}), skippedReviewed=${skippedReviewed}`,
    );

    if (dryRun) return;

    if (prune && toPrune.length > 0) {
        console.log(`Pruning ${toPrune.length} orphan keys…`);
        for (let i = 0; i < toPrune.length; i += 500) {
            const chunk = toPrune.slice(i, i + 500).map((k) => k.keyId);
            const job = await client.request(
                "POST",
                `/v2/projects/${client.projectId}/start-batch-job/delete-keys`,
                { keyIds: chunk },
            );
            if (job?.id) await waitForBatchJob(client, job.id);
        }
    }

    if (toCreate.length > 0) {
        console.log(
            `Creating ${toCreate.length} new keys across ${activeLangs.length} languages…`,
        );
        const createdChunks = [];
        for (let i = 0; i < toCreate.length; i += 50) {
            createdChunks.push(toCreate.slice(i, i + 50));
        }
        let createdSoFar = 0;
        for (const chunk of createdChunks) {
            const keysPayload = chunk.map((name) => {
                const translations = {};
                for (const tag of activeLangs) {
                    if (localByLang[tag][name] !== undefined) {
                        translations[tag] = localByLang[tag][name];
                    }
                }
                return {
                    name,
                    description: localContext[name] ?? undefined,
                    translations,
                };
            });
            await client.request(
                "POST",
                `/v2/projects/${client.projectId}/keys/import`,
                { keys: keysPayload },
            );
            createdSoFar += chunk.length;
            if (createdSoFar % 500 === 0 || createdSoFar === toCreate.length) {
                console.log(`  created: ${createdSoFar}/${toCreate.length}`);
            }
        }
    }

    if (translationUpdates.length > 0) {
        console.log(
            `Updating translations on ${translationUpdates.length} existing keys…`,
        );
        await runPool(translationUpdates, 6, async (item) => {
            await client.request(
                "PUT",
                `/v2/projects/${client.projectId}/translations`,
                {
                    key: item.keyName,
                    translations: item.translations,
                },
            );
        });
    }

    // Re-check descriptions (also covers any keys where /keys/import ignored description)
    console.log("Syncing translator context descriptions…");
    const refreshed = await fetchAllRemoteTranslations(client, ["en"]);
    const missingDescs = [];
    for (const remote of refreshed) {
        const wanted = localContext[remote.keyName];
        if (wanted && (remote.keyDescription ?? "") !== wanted) {
            missingDescs.push({
                keyId: remote.keyId,
                keyName: remote.keyName,
                description: wanted,
            });
        }
    }
    if (missingDescs.length > 0) {
        console.log(`Updating ${missingDescs.length} key descriptions…`);
        await runPool(missingDescs, 8, async (item) => {
            await client.request(
                "PUT",
                `/v2/projects/${client.projectId}/keys/${item.keyId}`,
                {
                    name: item.keyName,
                    description: item.description,
                },
            );
        });
    }

    console.log("Tolgee sync complete.");
}

async function main(argv) {
    const [command, ...more] = argv;
    const { flags } = parseArgs(more);
    const client = createClient();

    if (command === "status") {
        await cmdStatus(client);
        return 0;
    }
    if (command === "backup") {
        await cmdBackup(client, flags.out);
        return 0;
    }
    if (command === "push") {
        await cmdPush(client, flags);
        return 0;
    }

    console.error(
        "usage: tolgee-sync.mjs status | backup --out <file> | push [--dry-run] [--prune] [--sync-languages] [--enable-protection]",
    );
    return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).then(
        (code) => {
            process.exitCode = code;
        },
        (err) => {
            console.error(err.message);
            process.exitCode = 1;
        },
    );
}
