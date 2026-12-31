import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A build of the web editor, as the site serves it */
export interface Version {
    /** The build id in its page and its service worker (`vite.webOffline.mts`) */
    id: string;
    /** The version people see, such as "0.2.2-nightly.20261228.6b9705a" */
    name: string;
    /** Every file, by its path from the site's root: "index.html", "assets/main-….js" */
    files: ReadonlyMap<string, () => Buffer>;
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** The nightly build, which keeps itself on the device */
export const nightlyDir = path.resolve(here, "../../dist-web");
/** The same channel's build with offline use turned off */
export const offDir = path.join(here, "dist/offline-off");

/** A build's version from `dir` */
export function readVersion(dir: string): Version {
    if (!fs.existsSync(path.join(dir, "index.html")))
        throw new Error(
            `${dir} has no web build. Run 'pnpm run build:web-offline' first.`,
        );
    const files = new Map(
        fs
            .readdirSync(dir, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => {
                const file = path.join(entry.parentPath, entry.name);
                const url = path.relative(dir, file).replaceAll(path.sep, "/");
                return [url, () => fs.readFileSync(file)] as const;
            }),
    );
    const html = files.get("index.html")!().toString();
    const [, id, name] =
        /<meta name="openmarch-build" content="([^"]+)" data-version="([^"]+)"/.exec(
            html,
        ) ?? [];
    if (!id || !name) throw new Error(`${dir}/index.html names no build`);
    return { id, name, files };
}

/**
 * What the build leaves out of the service worker's list, as it loads from the site: `isLeftOut`
 * in `vite.webOffline.mts` (which goes by where a font came from, no longer to be seen here).
 * Something new left out there on purpose goes here too.
 */
const LEFT_OUT = [
    /\.map$/, // Source maps
    /\.mp4$/, // The welcome videos
    /\/noto-sans-(jp|sc|tc|kr)-/, // Fonts for PDF exports, kept per show
];

/** The files under `assets/` that `version` should keep on the device */
export const filesToKeep = (version: Version) =>
    [...version.files.keys()]
        .filter((file) => file.startsWith("assets/"))
        .filter((file) => !LEFT_OUT.some((pattern) => pattern.test(file)))
        .sort();

/** The files `version`'s service worker lists, the editor's and the 3D View's */
export const listedFiles = (version: Version) =>
    [
        ...version.files.get("sw.js")!()
            .toString()
            .matchAll(/url:\s*["'`](assets\/[^"'`]+)/g),
    ]
        .map(([, file]) => file)
        .sort();

const digest = (text: string, length: number) =>
    createHash("sha256").update(text).digest("hex").slice(0, length);

/**
 * The version a deploy after `version` would bring, made without a second build.
 *
 * It stands in for a change to the app's stylesheet, and is as good as a real build for the
 * service worker, because names are all it goes by:
 * - The browser finds an update by comparing `sw.js` byte for byte.
 * - The service worker knows a version by the build id, which is in `sw.js` and in the page, and
 *   its files by their names in `sw.js`. It never looks inside a file: a new name is a new file.
 * - A file's name holds its content's hash. So when one file changes, every file that names it
 *   changes too, and so on up to the page. Those files are renamed here as well; the rest keep
 *   their names, as in a real build. The old names are gone from the site, as after a deploy.
 */
export function nextVersion(version: Version): Version {
    const text = (file: string) => version.files.get(file)!().toString();
    const code = new Map(
        [...version.files.keys()]
            .filter((file) => /^assets\/.*\.(js|css)$/.test(file))
            .map((file) => [path.posix.basename(file), text(file)]),
    );
    const stylesheet = [...code.keys()].find((file) =>
        /^main-.*\.css$/.test(file),
    );
    if (!stylesheet) throw new Error("The build has no main stylesheet");

    const changed = new Set([stylesheet]);
    // A Set's loop also visits what is added on the way
    for (const file of changed)
        for (const [other, content] of code)
            if (content.includes(file)) changed.add(other);

    const id = digest(version.id, version.id.length);
    const name = `${version.name}-next`;
    const renamed = new Map(
        [...changed].map((file) => [
            file,
            file.replace(/[\w-]{8}(?=\.\w+$)/, digest(file, 8)),
        ]),
    );
    const update = (content: string) => {
        for (const [from, to] of renamed)
            content = content.replaceAll(from, to);
        return content;
    };

    const files = new Map(version.files);
    for (const [from, to] of renamed) {
        const content = Buffer.from(update(code.get(from)!));
        files.delete(`assets/${from}`);
        files.set(`assets/${to}`, () => content);
    }
    for (const file of ["index.html", "sw.js"]) {
        const before = text(file);
        if (!before.includes(version.id))
            throw new Error(`${file} doesn't name the build ${version.id}`);
        const content = Buffer.from(
            update(before)
                .replaceAll(version.id, id)
                .replaceAll(version.name, name),
        );
        files.set(file, () => content);
    }
    return { id, name, files };
}

/** The files of `version` that `before` doesn't have: what an update downloads */
export const newFiles = (version: Version, before: Version) =>
    [...version.files.keys()].filter((file) => !before.files.has(file)).sort();
