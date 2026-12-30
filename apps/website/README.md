# Website

Here is our public facing website and documentation for the app.

```bash
pnpm site dev
```

## Deploying

Cloudflare Pages builds openmarch.com from the `website` branch, not from `main`, so the user guide describes the version people have:

- **On a release:** `.github/workflows/web-editor.yaml` points `website` at each published release, together with the web editor's `stable` branch. Betas and nightlies don't move it.
- **Between releases:** merge the change into `main` as usual, then run **Publish to Website** from the Actions tab with the pull request's number (`gh workflow run publish-website.yaml -f pull_request=1234`). It takes website-only changes, such as a guide correction or new pricing. It builds the site with the change before publishing, so a change that needs something unreleased is refused. A pull request that also changes the app or a shared package waits for its release.
- **Blog posts in the CMS** publish at any time: the CMS calls a Cloudflare deploy hook (`WEBSITE_DEPLOY_HOOK_URL`), which must build `website`.
- **Rolling back:** run **Web Editor and Website** from the Actions tab with an older tag, and choose `website` to leave the web editor where it is. It drops anything published since that release, so publish those again.

Never commit to `website` directly: the next release replaces it. The site as it is on `main`, with the guide for the coming release, is Cloudflare's preview of the `main` branch.

## Building with Payload CMS

When Payload CMS is enabled (via `PAYLOAD_CMS_URL`), the site fetches blog posts and images from the CMS. Astro optimizes remote Payload images at **build time** (resize, WebP/AVIF conversion, lazy loading). Ensure:

- `PAYLOAD_CMS_URL` is set during `astro build` (e.g. production CMS URL in CI)
- The CMS is reachable from the build environment (no firewall blocking)

If the CMS is unreachable during build, image optimization will fail for Payload-sourced images.

## Docs

We use Starlight for the docs.
To edit our docs/guides, go to `src/content/docs/guides`, and learn more about the Starlight components [here](https://starlight.astro.build/components/using-components/).
