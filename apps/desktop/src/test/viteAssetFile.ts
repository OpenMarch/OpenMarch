import { join } from "node:path";

/**
 * The file on disk behind an asset URL Vite gives a test: `/@fs/` and its absolute path (on
 * Windows `/@fs/C:/…`), else a path from the desktop package
 */
export function viteAssetFile(url: string): string {
    const path = decodeURIComponent(url);
    if (!path.startsWith("/@fs/")) return join(__dirname, "../..", path);
    const absolute = path.slice("/@fs".length);
    return /^\/[A-Za-z]:/.test(absolute) ? absolute.slice(1) : absolute;
}
