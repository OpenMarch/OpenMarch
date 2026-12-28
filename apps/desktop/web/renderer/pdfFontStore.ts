/**
 * The font pieces PDF exports load (`src/components/exporting/utils/pdfFontFiles.ts`), kept on the
 * device where the app's offline copy leaves them out (ADR 0028): the Japanese, Chinese and Korean
 * ones, 17 MB together. A show uses a few of them, some 40 KB each, stored in a cache of their own
 * as the show is opened.
 */
import type {
    PdfFontFace,
    PdfFontFile,
} from "../../src/components/exporting/utils/pdfFonts";
import { cacheNames } from "../offline/protocol";

type PdfFontFiles = Pick<
    typeof import("../../src/components/exporting/utils/pdfFontFiles"),
    "pdfFontFilesFor" | "loadPdfFonts" | "isLargeFont" | "allPdfFontUrls"
>;

export interface PdfFontStoreDeps {
    /** Loads the list of fonts (a separate chunk) */
    load: () => Promise<PdfFontFiles>;
    /** Undefined where the page has none (it isn't on HTTPS) */
    caches: CacheStorage | undefined;
    fetch: typeof fetch;
    /** The app's scope, an absolute URL ending in "/" */
    scope: string;
    /** The error to report when a font didn't load (see ./exportCode.ts) */
    explainLoadFailure: (cause: unknown) => Promise<unknown>;
}

export function createPdfFontStore({
    load,
    caches,
    fetch,
    scope,
    explainLoadFailure,
}: PdfFontStoreDeps) {
    const absolute = (url: string) => new URL(url, scope).href;
    const name = cacheNames(scope).fonts;

    const download = async (url: string) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url} answered ${response.status}`);
        return response;
    };

    const stored = async (url: string) => {
        try {
            return await caches?.match(url, { cacheName: name });
        } catch {
            // Storage is blocked: the site has it
            return undefined;
        }
    };

    return {
        /** The fonts these texts need. Throws if one is neither kept nor to be had from the site. */
        async loadPdfFonts(
            texts: string[],
            language: string,
            showTexts: string[],
        ): Promise<PdfFontFace[]> {
            try {
                const { loadPdfFonts } = await load();
                return await loadPdfFonts(
                    texts,
                    language,
                    showTexts,
                    async (path) => {
                        const url = absolute(path);
                        const response =
                            (await stored(url)) ?? (await download(url));
                        return new Uint8Array(await response.arrayBuffer());
                    },
                );
            } catch (error) {
                console.error("Loading the fonts for an export failed:", error);
                throw await explainLoadFailure(error);
            }
        },

        /** Stores the fonts these texts need that the app's offline copy doesn't have. */
        async keepPdfFonts(
            texts: string[],
            language: string,
            showTexts: string[],
        ): Promise<void> {
            if (!caches) return;
            const { pdfFontFilesFor, isLargeFont, allPdfFontUrls } =
                await load();
            const wanted = pdfFontFilesFor(texts, language, showTexts)
                .filter((file: PdfFontFile) => isLargeFont(file.family))
                .map(({ url }) => absolute(url));
            const cache = await caches.open(name);
            const have = new Set((await cache.keys()).map(({ url }) => url));
            // Fonts of an earlier version of the app
            const current = new Set(allPdfFontUrls().map(absolute));
            for (const url of have)
                if (!current.has(url)) await cache.delete(url);
            for (const url of wanted)
                if (!have.has(url)) await cache.put(url, await download(url));
        },
    };
}
