// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import AudioFile, {
    MAX_PLACEHOLDER_AUDIO_SECONDS,
    computePlaceholderAudioDurationFromPages,
} from "../AudioFile";

describe("computePlaceholderAudioDurationFromPages", () => {
    it("returns 10 seconds when there are no pages", () => {
        expect(computePlaceholderAudioDurationFromPages([])).toBe(10);
    });

    it("returns last page end plus 10 seconds", () => {
        const pages = [
            { timestamp: 0, duration: 30 },
            { timestamp: 30, duration: 45 },
        ];
        expect(computePlaceholderAudioDurationFromPages(pages)).toBe(85);
    });

    it("caps duration at MAX_PLACEHOLDER_AUDIO_SECONDS", () => {
        const pages = [
            {
                timestamp: 0,
                duration: MAX_PLACEHOLDER_AUDIO_SECONDS,
            },
        ];
        expect(computePlaceholderAudioDurationFromPages(pages)).toBe(
            MAX_PLACEHOLDER_AUDIO_SECONDS,
        );
    });
});

describe("getSelectedAudioFileDetails", () => {
    const row = (id: number, selected: number) => ({
        id,
        path: `/music/${id}.mp3`,
        nickname: `Song ${id}`,
        selected,
    });
    const stub = (files: unknown[], selected: unknown) => {
        const getSelectedAudioFile = vi.fn(async () => selected);
        vi.stubGlobal("window", {
            electron: {
                getAudioFilesDetails: async () => files,
                getSelectedAudioFile,
            },
        });
        return getSelectedAudioFile;
    };
    /** What the app kept of the selected file when it read the whole of it. */
    const fromWholeFile = async () => ({
        ...(await AudioFile.getSelectedAudioFile()),
        data: undefined,
    });

    afterEach(() => vi.unstubAllGlobals());

    it("gives the selected file without reading its audio", async () => {
        const selected = { ...row(2, 1), data: new ArrayBuffer(8) };
        const whole = stub([row(1, 0), row(2, 1)], selected);
        const details = await AudioFile.getSelectedAudioFileDetails();
        expect(whole).not.toHaveBeenCalled();
        expect(details).toEqual(await fromWholeFile());
    });

    it("has the first file selected when none is", async () => {
        const whole = stub([row(1, 0), row(2, 0)], {
            ...row(1, 0),
            data: new ArrayBuffer(8),
        });
        const details = await AudioFile.getSelectedAudioFileDetails();
        // Reading it is what selects it in the file
        expect(whole).toHaveBeenCalledOnce();
        expect(details).toEqual(await fromWholeFile());
    });

    it("gives the silent placeholder for a show without music", async () => {
        stub([], null);
        const details = await AudioFile.getSelectedAudioFileDetails();
        expect(details).toMatchObject({ id: -1, data: undefined });
        expect(details).toEqual(await fromWholeFile());
    });
});
