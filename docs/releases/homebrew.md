# Homebrew distribution

OpenMarch ships macOS builds through the official tap [`OpenMarch/homebrew-tap`](https://github.com/OpenMarch/homebrew-tap) until the project graduates to `Homebrew/homebrew-cask`.

Users install with a single command (no separate `brew trust` step needed):

```sh
brew install --cask openmarch/tap/openmarch
```

## How release syncing works

`.github/workflows/homebrew-tap.yaml` runs when a GitHub Release is published (and supports manual dispatch via **Actions → Homebrew Tap → Run workflow**):

- **Stable releases only:** ignores forks, drafts, pre-releases (betas and nightlies), non-`vX.Y.Z` tags, and older releases that are not GitHub's current `releases/latest`.
- **Verified checksums:** downloads `OpenMarch-macos-arm64.dmg` and `OpenMarch-macos-x64.dmg` from the published release, checks each SHA-256 against GitHub's asset digest, and fails loudly if either DMG is missing or mismatches.
- **Isolated deploy key:** the `prepare` job verifies the DMGs and runs `brew style --cask` without secret access; a separate clean `publish` job checks out `OpenMarch/homebrew-tap`, reapplies the version and checksum edit, and pushes to `main`.
- **Tap CI verification:** pushing with a deploy key triggers `OpenMarch/homebrew-tap`'s test workflow on both Apple Silicon (`macos-26`) and Intel (`macos-15-intel`), running `brew style` (on Apple Silicon), `brew audit --cask --strict --online`, `brew install`, and `brew uninstall`.
- **In-app auto-updates:** the cask sets `auto_updates true`. OpenMarch updates itself in the app; in Homebrew 7, plain `brew upgrade` also upgrades OpenMarch when the installed copy is older than the cask, and skips it when the installed copy is already current or newer (`HOMEBREW_NO_UPGRADE_AUTO_UPDATES_CASKS=1` opts out).

### Do not replace assets on a published release

Because the macOS DMG filenames do not embed the version number and Homebrew pins exact SHA-256 hashes per release, replacing a published release's macOS DMGs (for example with `gh release upload --clobber`, or by deleting and recreating a release) breaks `brew install` until the tap updates. If a published release's macOS assets ever change, re-run **Actions → Homebrew Tap → Run workflow** with that tag immediately afterward.

## One-time deploy key setup

`homebrew-tap.yaml` authenticates to `OpenMarch/homebrew-tap` with a dedicated SSH deploy key (`HOMEBREW_TAP_DEPLOY_KEY`), scoped to that repository alone, with no expiration.

1. Generate the key pair locally and store the private key as `HOMEBREW_TAP_DEPLOY_KEY` on `OpenMarch/OpenMarch` (runs inside a subshell with `set -e` so it stops on any error):

   ```sh
   (
     set -euo pipefail
     tmp_dir=$(mktemp -d)
     ssh-keygen -t ed25519 -N "" -C "openmarch-homebrew-tap-ci" -f "$tmp_dir/key"
     gh secret set HOMEBREW_TAP_DEPLOY_KEY -R OpenMarch/OpenMarch < "$tmp_dir/key"
     echo "=== Copy this public key to OpenMarch/homebrew-tap Settings → Deploy keys ==="
     cat "$tmp_dir/key.pub"
     rm -rf "$tmp_dir"
   )
   ```

2. Add the printed public key in the GitHub UI at **OpenMarch/homebrew-tap → Settings → Deploy keys → Add deploy key**:
   - Title: `OpenMarch/OpenMarch homebrew-tap.yaml`
   - Check **Allow write access**.
   - Adding the deploy key in the GitHub UI (instead of `gh repo deploy-key add`) avoids tying the key to a personal `gh` OAuth token, where running `gh auth logout` would delete the key.
   - If GitHub blocks adding the deploy key, confirm that deploy keys are enabled in the `OpenMarch` organization settings (requiring an organization owner).
3. Protect `main` on `OpenMarch/homebrew-tap` with a repository ruleset blocking force pushes and branch deletion. If you also require pull requests on `main`, add deploy keys to the ruleset bypass list (matching `STABLE_DEPLOY_KEY` on `OpenMarch/OpenMarch`).
4. Verify the full pipeline via **Actions → Homebrew Tap → Run workflow** with the current latest release tag. When the tap is already up to date, the workflow still downloads and verifies both DMGs, runs `brew style --cask`, and verifies `HOMEBREW_TAP_DEPLOY_KEY` write access via `git push --dry-run` without creating a commit.

## Graduating to official `Homebrew/homebrew-cask`

### Eligibility thresholds

Homebrew's [Package Acceptance Policy](https://docs.brew.sh/Package-Acceptance-Policy) checks notability when a new cask is submitted:

- **Independent community submission:** at least 75 stars, 30 forks, or 30 watchers (and repo at least 30 days old). OpenMarch already passes this bar.
- **Self-submission (repository owner or an `@openmarch.com` commit email):** 3× higher — at least **225 stars**, **90 forks**, or **90 watchers**. Maintainers can also grant a manual exception if the PR includes independently verifiable usage metrics (such as total downloads and active community size).

Do not ask a contributor to submit from a personal account to route around the 3× bar; Homebrew reviewers check contributor lists and close workaround PRs, and a local `brew audit --new` pass does not override human review.

### Submitting the official cask

Once OpenMarch crosses the self-submission bar (or an independent community user submits it):

1. Remove any local tap install/tap checkout so `openmarch` does not collide with `openmarch/tap/openmarch`, then enable local `homebrew/cask` checkout:

   ```sh
   brew uninstall --cask openmarch/tap/openmarch || true
   brew untap openmarch/tap || true
   brew developer on
   brew tap --force homebrew/cask
   ```

2. Fork `Homebrew/homebrew-cask`, add your fork as a remote inside `$(brew --repository homebrew/cask)`, create a branch, and copy `Casks/openmarch.rb` from `OpenMarch/homebrew-tap` to `Casks/o/openmarch.rb`:
   - Keep the cask token `openmarch`.
   - Keep `livecheck` using `strategy :github_latest` (tags are pushed 30–40 minutes before draft releases publish).
   - Do not add `no_autobump!` — official casks enroll in Homebrew's autobump bot automatically every 3 hours.
3. Verify locally on macOS with Homebrew's PR template checks:

   ```sh
   brew style --fix homebrew/cask/openmarch
   brew audit --cask --online homebrew/cask/openmarch
   brew audit --cask --new homebrew/cask/openmarch
   HOMEBREW_NO_INSTALL_FROM_API=1 brew install --cask homebrew/cask/openmarch
   brew uninstall --cask homebrew/cask/openmarch
   brew developer off
   ```

4. Open the PR to `Homebrew/homebrew-cask`, disclose any AI assistance as required by Homebrew's contributing guide, and ensure a human responds to reviewer comments.

### Migrating existing tap users (exact order)

Perform these steps **only after** the official PR is merged and `brew info --cask homebrew/cask/openmarch` succeeds:

1. **Wait for the official cask to go live:** confirm `brew update && brew info --cask homebrew/cask/openmarch` returns the official cask.
2. **Migrate in one commit on `OpenMarch/homebrew-tap`:** delete `Casks/openmarch.rb` and add `tap_migrations.json` at the repo root in the same commit:

   ```json
   {
     "openmarch": "homebrew/cask"
   }
   ```

   Do **not** use `deprecate!` or `disable!`. With `tap_migrations.json`, the next `brew update` automatically rewrites existing users' install records from `openmarch/tap/openmarch` to `homebrew/cask` without reinstalling the app, and `brew install --cask openmarch/tap/openmarch` continues to resolve cleanly.

3. **Retire the sync automation:** delete `.github/workflows/homebrew-tap.yaml`, remove the `HOMEBREW_TAP_DEPLOY_KEY` secret from `OpenMarch/OpenMarch`, and remove the deploy key from `OpenMarch/homebrew-tap`. Homebrew's autobump bot now tracks every stable GitHub Release automatically.
4. **Update user-facing install docs:** switch install commands in the tap README (and in the website or main README if Homebrew instructions were added there) from `brew install --cask openmarch/tap/openmarch` to `brew install --cask openmarch`.
5. **Archive `OpenMarch/homebrew-tap` (never delete it):** once migration is verified, archive the repository so Dependabot stops opening weekly PRs (or remove `.github/dependabot.yml` and `.github/workflows/test.yml` if keeping it unarchived). Deleting a migrated tap breaks `brew update` for users who still have it tapped.
