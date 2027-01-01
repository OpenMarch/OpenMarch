# Website

Here is our public facing website and documentation for the app.

```bash
pnpm site dev
```

## Deploying

Cloudflare Pages builds openmarch.com from the `website` branch, not from `main`, so the user guide describes the version people have:

- **On a release:** `.github/workflows/web-editor.yaml` points `website` at each published release, together with the web editor's `stable` branch. Betas and nightlies don't move it.
- **Between releases:** merge the change into `main` as usual, then run **Publish to Website** from the Actions tab with the pull request's number (`gh workflow run publish-website.yaml -f pull_request=1234`). It takes website-only changes, such as a guide correction or new pricing. **First check that what the change says is true of the released app.** The workflow builds the site before publishing, which catches a missing component, label or picture, but not a sentence about an unreleased feature. A pull request that also changes the app or a shared package waits for its release.
- **Blog posts in the CMS** publish at any time: the CMS calls a Cloudflare deploy hook (`WEBSITE_DEPLOY_HOOK_URL`), which must build `website`.
- **Rolling back:** run **Web Editor and Website** from the Actions tab with an older tag, and choose `website` to leave the web editor where it is. It drops anything published since that release, so publish those again.

### Not switched yet

Until the steps below are done, Cloudflare still builds openmarch.com from `main`: a merged change is live within minutes, and publishing to `website` changes nothing. `git ls-remote origin refs/heads/website` shows whether the branch exists. **Don't switch while v0.2.2 is the latest release:** the site redesign (#1104) merged after it and would disappear.

1. Publish the next release. That creates `website`.
2. In Cloudflare Pages, change the `openmarch` project's production branch from `main` to `website`. Check that its preview variables include `PAYLOAD_CMS_URL`, so previews of `main` keep the blog.
3. Add a Pages deploy hook for `website`. From `apps/cms`, run `pnpm exec wrangler secret put WEBSITE_DEPLOY_HOOK_URL` (no `--env`) with its URL, publish a test post, then delete the old hook.
4. Add `website` to the repository's "Stable branch" ruleset.
5. Check openmarch.com against the release, then delete this section and the note about it in the `release` skill.

If the site is wrong after step 2, change the production branch back to `main`. If step 3 is done too, point `WEBSITE_DEPLOY_HOOK_URL` at a deploy hook for `main` again, or new posts won't reach the live site.

### The `website` branch

Never commit to `website` directly: the next release replaces it. The site as it is on `main`, with the guide for the coming release, is Cloudflare's preview of the `main` branch.

## Building with Payload CMS

When Payload CMS is enabled (via `PAYLOAD_CMS_URL`), the site fetches blog posts and images from the CMS. Astro optimizes remote Payload images at **build time** (resize, WebP/AVIF conversion, lazy loading). Ensure:

- `PAYLOAD_CMS_URL` is set during `astro build` (e.g. production CMS URL in CI)
- The CMS is reachable from the build environment (no firewall blocking)

If the CMS is unreachable during build, image optimization will fail for Payload-sourced images.

## Start page feed

The app's start page shows the newest videos, blog posts, picked Instagram posts and tutorials from `/start-feed.json`, which this site builds (`src/lib/startFeed`) from:

- OpenMarch's public YouTube feeds (the channel and the tutorials playlist). If YouTube can't be reached during a build, the videos on the live site stay.
- The blog, from `src/content/blog` and the CMS.
- `src/data/start-page.json`, edited by hand:
  - `hide`: ids of videos or posts to leave out, such as joke Shorts.
  - `pin`: ids to put first.
  - `instagram`: Instagram posts to show, picked by hand because Instagram has no public feed. Put the picture in `src/assets/start-page/` (it's cropped to 16:9) and add an entry:

    ```json
    {
      "url": "https://www.instagram.com/p/ABC123/",
      "title": "OpenMarch at the Midwest Clinic",
      "date": "2026-12-18",
      "image": "midwest.jpg"
    }
    ```

  - `titles`: a better title for a video, by id. Without one, the YouTube title up to its first `|` is used.
  - `firstTutorial`: the video at the top of the Learn tab.
  - `guides`: the user guide links on the Learn tab.

A video's id is the part after `watch?v=` or `shorts/` in its address. A blog post's id is the part after `/blog/`, and an Instagram post's the part after `/p/` or `/reel/`.

Merging a change to `start-page.json` or publishing a post rebuilds the site. For new videos, `.github/workflows/start-feed.yaml` checks YouTube every 3 hours and rebuilds the site when something changed. It needs the repository secret `WEBSITE_DEPLOY_HOOK_URL`, the same Cloudflare Pages deploy hook the CMS uses.

Released apps read this file, so add fields if you need to, but don't rename or remove any.

## Docs

We use Starlight for the docs.
To edit our docs/guides, go to `src/content/docs/guides`, and learn more about the Starlight components [here](https://starlight.astro.build/components/using-components/).
