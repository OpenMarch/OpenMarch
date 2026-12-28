import { beforeEach, describe, expect, it, vi } from "vitest";
import AudioFile from "@/global/classes/AudioFile";
import {
    forgetOpeningMusic,
    openingMusic,
    readOpeningMusic,
} from "../audio/openingMusic";

const file = { id: 3, path: "song.mp3", nickname: "Song" };
const decoded = { length: 10 };
const getSelected = vi.fn();
const getDetails = vi.fn();
const decode = vi.fn();

describe("the opening show's music", () => {
    beforeEach(() => {
        forgetOpeningMusic();
        vi.clearAllMocks();
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        getDetails.mockResolvedValue([{ ...file, selected: 1 }]);
        getSelected.mockResolvedValue({
            ...file,
            selected: 1,
            data: new ArrayBuffer(8),
        });
        decode.mockResolvedValue(decoded);
        Object.assign(window, {
            electron: {
                getSelectedAudioFile: getSelected,
                getAudioFilesDetails: getDetails,
            },
        });
        vi.stubGlobal(
            "OfflineAudioContext",
            class {
                decodeAudioData = decode;
            },
        );
    });

    it("is there for whoever asks until its samples are taken", async () => {
        readOpeningMusic();
        const selection = { id: 3 };
        expect(await openingMusic(selection)).toBe(decoded);
        expect(await openingMusic(selection)).toBe(decoded);
        const asked = openingMusic(selection);
        forgetOpeningMusic();
        expect(await asked).toBeNull();
        expect(await openingMusic(selection)).toBeNull();
        expect(getSelected).toHaveBeenCalledTimes(1);
    });

    it("isn't used for music picked since, not even with the same id", async () => {
        readOpeningMusic();
        expect(await openingMusic({ id: 3 })).toBe(decoded);
        expect(await openingMusic({ id: 3 })).toBeNull();
        readOpeningMusic();
        expect(await openingMusic({ id: 4 })).toBeNull();
    });

    it("isn't used once music is deleted: a new file can have its id", async () => {
        Object.assign(window.electron, {
            deleteAudioFile: vi.fn().mockResolvedValue(null),
        });
        readOpeningMusic();
        await AudioFile.deleteAudioFile(3);
        expect(await openingMusic({ id: 3 })).toBeNull();
    });

    it("leaves music it can't decode to the player, which says so", async () => {
        decode.mockRejectedValue(new Error("damaged"));
        readOpeningMusic();
        expect(await openingMusic({ id: 3 })).toBeNull();
    });

    it("selects no file: with none selected it reads nothing", async () => {
        getDetails.mockResolvedValue([{ ...file, selected: 0 }]);
        readOpeningMusic();
        expect(await openingMusic({ id: 3 })).toBeNull();
        expect(getSelected).not.toHaveBeenCalled();
    });
});
