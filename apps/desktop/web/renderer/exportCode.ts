/**
 * Why the code for an export didn't load. A deploy removes the last version's files, so a tab
 * that was open during one can't load anything it hasn't loaded yet.
 */
import { ExportCodeError } from "../../src/components/exporting/utils/exportCodeError";
import { BUILD_META_NAME } from "../offline/protocol";
import { runningBuild } from "../offline/runningBuild";

export interface SiteCheck {
    online: boolean;
    /** The id of the version this page is, or null on a dev server */
    buildId: string | null;
    /** The site's page as it is now */
    fetchPage: () => Promise<Response>;
}

const browserSiteCheck = (): SiteCheck => ({
    online: navigator.onLine,
    buildId: runningBuild()?.id ?? null,
    fetchPage: () =>
        fetch(new URL(import.meta.env.BASE_URL, window.location.href), {
            cache: "no-store",
        }),
});

/** An `ExportCodeError` if the site was updated or can't be reached, or else `cause` itself */
export async function explainLoadFailure(
    cause: unknown,
    { online, buildId, fetchPage }: SiteCheck = browserSiteCheck(),
): Promise<unknown> {
    if (!online) return new ExportCodeError("offline", cause);
    let page: string;
    try {
        const response = await fetchPage();
        if (!response.ok) return cause;
        page = await response.text();
    } catch {
        return new ExportCodeError("offline", cause);
    }
    // A page without a build id isn't OpenMarch's (a Wi-Fi sign-in page, say)
    const updated =
        buildId && page.includes(BUILD_META_NAME) && !page.includes(buildId);
    return updated ? new ExportCodeError("updated", cause) : cause;
}
