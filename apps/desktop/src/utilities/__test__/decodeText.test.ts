// cspell:words José Núñez Œuvre
import { describe, expect, it } from "vitest";
import { decodeText } from "../decodeText";

const TEXT = "section,name\nFlute,José Núñez\n";
const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const utf16 = (text: string, littleEndian: boolean) => {
    const view = new DataView(new ArrayBuffer(text.length * 2));
    for (let i = 0; i < text.length; i++)
        view.setUint16(i * 2, text.charCodeAt(i), littleEndian);
    return view.buffer;
};

describe("decodeText", () => {
    it.each([
        ["UTF-8", new Uint8Array(new TextEncoder().encode(TEXT)).buffer],
        [
            "UTF-8 with a byte order mark",
            new Uint8Array(new TextEncoder().encode(`\uFEFF${TEXT}`)).buffer,
        ],
        ["UTF-16, little-endian", utf16(`\uFEFF${TEXT}`, true)],
        ["UTF-16, big-endian", utf16(`\uFEFF${TEXT}`, false)],
        ["Windows-1252", Uint8Array.from(TEXT, (c) => c.charCodeAt(0)).buffer],
    ])("reads %s", (_, file) => {
        expect(decodeText(file)).toBe(TEXT);
    });

    it("reads the letters only Windows-1252 has", () => {
        // "Zoë’s Œuvre", with a curly apostrophe
        expect(
            decodeText(
                bytes(
                    0x5a,
                    0x6f,
                    0xeb,
                    0x92,
                    0x73,
                    0x20,
                    0x8c,
                    0x75,
                    0x76,
                    0x72,
                    0x65,
                ),
            ),
        ).toBe("Zoë’s Œuvre");
    });

    it("keeps to UTF-8 after its byte order mark, even with a damaged letter", () => {
        // "é" as its two bytes, then the first of them alone
        expect(
            decodeText(bytes(0xef, 0xbb, 0xbf, 0xc3, 0xa9, 0x2c, 0xc3, 0x2c)),
        ).toBe("é,\uFFFD,");
    });

    it("reads an empty file", () => {
        expect(decodeText(bytes())).toBe("");
    });
});
