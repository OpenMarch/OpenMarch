---
name: release
description: Ship a new public version of the OpenMarch desktop app and web editor, from picking the version to checking that the published release reaches users. Use only when the owner asks to release, ship or publish a version of OpenMarch, or invokes /release, optionally with a version ("/release 0.2.3", "/release minor").
---

# Release OpenMarch

Ships what's on `main` as a full release: inspect and confirm once with the owner, then bump, test, write notes, tag, build, verify the draft, publish, and check.

Two steps can't be taken back:

- **Pushing the tag** sends the Snap to every Linux user on `stable` as soon as it builds, before the GitHub release exists. Everything that could stop the release happens before the tag.
- **Publishing** offers the update to every install.

Stop **once**, right after step 1, to confirm with the owner that they want to release what's on `main`. Once they say yes, run steps 2 through 9 without pausing for another approval—stop only if a check fails or testing finds something that should hold the release.

`docs/releases/beta.md` explains who gets which updates, how to write notes and what to do when a build breaks. Read it before starting. For a beta (`0.3.0-beta.1`), follow that document instead of this one.

If `~/.claude/openmarch/release-testing/README.md` exists, read it too: it says how to reach the test machines from here.

Set these in each command block; shell variables don't carry over:

```sh
R=OpenMarch/OpenMarch; V=0.2.4; PREV=v0.2.3   # new version, last published tag
```

Keep working files in one folder outside the repo, called `$WORK` below.

## 1. See what would ship and confirm with the owner

```sh
git fetch origin && git fetch origin --tags --force
gh api repos/$R/releases/latest --jq .tag_name                     # PREV
git log $PREV..origin/main --oneline
git diff --stat $PREV..origin/main -- apps/desktop/electron/database/migrations \
  .github/workflows/desktop-release.yaml actions 'apps/desktop/electron-builder*'
gh issue list -R $R --search '"next release" in:title,body' --state open
gh api repos/$R/releases --jq '.[]|select(.draft)|.tag_name'       # leftover drafts
```

- **Version:** use the one given. With none, take the next patch, even when it has new features (0.2.2 did). Go to a new minor only when asked.
- **Issues marked for the next release** are part of the job. Do them in step 3 and report their results at the end.
- **Open bugs in anything new since `PREV`:** search for them. Each is either fixed first or listed under Known problems.
- **Packaging, migration or workflow changes** need extra testing in step 3. The nightly builds neither the Snap nor the `.deb`, so a change to those is first built by the tag. Flag that up front.

Stop here once and send the owner a concise confirmation: the version, what's in it, any open bugs, packaging/migration/workflow changes, and open "next release" issues, asking whether to go ahead and release it. Once they say yes, carry straight through steps 2–9 without asking again unless a check fails or testing finds a blocker.

## 2. Bump the version

Open a pull request that changes only `version` in `apps/desktop/package.json`, titled `Bump the desktop app to $V`. Use the repository's template. #1322 is a good example. Every required check must be green, then squash-merge it. Merging it ships nothing.

Work on steps 3 and 4 while the checks run.

The merge commit is the release commit, `$SHA` below. Later commits on `main` aren't in this release.

```sh
git show $SHA:apps/desktop/package.json | grep '"version"'
```

## 3. Test the nightly

