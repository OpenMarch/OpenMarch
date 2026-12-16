// @vitest-environment node
/**
 * What `audio:insertBytes` accepts before storing anything (`audioBytes.ts`): the desktop and web
 * handlers both refuse through it, so a refusal is the same error shape on either.
 */
import { describe, expect, it } from "vitest";
import { checkAudioBytes, MAX_AUDIO_BYTES } from "../audioBytes";

describe("checkAudioBytes", () => {
    it("accepts a name and bytes", () => {
        const data = new Uint8Array([1, 2, 3]);
        expect(checkAudioBytes({ name: "music.mp3", data })).toEqual({
            ok: true,
            name: "music.mp3",
            data,
        });
    });

    it.each([
        ["nothing", undefined],
        ["null", null],
        ["a number for the name", { name: 3, data: new Uint8Array([1]) }],
        ["no bytes", { name: "music.mp3" }],
        ["an array for the bytes", { name: "music.mp3", data: [1, 2, 3] }],
        [
            "an ArrayBuffer for the bytes",
            { name: "music.mp3", data: new ArrayBuffer(3) },
        ],
    ])("refuses %s as music it can't read", (_, audio) => {
        expect(checkAudioBytes(audio)).toEqual({
            ok: false,
            messageKey: "audio.insert.invalidAudio",
            params: {},
        });
    });

    it("accepts music right at the limit and refuses one byte more, naming the limit in MB", () => {
        const limit = 2 * 1024 * 1024;
        expect(
            checkAudioBytes(
                { name: "music.mp3", data: new Uint8Array(limit) },
                limit,
            ).ok,
        ).toBe(true);
        expect(
            checkAudioBytes(
                { name: "music.mp3", data: new Uint8Array(limit + 1) },
                limit,
            ),
        ).toEqual({
            ok: false,
            messageKey: "audio.insert.tooLarge",
            params: { limit: 2 },
        });
    });

    it("caps music at 200 MB unless told otherwise", () => {
        expect(MAX_AUDIO_BYTES).toBe(200 * 1024 * 1024);
    });
});
