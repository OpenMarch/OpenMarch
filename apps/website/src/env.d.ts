/// <reference path="../.astro/types.d.ts" />

interface ImportMetaEnv {
    /** "stable" (openmarch.com) or "preview" (preview.openmarch.com). */
    readonly PUBLIC_SITE_CHANNEL: string;
    /** Where the download buttons get the installers. */
    readonly PUBLIC_DOWNLOAD_URL: string;
    /** The release the download buttons link has a Linux .deb. */
    readonly PUBLIC_HAS_DEB: boolean;
    /** On the preview site, the tag prefix of the pre-releases it lists (`v0.2.`). */
    readonly PUBLIC_PRERELEASE_TAG_PREFIX: string;
}
