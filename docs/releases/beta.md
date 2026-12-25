# Releasing a beta

How to ship a new public beta of OpenMarch. Development happens on the main repository, `OpenMarch/OpenMarch`: issues, pull requests and nightlies. A beta is built by the signed release workflow from the branch `prerelease/<major>.<minor>` (`prerelease/0.3` next).

`prerelease/<major>.<minor>` only ever holds commits from `main`. Nothing is committed to it directly, so each beta is a commit on `main`.

The 0.2 betas came from the fork `AlexDumo/OpenMarch-timeline`, where development happened until 0.2.0 shipped. [How 0.2.0 was released](#how-020-was-released) records how that ended.

## Where each build lives

| Build        | Comes from                                         | Who gets it                                                               |
| ------------ | -------------------------------------------------- | ------------------------------------------------------------------------- |
| Nightly      | every push to `main`                               | anyone who downloads it; installs as "OpenMarch Nightly"                  |
| Beta         | a `v0.3.0-beta.N` tag on `prerelease/0.3`          | Discord testers; beta installs update to newer betas on their own         |
| Release      | a `v0.3.0` tag on `main`                           | everyone; see [Who gets updates](#who-gets-updates)                       |
| Preview site | `prerelease/0.3`, built by Cloudflare on each push | preview.openmarch.com: website, guide and web editor for the current beta |

## Version numbers and tags

- **Format:** `<major>.<minor>.0-beta.N` (`0.3.0-beta.N` next), with N counting up from 1 (`beta.1`, `beta.2`, … `beta.10`). The version in `apps/desktop/package.json` and the tag must match exactly: version `0.3.0-beta.3` is tag `v0.3.0-beta.3`. The release build names the release from the version, and the preview site links its downloads to `v<version>`.
- **Only `beta`.** Don't switch to `rc`, `pre` or anything else partway through. The auto-updater moves a beta install to a newer `alpha` or `beta` version only, so a `-rc.1` would never reach testers.
- **Never reuse or move a number.** Once a tag is pushed, that number is spent, even if the build failed or the release was never published. Fix it and ship the next number.
- **The final release drops the suffix:** `0.3.0`. Beta installs update to it on their own.
- **Each version starts over:** `0.3.0-beta.1` on a new `prerelease/0.3` branch, then `0.4.0-beta.1` on `prerelease/0.4`. See [A version's first beta](#a-versions-first-beta).

## Shipping a beta

You need org-admin rights on `OpenMarch/OpenMarch` (the landing push bypasses its rules) and `gh` logged in. Steps 3 and 4 are done by `scripts/release-beta.sh`.

### 1. Bump the version on main

Open a pull request that changes `apps/desktop/package.json` to the next beta (`0.3.0-beta.2`) and merge it into `main`. `main` requires its checks, so the commit is already green; the sync pull request in step 2 runs them again on the same commit. Keep the bump in its own pull request so the beta commit is easy to find.

Everything on `main` at that point goes into the beta. If main has work you don't want testers to have yet, either wait or ship an older main commit that already has the bump.

### 2. Open the sync pull request

Point a branch at the exact commit you're shipping, then open a pull request from it into `prerelease/0.3`:

```bash
git fetch origin main
git push origin origin/main:refs/heads/release/0.3.0-beta.2
gh pr create -R OpenMarch/OpenMarch --base prerelease/0.3 --head release/0.3.0-beta.2 \
  --title "0.3.0-beta.2" --body "Syncs main into prerelease/0.3 for the 0.3.0-beta.2 build."
```

Use a branch made for this, not a feature branch and not `main` itself. That keeps the pull request on the commit you chose while main keeps moving.

Wait for every check to pass. This is a public build, so there are no exceptions. Checks run on `prerelease/**` because `pr-checks.yaml` and `codeql.yaml` include it, and the main repository's "Branch Protections" ruleset requires `all-checks-passed` and CodeQL there.

### 3 and 4. Land it and tag it

```bash
scripts/release-beta.sh 0.3.0-beta.2
```

Run it from any OpenMarch checkout with a remote for `OpenMarch/OpenMarch` (it finds it by URL). The commit defaults to the tip of `main`; pass a second argument to ship a different main commit. It stops unless:

- the version at that commit is `0.3.0-beta.2`
- `prerelease/0.3` can fast-forward to it
- an open pull request into `prerelease/0.3` has that commit as its head, and every check on it passed
- the tag doesn't already exist on a different commit

Then it asks before each of two pushes:

1. **Fast-forward `prerelease/0.3`** to the commit. GitHub marks the sync pull request as merged.
2. **Tag `v0.3.0-beta.2`** and push the tag. That starts `desktop-release.yaml`.

It skips steps that are already done, so if it stops partway you can run it again.

**Why a fast-forward and not the merge button:** the main repository only allows squash merges. A squash creates a new commit that isn't on `main`, so the next sync would conflict with it. Pushing the pull request's own commit keeps the prerelease branch equal to a main commit every time.

### 5. Wait for the build

`desktop-release.yaml` builds, signs and notarizes macOS (Apple Silicon and Intel), Windows and Linux (x64 and arm64), and uploads them to a **draft** release. It usually takes 20 to 40 minutes. The Linux Snap (x64 only so far) goes straight to the Snap Store's `beta` and `edge` channels, without waiting for the draft: `snap install openmarch --beta` gets it. The tag picks the channels (`scripts/snap-channels.sh`). A Snap Store failure fails only the Snap steps; the AppImage still publishes.

The push to the prerelease branch also rebuilds preview.openmarch.com; its badge shows the new version within a few minutes.

### 6. Publish it as a pre-release

First check that there's only one draft for the tag and that it has every platform: macOS (Apple Silicon and Intel), Windows and Linux (x64 and arm64), each with its `latest-*.yml` file, plus the four beta feed files `beta.yml`, `beta-mac.yml`, `beta-linux.yml` and `beta-linux-arm64.yml` (the last job of the workflow writes them; beta installs need these to find a beta). See [When something goes wrong](#when-something-goes-wrong) if not.

On the [releases page](https://github.com/OpenMarch/OpenMarch/releases), edit the draft:

- Write the notes: what changed since the last beta, what to test, known problems. Follow [Writing the notes](#writing-the-notes): the app's update dialog shows them.
- Tick **Set as a pre-release**. Leave **Set as the latest release** off.
- Publish.

The draft starts as a normal release. **If it's published without the pre-release box ticked, every 0.1.7 install is told to download the beta.** If that happens, edit the release and tick the box straight away; installs that already updated stay on the beta.

### 7. Check it and tell testers

- Install it on macOS and Windows: it opens without a signing warning.
- A beta install from the previous beta offers the update.
- A 0.1.7 install doesn't show a "new version" notice.
- Post the notes in #beta-testers on Discord.

## Writing the notes

The update dialog in the app lists the changes from the release notes, one short line each. This goes for every release, not only betas.

- **Put each change in a bullet under `## New`, `## Changed` or `## Fixed`** (`## What's new` counts as New). The dialog skips every other section, such as "Updating" or "Known problems".
- **Start each bullet with a short line in bold that makes sense alone.** The dialog shows only that line: "**Fix the field not drawing in the Linux Snap.** On Intel and AMD graphics…", not "**The field in the Linux Snap.** It now draws…". Keep it under about 45 characters so it fits on one line.
- A bullet with no bold start shows its first sentence.
- The dialog reads the notes when it finds the update, so write them before publishing. Someone who skips versions sees the changes from all of them, except that an update to a full release leaves out the betas before it. Write a full release's notes to cover its betas.

## When something goes wrong

- **A build job failed on a flaky step:** rerun the failed jobs from the Actions page. To rebuild some platforms of an existing tag, run `desktop-release.yaml` by hand ("Run workflow") with the tag and only those platforms ticked.
- **macOS fails with "HTTP status code: 403. A required agreement is missing or has expired":** Apple published a new developer agreement. Signing still works, but notarization is refused until the account holder accepts it at developer.apple.com (or App Store Connect, under Business). Then rebuild just the two macOS platforms by hand, as above. The Intel job is usually cancelled rather than failed when Apple Silicon fails, so tick both.
- **The release is split across two drafts:** the build jobs run at the same time, and two of them can each create a draft for the same tag. Before publishing, check the releases page for a second draft with that tag. Move its files into the main draft (download them, then upload them to the main draft) and delete the empty one. Every platform needs its installer and its `latest-*.yml` update file on the one published release, or that platform's installs won't find the update. Then rebuild the beta feed files from the merged draft (they combine the two macOS feeds): `gh release download <tag> -R OpenMarch/OpenMarch -p 'latest-*.yml' -D feeds && scripts/prerelease-update-feed.sh feeds out beta && gh release upload <tag> -R OpenMarch/OpenMarch out/*.yml --clobber`.
- **The build is broken, or the beta has a bad bug:** fix it on `main` and ship the next beta number. Don't move or delete the tag. Delete the draft if it was never published. A published beta stays up: installs can't move back to an older version, so the fix has to be a newer one.
- **The script says the prerelease branch can't fast-forward:** the commit doesn't contain the branch's current commit. Usually a sync pull request's branch was a feature branch that was later squash-merged into `main`, so the commit on the prerelease branch isn't on main. Ship from a main commit that contains it, or ask before force-pushing the branch.
- **You need a fix in testers' hands without the rest of main:** there's no hotfix branch. Either hold the other work off main until after the beta, or wait until main is ready. If this keeps happening, it's time for a real release branch.
- **The Cloudflare check `openmarch-editor-nightly` fails on the sync:** that Worker also builds non-production branches. The failure only affects a test upload, not editor-nightly.openmarch.com. Turn off its non-production builds in Cloudflare to silence it.

## Who gets updates

The desktop app checks GitHub releases with electron-updater:

- **A 0.1.7 install never updates itself.** Its updater crashes when the app starts, before it checks (`electronUpdater.default` is undefined in packaged builds; fixed in beta.3). What it does have is a "new version" notice, which reads the newest full release from `api.github.com/repos/OpenMarch/OpenMarch/releases/latest`, shows that release's notes, and offers download buttons for the `.exe`, the `.dmg` (x64 or arm64) and the `.AppImage`. The user installs by hand. So a full release must be marked latest, keep those file names, and have notes written for someone coming from 0.1.7. Pre-releases are invisible to it, which is why step 6 matters.
- **Earlier 0.1.x versions, beta.1 and beta.2** have the same crash, so they don't update themselves either.
- **A beta install** looks at the newest release in the feed, beta or full, and updates if it's newer. It only looks at the single newest one, though. If a `0.1.x` patch is published after the latest beta, beta installs see `0.1.8`, which is older than they are, and stop finding updates until the next beta is published.
- **Nightlies** never auto-update.
- **The web editor** at editor.openmarch.com only takes full releases (`web-editor.yaml` skips pre-releases). Testers use the editor on preview.openmarch.com instead.

## A version's first beta

`prerelease/0.3` doesn't exist yet. Before `0.3.0-beta.1`:

1. The preview site's Cloudflare build follows a single branch. Change its production branch to `prerelease/0.3` first, so the push in step 2 rebuilds preview.openmarch.com.
2. Create `prerelease/0.3` on the main repository from a `main` commit that already has the `0.3.0-beta.1` bump.
3. Skip the sync pull request (the branch already sits on the commit, and that commit passed `main`'s checks) and run `scripts/release-beta.sh 0.3.0-beta.1`. It sees the branch is already there and only tags. Then carry on from step 5 of [Shipping a beta](#shipping-a-beta).

Do the same for later versions (`prerelease/0.4` for `0.4.0-beta.1`).

## Ending the beta

Once `main` holds the final version (`0.3.0`, bumped in its own pull request), tag `v0.3.0` on that main commit and publish it as a normal release with **Set as the latest release** ticked. `web-editor.yaml` deploys editor.openmarch.com, and the tag releases the Snap to every channel. Then start the next version's betas.

## How 0.2.0 was released

This is how 0.2 left the fork, kept for the record. 0.2.0 went into the main repository's `main` as **one squash commit with a commit message written by hand**. Fork main stayed where work landed for a few days after that, so each step below also kept fork main and the main repository's `main` in step for the next sync.

**Why the message must be written by hand:** the main repository's squash default puts every commit message from the pull request into the commit (`squash_merge_commit_message: COMMIT_MESSAGES`). Fork commits say `Closes #n` with fork numbers, and those numbers are different issues on the main repository. Landing them on `main` would close those issues. Keep `Closes`, `Fixes` and `Resolves` followed by `#n` out of both the commit message and the pull request description.

1. **Bring the main repository's `main` into fork main** with a pull request on the fork, merged with **Create a merge commit** (not squash, or the merge is lost). The main repository's ruleset requires a pull request to be up to date with `main`, so fork main has to contain it.
2. **Bump to `0.2.0`** on fork main in its own pull request, as for a beta.
3. **Open the pull request into `main`** from a branch made for it, like a beta's sync pull request:

   ```bash
   git fetch timeline main
   git push timeline timeline/main:refs/heads/release/0.2.0
   gh pr create -R OpenMarch/OpenMarch --base main --head AlexDumo:release/0.2.0 \
     --title "OpenMarch 0.2.0" --body-file <description with no closing keywords>
   ```

   Wait for `all-checks-passed` and CodeQL. Before merging, list the public issues that fork commits in this pull request name with a closing keyword; step 7 checks them afterwards:

   ```bash
   git fetch origin main && git fetch timeline release/0.2.0
   git log --format=%B origin/main..timeline/release/0.2.0 \
     | grep -oiE '(close[sd]?|fix(e[sd])?|resolve[sd]?):? +#[0-9]+' | grep -oE '[0-9]+$' | sort -un \
     | while read -r n; do
         gh issue view "$n" -R OpenMarch/OpenMarch --json number,state,title,url 2>/dev/null \
           -q 'select(.state == "OPEN" and (.url | contains("/issues/"))) | "#\(.number) \(.title)"'
       done > issues-to-check.txt
   ```

4. **Squash-merge it with a message you wrote**: a short summary of 0.2, a link to the release notes, and a line saying the full history is on `AlexDumo/OpenMarch-timeline` and the `history/0.2` branch. `--match-head-commit` makes the merge fail if the branch moved since you checked it.

   ```bash
   gh pr merge <number> -R OpenMarch/OpenMarch --squash --match-head-commit <head sha> \
     --subject "OpenMarch 0.2.0" --body-file <message>
   ```

5. **Record the squash on fork main straight away.** The squash commit has exactly the files of the pull request's head (the ruleset makes the head up to date before it can merge). Once fork main contains that head, merging the squash with the `ours` strategy changes no files, and the next sync starts from the squash instead of conflicting with it. Run this as one block: each command only runs if the one before it worked, so a failed check stops everything.

   ```bash
   N=<number>
   SQUASH=$(gh pr view "$N" -R OpenMarch/OpenMarch --json mergeCommit -q .mergeCommit.oid)
   HEAD_SHA=$(gh pr view "$N" -R OpenMarch/OpenMarch --json headRefOid -q .headRefOid)
   git fetch origin main && git fetch timeline main release/0.2.0 &&
     git switch -c sync/record-0.2.0 timeline/main &&
     git merge --no-edit "$HEAD_SHA" &&
     git diff --quiet "$SQUASH" "$HEAD_SHA" &&
     git merge -s ours "$SQUASH" -m "Record the 0.2.0 squash on OpenMarch/OpenMarch main" &&
     git merge --no-edit origin/main &&
     echo "Recorded: open sync/record-0.2.0 as a fork pull request"
   ```

   - `git merge "$HEAD_SHA"` does nothing unless someone pressed **Update branch** on the pull request. If they did, it brings that update into fork main first, so the `ours` merge can't drop it.
   - The last merge brings in anything that landed on `main` after the squash. It does nothing when there's nothing.
   - If `git diff` fails, the squash doesn't match the pull request's head. Stop and ask; don't fall back to a plain merge of `origin/main`, which would conflict across everything fork main changed since.

   Open the branch as a fork pull request and merge it with **Create a merge commit**.

6. **Push a `history/0.2` branch** at the pull request's head so the full history can be found from the main repository: `git push origin "$HEAD_SHA":refs/heads/history/0.2`. Never a tag: GitHub's releases feed lists bare tags, and beta installs update from the feed's newest entry. A `0.2-history` tag pushed for 0.2.0 made beta.8 look for `latest-mac.yml` on it and fail, until it was deleted.
7. **Check nothing was closed**: every issue in `issues-to-check.txt` (from step 3) should still be open. For 0.2.0 the list is #300, #379, #392, #393, #514, #634, #876, #980, #990 and #1084. Reopen any that closed.
8. **Tag `v0.2.0`** on the squash commit and publish it as a normal release with **Set as the latest release** ticked. Beta installs (beta.3 and later) update to it on their own; 0.1.7 installs see the "new version" notice (see [Who gets updates](#who-gets-updates)), so write the notes for them, following [Writing the notes](#writing-the-notes).
9. `web-editor.yaml` deploys editor.openmarch.com. The `v0.2.0` tag already released the Snap to `stable`, `candidate`, `beta` and `edge` when it built.
10. openmarch.com should switch to the 0.2 guide at the same time (fork issue #746).

The last syncs from fork main into `main` (the app icon fixes, #1099 and #1100) repeated steps 1, 3 to 5 and 7. There are no more: new work lands on `main` directly.
