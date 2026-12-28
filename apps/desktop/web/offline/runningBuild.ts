import { BUILD_META_NAME, type BuildName } from "./protocol";

/** The version this page is, or null on a dev server, whose pages have none */
export function runningBuild(): BuildName | null {
    const meta = document.querySelector<HTMLMetaElement>(
        `meta[name="${BUILD_META_NAME}"]`,
    );
    if (!meta?.content) return null;
    return { id: meta.content, version: meta.dataset.version ?? "" };
}