The nightly is signed like a release and holds the same code. Find the commit it was built from and check that nothing in the app differs from the release commit (the bump's branch, until it merges) except the version:

```sh
N=$(gh release view v0.0.0-nightly -R $R --json name --jq .name); echo "$N"
gh run list -R $R -w nightly.yaml -L 60 --json number,headSha \
  --jq ".[]|select(.number==${N##*.})|.headSha"
git diff --stat <nightly sha> $SHA -- apps/desktop packages pnpm-lock.yaml
```

If more than the version differs, wait for a newer nightly. Each new nightly deletes the previous build's files, so download the older one first for the update test.

On a real Windows and a real macOS machine:

1. Install it. The signature is valid and it opens.
2. Open a current show, and a 0.1.7 show (`apps/desktop/electron/database/__test__/v017-files/realistic.dots`). The old one converts and leaves a `.pre-conversion.dots` copy.
3. Play with music, open the 3D View, export a drill chart PDF, coordinate sheets and a short video. Open the exported files; a "done" message isn't proof.
4. Edit, quit, reopen: the edit is there.
5. Update from an older nightly with the app's own **Update now**. It restarts on the new version with the show open.
6. Try the riskiest new features in this release, and whatever step 1 turned up.

Look at screenshots as you go. A failure that ships to users stops the release: report it and fix it on `main` first. The version number isn't spent until the tag is pushed, so the same number still works.

## 4. Write the notes

Write `$WORK/notes.md`, starting from the last release's (`gh release view $PREV -R $R --json body --jq .body`):

- One sentence on what the release brings, then `## New`, `## Changed`, `## Fixed`, `## Known problems` and `## Updating`. Leave out empty sections.
- Read the pull requests, not just their titles, and check each claim against the app or the code. Leave out what users can't notice: tests, docs, refactors, and fixes to things that never shipped.
- The app's update dialog shows only the bold start of each bullet under New, Changed and Fixed. Each has to make sense alone, say what's true now rather than what was broken, and stay under about 45 characters.
- Use the app's own names for things. No pull request numbers.
- Keep the `## Updating` section for people coming from 0.1.7. Add the last version to its "From" line.

```sh
grep -oE '^- \*\*[^*]+\*\*' $WORK/notes.md | sed 's/^- \*\*//;s/\*\*$//' | awk '{print length($0), $0}' | sort -rn | head
```

## 5. Pre-tag gate

Before pushing the tag, verify every gate:

- The bump pull request is squash-merged, `$SHA` is on `main` with every required check green, and `git show $SHA:apps/desktop/package.json | grep '"version"'` matches `$V`.
- The tag is free (`git ls-remote --tags origin "v$V"` prints nothing).
- Windows and macOS testing in step 3 passed with no release blockers (and any "next release" issues are checked).
- `$WORK/notes.md` is written and its bold-lead lengths are checked.

If every gate passes, continue straight to step 6 without pausing for another approval.

**Stop and ask the owner only if a gate fails or finds a surprise** (a test regression, signing/notarization failure, or an unexpected risk since step 1). Report:

- the version and what failed or changed
- test results by platform, and what wasn't tested
- known bugs that would ship
- your recommendation, ship or hold, with the reason

## 6. Tag and build

```sh
git tag v$V $SHA && git push origin refs/tags/v$V
gh run list -R $R -w desktop-release.yaml -L 1
```

Never push any other tag: GitHub's release feed lists bare tags, and beta installs would try to update from one. Never move or reuse a tag once it's pushed. If the build is broken in a way a rerun can't fix, fix `main` and ship the next number.

The build takes 20 to 30 minutes. Wait in the background. If a job fails, see "When something goes wrong" in `docs/releases/beta.md`.

## 7. Check the draft, then publish

Every job must be green, with **one** draft for the tag (two build jobs can each create one):

```sh
gh api repos/$R/releases --jq ".[]|select(.tag_name==\"v$V\")|\"\(.id) draft=\(.draft)\",(.assets[]|\"  \(.name) \(.size)\")"
```

The workflow uploads 19 files: 5 `latest-<arch>*.yml` feeds, plus installers for macOS arm64 and x64, Windows, and Linux x64 and arm64. Compare the names with the last release's.

Add the four feeds without an architecture in their name. Old beta installs look for those, and the workflow only makes them for betas:

```sh
gh release download v$V -R $R -p 'latest-*.yml' -D $WORK/feeds --clobber
scripts/prerelease-update-feed.sh $WORK/feeds $WORK/out latest
gh release upload v$V -R $R $WORK/out/*.yml --clobber
```

Now there are 23 files. Then test the real update before anyone else gets it: install `$PREV` on Windows, point it at a local copy of the draft's files, and press **Update now**. It should restart on `$V` with the show open.

Publishing resets the `website` branch to `$SHA`. List the website changes published early that this release doesn't have, because they merged after `$SHA`:

```sh
git fetch origin main
if git fetch origin website; then
  git log FETCH_HEAD --not $SHA --format=%B |
    sed -n 's/^(cherry picked from commit \([0-9a-f]\{40\}\))$/\1/p' |
    while read -r c; do git merge-base --is-ancestor $c $SHA || git log -1 --format='%h %s' $c; done
fi
```

Keep the pull request numbers it prints. No `website` branch yet means there are none.

Publish:

```sh
gh release edit v$V -R $R --title "$V" --notes-file $WORK/notes.md \
  --draft=false --prerelease=false --latest
```

## 8. Check that it reached everyone

```sh
gh api repos/$R/releases/latest --jq '.tag_name,.html_url'
for f in latest-arm64-mac latest-x64-mac latest-x64 latest-x64-linux latest-arm64-linux-arm64 \
  latest-mac latest latest-linux latest-linux-arm64; do
  echo "$f $(curl -sL https://github.com/$R/releases/latest/download/$f.yml | grep -m1 version)"
done
curl -s -H 'Snap-Device-Series: 16' \
  'https://api.snapcraft.io/v2/snaps/info/openmarch?fields=version,revision' |
  python3 -c "import json,sys;[print(c['channel']['name'],c['channel']['architecture'],c['version']) for c in json.load(sys.stdin)['channel-map']]"
gh run list -R $R -w web-editor.yaml -L 1
gh run list -R $R -w homebrew-tap.yaml -L 1
gh run list -R OpenMarch/homebrew-tap -w test.yml -L 1
git ls-remote origin refs/heads/stable refs/heads/website          # both equal $SHA
gh api "repos/$R/commits/$SHA/check-runs?per_page=100" \
  --jq '.check_runs[]|select(.name|test("Workers Builds|Pages"))|"\(.name) \(.status) \(.conclusion)"'
```

- All nine feeds say `$V`.
- The Snap is `$V` on `stable` for amd64. arm64 has no current Snap and stays on an old version.
- `homebrew-tap.yaml` synced `OpenMarch/homebrew-tap` to `$V` and the tap's `test.yml` workflow passed on both Apple Silicon and Intel.
- The web editor deploys from the `stable` branch, which publishing moves. Wait for the `openmarch-editor` build, then open <https://editor.openmarch.com>.
- openmarch.com and its user guide deploy from the `website` branch, which publishing also moves. Wait for the Cloudflare Pages `openmarch` build, then check that the guide covers this version's changes. Next, publish the changes step 7 listed again, oldest first: `gh workflow run publish-website.yaml -f pull_request=<number>`, each after the last one finishes. `website` is then ahead of `$SHA`. If `apps/website/README.md` still has a "Not switched yet" section, openmarch.com builds from `main`: tell the owner this release makes the switch possible, and give them that section's steps.

## 9. Finish

- Put the test machines back as you found them, and delete downloaded installers.
- Close or comment on the "next release" issues that this release settled.
- If a step here was wrong or missing, fix this skill in a pull request.
- Report: the release link, a short table of where it's live, what wasn't tested, and known bugs that shipped.
