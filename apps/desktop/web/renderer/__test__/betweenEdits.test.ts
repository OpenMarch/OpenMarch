import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withTimelineWriteLock } from "@/db-functions/history";
import { WEB_CHANNELS } from "../../protocol";
import { openShowFile, registerPageHandlers } from "../handlers";
import { ipcRenderer, startWorker } from "../ipc";

/** Stands in for the worker's thread: keeps what it was sent and answers every call at once */
class AnsweringWorker extends EventTarget {
    static readonly channels: string[] = [];
    constructor() {
        super();
        queueMicrotask(() => this.answer({ type: "ready", status: {} }));
    }
    postMessage({ id, channel }: { id: number; channel: string }) {
        AnsweringWorker.channels.push(channel);
        const value = { success: true };
        queueMicrotask(() =>
            this.answer({ type: "result", id, ok: true, value }),
        );
    }
    terminate() {}
    private answer(data: unknown) {
        this.dispatchEvent(new MessageEvent("message", { data }));
    }
}

const everythingElseRuns = () =>
    new Promise((resolve) => setTimeout(resolve, 50));

const sent = (channel: string) =>
    AnsweringWorker.channels.filter((c) => c === channel).length;
const inserts = () => sent(WEB_CHANNELS.insertAudio);

/** Answers the open file picker, as the browser does */
function pick(file: File) {
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
}

const music = () => {
    const file = new File([], "a.mp3", { type: "audio/mpeg" });
    file.arrayBuffer = async () => new ArrayBuffer(1);
    return file;
};

/** An edit that stays open until `finish` */
function openEdit() {
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    return { finish, done: withTimelineWriteLock(() => held) };
}

beforeAll(async () => {
    vi.stubGlobal("Worker", AnsweringWorker);
    registerPageHandlers();
    await startWorker();
});
afterAll(() => vi.unstubAllGlobals());

/** An edit cut off by another show opening would save the rest of itself in that show */
describe("another show taking the open one's place in the web editor", () => {
    it.each([
        [WEB_CHANNELS.openShow, () => openShowFile(music())],
        [
            "newShow:createDraft",
            () => ipcRenderer.invoke("newShow:createDraft"),
        ],
    ])("waits for the open edit (%s)", async (channel, replace) => {
        const edit = openEdit();
        const replaced = replace();
        await everythingElseRuns();
        const early = sent(channel);
        // Before any check: an edit left open would hang the next test
        edit.finish();
        await replaced;

        expect(early).toBe(0);
        expect(sent(channel)).toBe(1);
    });
});

/**
 * In the web editor every connection is one, so music stored during an edit would be part of it,
 * and lost if it rolls back (#907).
 */
describe("music picked in the web editor", () => {
    it("lets edits go on while the picker is open, then waits for the open one", async () => {
        const inserted = ipcRenderer.invoke("audio:insert");
        // The picker is up: an edit isn't kept waiting
        await withTimelineWriteLock(async () => {});

        const edit = openEdit();
        pick(music());
        await everythingElseRuns();
        const early = inserts();
        // Before any check: an edit left open would hang the next test
        edit.finish();

        expect(early).toBe(0);
        expect(await inserted).toEqual({ success: true });
        expect(inserts()).toBe(1);
    });

    it("stores a drill's music under the lock its caller holds", async () => {
        const before = inserts();
        const response = await withTimelineWriteLock(() =>
            ipcRenderer.invoke("audio:insertBytes", {
                name: "a.mp3",
                data: new Uint8Array([1]),
            }),
        );
        expect(response).toEqual({ success: true });
        expect(inserts()).toBe(before + 1);
    });
});
