---
name: translate-desktop
description: Run an incremental desktop translation pass (missing and stale keys across all 10 non-English locales), check translation status, or sync released locales to Tolgee. Use before a release version bump, when asked how translations look or to translate/update desktop keys, or after a release to push locales to Tolgee.
---

<!-- cspell:words tolgeerc -->

# Translate Desktop

Keeps the 10 non-English desktop locales (`es`, `fr`, `pt-BR`, `ja`, `id`, `ms`, `fil`, `zh-Hans`, `zh-Hant`, `th`) complete and current against `apps/desktop/i18n/en.json`.

Git (`apps/desktop/i18n/*.json` and `apps/desktop/i18n-meta/`) is the source of truth for shipped strings. Tolgee is the native-speaker review inbox synced after releases.

Read `docs/conventions/localization.md` ("Translating") for background; style rules live in `apps/desktop/i18n-meta/style.md` and agreed terms in `apps/desktop/i18n-meta/glossary.json`.

## 1. Check status

```sh
pnpm --dir apps/desktop i18n:status
```

- Missing, stale (English changed since `apps/desktop/i18n-meta/en-snapshot.json`), and orphan counts are reported per language.
- If every language is at 0 missing, 0 stale, and 0 orphans, report clean and stop (unless asked to sync Tolgee or revisit all keys with `--all`).

Done when you have the exact missing, stale, and orphan counts from current `origin/main`.

## 2. Prepare batches

Branch from current `origin/main` first. Keep working batches in a temp folder outside the repo (`$WORK`).

For each language with missing or stale keys, prepare batches of ~100 keys (`--parts N --part I`):

```sh
cd apps/desktop
node scripts/i18n/ai-translate.mjs prepare <lang> --parts <N> --part <I> --out "$WORK/<lang>.part<I>.in.json"
```

`prepare` selects both missing keys and keys whose English changed since `en-snapshot.json` (marked `stale: true` with `previousEnglish`).

Done when every language needing updates has batch files covering all of its missing and stale keys.

## 3. Translate and check each batch

For each language (parallelize across languages when updating more than ~30 keys per language):

1. Read `apps/desktop/i18n-meta/style.md` (the shared rules and that language's section) and `apps/desktop/i18n-meta/glossary.json`.
2. Translate each batch item using its `note` (and `current` + `previousEnglish` when `stale: true`), matching existing UI labels in `apps/desktop/i18n/<lang>.json`. Write `{ "<key>": "<translation>" }` to `$WORK/<lang>.part<I>.out.json`.
3. Validate every batch from the main session before merging:

```sh
cd apps/desktop
node scripts/i18n/ai-translate.mjs check <lang> "$WORK/<lang>.part<I>.in.json" "$WORK/<lang>.part<I>.out.json"
```

Fix every error (must exit 0) and resolve every real glossary, spacing, punctuation, or untranslated-text warning; leave only confirmed false positives (e.g. "undo step" vs marching step).

Done when every batch across all 10 languages exits 0 with no unresolved real warnings.

## 4. Merge, snapshot, and verify

```sh
cd apps/desktop
for lang in es fr pt-BR ja id ms fil zh-Hans zh-Hant th; do
  node scripts/i18n/ai-translate.mjs merge "$lang" "$WORK/$lang".part*.out.json
done
node scripts/i18n/ai-translate.mjs snapshot
pnpm i18n:status --check
pnpm check:i18n
pnpm test:check-i18n
pnpm exec vitest run electron/main/__test__/i18n.test.ts electron/main/__test__/i18nFallback.test.ts
pnpm exec prettier --check 'i18n/*.json' 'i18n-meta/en-snapshot.json'
```

- `merge` preserves English key order and drops orphan keys automatically.
- Update `en-snapshot.json` only after all 10 languages pass so feature PRs never conflict on it.
- Open a PR containing only the locale files and `en-snapshot.json`. Note explicitly in the PR body that strings are AI-translated and have not had native-speaker wording review yet.

Done when `i18n:status --check`, `check:i18n`, tests, and Prettier all exit 0 and the PR is open against current `main`.

## 5. Sync to Tolgee (after release or when requested)

Push released strings and translator notes to Tolgee so volunteers using the in-app editor see the keys that actually shipped. Requires `TOLGEE_API_KEY` or `TOLGEE_API_KEY_FILE`.

```sh
cd apps/desktop
node scripts/i18n/tolgee-sync.mjs backup --out "$WORK/tolgee-backup.json"
node scripts/i18n/tolgee-sync.mjs push --prune --dry-run
node scripts/i18n/tolgee-sync.mjs push --prune
node scripts/i18n/tolgee-sync.mjs status
```

- Always back up and dry-run before pushing with `--prune`.
- `tolgee-sync.mjs push` preserves Tolgee `REVIEWED` strings unless English changed.
- Never run `tolgee pull` directly into `apps/desktop/i18n/`; `.tolgeerc` stages pulls in `.tolgee-pull/`.

Done when `tolgee-sync.mjs status` shows all 11 languages matching local `en.json` key count with 0 missing languages.
