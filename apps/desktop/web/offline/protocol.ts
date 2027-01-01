/**
 * What the page and the service worker that keeps the app on this device say to each other
 * (ADR 0028). The build writes each version's `AppBuild` into its service worker
 * (`vite.webOffline.mts`).
 */

/** A file of a version, relative to the scope. Its name holds its content's hash. */
export interface AppFile {
    url: string;
    bytes: number;
}

/** One version of the web editor, as the build made it */
export interface AppBuild {
    /** Names the version's files: two builds with the same files have the same id */
    id: string;
    /** The version as people read it, such as "0.2.1" or "0.2.1-nightly.20261222.7502d48" */
    version: string;
    /** The files the editor needs: a version isn't whole without them */
    files: AppFile[];
    /** The 3D View's models and animations. The page stores them after the rest (`threeD.ts`). */
    threeD: AppFile[];
}

/** The version without its file lists, for messages */
export type BuildName = Pick<AppBuild, "id" | "version">;

/**
 * A service worker's version. `retired`: it's the site's, which keeps nothing on this device
 * (`retiredServiceWorker.ts`), so a reload gets that version from the site.
 */
export type WorkerBuild = BuildName & { retired?: true };

/** Page to service worker */
export type ToServiceWorker =
    /** Which version are you? Answered with a `WorkerBuild` on the message's port. */
    | { type: "which-build" }
    /** What does your version's 3D View need? Answered with its `AppFile[]` on the port. */
    | { type: "which-3d-files" }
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
    /** The size of the version's 3D files, which come next */
    threeD: number;
};

/** The `<meta>` tag that says which version a page is */
export const BUILD_META_NAME = "openmarch-build";

/**
 * This scope's caches. Several builds can share an origin, so the scope is in the name.
 */
export const cacheNames = (scope: string) => ({
    /** Files named by their content, shared by the versions that need them */
    files: `openmarch-app:${scope}:files`,
    /** The 3D View's, apart from the rest: they go first when a show needs the room */
    threeD: `openmarch-app:${scope}:3d`,
    /** Each version's page, by its id */
    pages: `openmarch-app:${scope}:pages`,
    /** Fonts the files leave out, stored by the page for the shows that use them */
    fonts: `openmarch-app:${scope}:fonts`,
});
