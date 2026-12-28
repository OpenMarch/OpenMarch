import { beforeEach, describe, expect, it, vi } from "vitest";
import * as pdfFontFiles from "../../../src/components/exporting/utils/pdfFontFiles";
import { ExportCodeError } from "../../../src/components/exporting/utils/exportCodeError";
import { createPdfFontStore } from "../pdfFontStore";

// cspell:words Zażółć
const SCOPE = "https://editor.example/";

/** One cache, as `caches.open` and `caches.match` see it */
function fakeCaches() {
    const entries = new Map<string, Response>();
    const cache = {
        keys: async () => [...entries.keys()].map((url) => ({ url })),
        put: async (url: string, response: Response) => {
            entries.set(url, response);
        },
        delete: async (request: string) => entries.delete(request),
    };
    const caches = {
        open: async () => cache,
        match: async (url: string) => entries.get(url)?.clone(),
    } as unknown as CacheStorage;
    return { entries, caches };
}

describe("pdfFontStore", () => {
    let online: boolean;
    const fetch = vi.fn(async (_url: string) => {
        if (!online) throw new TypeError("Failed to fetch");
        return new Response("font");
    });
    const offline = new ExportCodeError("offline");
    const setup = (caches: CacheStorage | undefined) =>
        createPdfFontStore({
            load: async () => pdfFontFiles,
            caches,
            fetch: fetch as unknown as typeof globalThis.fetch,
            scope: SCOPE,
            explainLoadFailure: async () => offline,
        });
    const show = ["夏のショー", "Zażółć"];

    beforeEach(() => {
        online = true;
        fetch.mockClear();
    });

    it("keeps a show's Japanese fonts, not the small ones the app has, and loads them offline", async () => {
        const { entries, caches } = fakeCaches();
        const store = setup(caches);
        await store.keepPdfFonts(show, "en", show);
        expect(entries.size).toBeGreaterThan(0);
        for (const url of entries.keys()) expect(url).toContain("noto-sans-jp");

        online = false;
        const faces = await store.loadPdfFonts(["夏の"], "en", show);
        expect(faces.length).toBeGreaterThan(0);
        expect(faces.every((face) => face.family === "noto-sans-jp")).toBe(
            true,
        );
    });

    it("downloads each font once, and removes an earlier version's", async () => {
        const { entries, caches } = fakeCaches();
        const old = `${SCOPE}assets/noto-sans-jp-119-old.woff`;
        entries.set(old, new Response("old"));
        const store = setup(caches);
        await store.keepPdfFonts(show, "en", show);
        expect(entries.has(old)).toBe(false);
        fetch.mockClear();
        await store.keepPdfFonts(show, "en", show);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("stops the export, saying why, when a font isn't kept and there's no connection", async () => {
        online = false;
        const store = setup(fakeCaches().caches);
        await expect(store.loadPdfFonts(show, "en", show)).rejects.toBe(
            offline,
        );
    });

    it("loads from the site in a page without caches", async () => {
        const store = setup(undefined);
        await store.keepPdfFonts(show, "en", show);
        expect(fetch).not.toHaveBeenCalled();
        const faces = await store.loadPdfFonts(show, "en", show);
        expect(faces.length).toBeGreaterThan(0);
    });
});
