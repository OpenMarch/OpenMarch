# Website

Here is our public facing website and documentation for the app.

```bash
pnpm site dev
```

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
