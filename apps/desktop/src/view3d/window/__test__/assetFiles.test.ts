import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { fetchAsset } from "../assetFiles";

const bytes = new Uint8Array(5_000).map((_, i) => (i * 7) % 251);
const serve = (body: Uint8Array | null, status = 200) =>
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(body as BodyInit | null, { status })),
    );
const read = async (url: string) =>
    new Uint8Array(await (await fetchAsset(url)).arrayBuffer());

afterEach(() => void vi.unstubAllGlobals());

it("reads a packed file as it was before it was packed", async () => {
    serve(gzipSync(bytes));
    expect(await read("/assets/clips-h100.glb-a1.gzip")).toEqual(bytes);
});

it("reads the desktop app's files as they are", async () => {
    serve(bytes);
    expect(await read("/assets/clips-h100-a1.glb")).toEqual(bytes);
});

it("fails on a packed file that was cut off, or is missing", async () => {
    serve(gzipSync(bytes).subarray(0, 100));
    await expect(read("/assets/a.glb.gzip")).rejects.toThrow();
    serve(null, 404);
    await expect(read("/assets/a.glb.gzip")).rejects.toThrow("404");
});
