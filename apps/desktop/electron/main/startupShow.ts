/**
 * Which show the app opens at launch. A show the person opened on purpose (double-clicked,
 * dragged onto the icon, passed on the command line) always opens. The show remembered from
 * the last session opens too, unless it's a page-era file: that can only mean the person last
 * used it in OpenMarch 0.1 and has just updated. Reopening it would ask to convert it before
 * they've seen the new version, over the launch page or the welcome flow, so it stays in
 * recent files instead and asks when they open it.
 *
 * `askedFor` is true for a show opened on purpose: when it's refused, the launch page says why.
 */
export function startupShowToOpen({
    remembered,
    fromLaunch,
    isPageEraFile,
}: {
    /** The show open when the app last quit, if any */
    remembered: string | undefined;
    /** A show the person opened the app with, if any */
    fromLaunch: string | undefined;
    /** Whether a show is a page-era (OpenMarch 0.1) file */
    isPageEraFile: (path: string) => boolean;
}): { path: string; forgetRemembered: boolean; askedFor: boolean } {
    if (fromLaunch)
        return { path: fromLaunch, forgetRemembered: false, askedFor: true };
    if (!remembered)
        return { path: "", forgetRemembered: false, askedFor: false };
    if (isPageEraFile(remembered))
        return { path: "", forgetRemembered: true, askedFor: false };
    return { path: remembered, forgetRemembered: false, askedFor: false };
}
