/**
 * What the page and the service worker that keeps the app on this device say to each other
 * (ADR 0028). The build writes each version's `AppBuild` into its service worker
 * (`vite.webOffline.mts`).
 */

/** One version of the web editor, as the build made it */
export interface AppBuild {
    /** Names the version's files: two builds with the same files have the same id */
    id: string;
    /** The version as people read it, such as "0.2.1" or "0.2.1-nightly.20261222.7502d48" */
    version: string;
    /** The files it needs, relative to the scope. Every name holds its content's hash. */
    files: { url: string; bytes: number }[];
}

/** The version without its file list, for messages */
export type BuildName = Pick<AppBuild, "id" | "version">;

/** Page to service worker */
export type ToServiceWorker =
    /** Which version are you? Answered with a `BuildName` on the message's port. */
    | { type: "which-build" }
    /** Take over from the version before: the person chose Update now */
    | { type: "activate" }
    /** The page, of version `build`, has started: files no open window needs can go */
    | { type: "started"; build: string };

/** Service worker to every page */
export type FromServiceWorker = {
    type: "download-progress";
    build: BuildName;
    transferred: number;
    total: number;
};

/** The `<meta>` tag that says which version a page is */
export const BUILD_META_NAME = "openmarch-build";

/**
 * This scope's caches. Several builds can share an origin, so the scope is in the name.
 */
export const cacheNames = (scope: string) => ({
    /** Files named by their content, shared by the versions that need them */
    files: `openmarch-app:${scope}:files`,
    /** Each version's page, by its id */
    pages: `openmarch-app:${scope}:pages`,
    /** Fonts the files leave out, stored by the page for the shows that use them */
    fonts: `openmarch-app:${scope}:fonts`,
});
