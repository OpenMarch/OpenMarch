/** The parts of `navigator` the device checks read (tests pass their own). */
export interface NavigatorLike {
    userAgent: string;
    maxTouchPoints?: number;
}

/**
 * Whether this is an iPad, iPhone or iPod. iPadOS Safari says it is a Mac,
 * so a "Macintosh" with a touch screen counts too (Macs have none).
 */
export function isAppleTouchDevice(nav: NavigatorLike = navigator): boolean {
    if (/iPad|iPhone|iPod/.test(nav.userAgent)) return true;
    return /Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1;
}

/** The longest an iPhone's short side gets, in points; the smallest iPad's is 744. */
const IPHONE_MAX_SHORT_SIDE = 600;

/**
 * What to call this device in text about it ("Saved on this iPhone"), or null
 * when it isn't an Apple touch device. These are product names, the same in
 * every language.
 *
 * With "Request Desktop Website" an iPhone says it is a Mac, as an iPad does,
 * so then its screen's size tells them apart.
 */
export function appleTouchDeviceName(
    nav: NavigatorLike = navigator,
    screen: Pick<Screen, "width" | "height"> = window.screen,
): "iPad" | "iPhone" | "iPod" | null {
    if (!isAppleTouchDevice(nav)) return null;
    // An iPod's user agent also says "iPhone OS", so it is checked first
    if (/iPod/.test(nav.userAgent)) return "iPod";
    if (/iPhone/.test(nav.userAgent)) return "iPhone";
    if (/iPad/.test(nav.userAgent)) return "iPad";
    const shortSide = Math.min(screen.width, screen.height);
    return shortSide > 0 && shortSide < IPHONE_MAX_SHORT_SIDE
        ? "iPhone"
        : "iPad";
}

/**
 * Whether the browser has the origin private file system and workers to
 * write to it, e.g. to stream a video export to disk instead of memory.
 */
export function hasOpfs(): boolean {
    return (
        typeof Worker === "function" &&
        typeof navigator.storage?.getDirectory === "function"
    );
}
