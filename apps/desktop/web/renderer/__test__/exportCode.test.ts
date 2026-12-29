import { describe, expect, it } from "vitest";
import { ExportCodeError } from "../../../src/components/exporting/utils/exportCodeError";
import { BUILD_META_NAME } from "../../offline/protocol";
import { explainLoadFailure, type SiteCheck } from "../exportCode";

const cause = new Error("Failed to fetch dynamically imported module");
const page = (id: string) => `<meta name="${BUILD_META_NAME}" content="${id}">`;
const explain = (site: Partial<SiteCheck>) =>
    explainLoadFailure(cause, {
        online: true,
        buildId: "aaaa",
        fetchPage: async () => new Response(page("aaaa")),
        ...site,
    });

describe("why an export's code didn't load", () => {
    it("says the site was updated when it has another version", async () => {
        const error = await explain({
            fetchPage: async () => new Response(page("bbbb")),
        });
        expect(error).toBeInstanceOf(ExportCodeError);
        expect(error).toMatchObject({ reason: "updated", cause });
    });

    it.each<[string, Partial<SiteCheck>]>([
        ["the browser is offline", { online: false }],
        [
            "the site can't be reached",
            { fetchPage: () => Promise.reject(new TypeError("fetch")) },
        ],
    ])("says offline when %s", async (_, site) => {
        expect(await explain(site)).toMatchObject({ reason: "offline" });
    });

    it.each<[string, Partial<SiteCheck>]>([
        ["the site has the same version", {}],
        [
            "another page answers, like a Wi-Fi sign-in",
            { fetchPage: async () => new Response("<p>Sign in</p>") },
        ],
        [
            "the site has an error",
            { fetchPage: async () => new Response("", { status: 500 }) },
        ],
        ["this page has no version (a dev server)", { buildId: null }],
    ])("keeps the error itself when %s", async (_, site) => {
        expect(await explain(site)).toBe(cause);
    });
});
