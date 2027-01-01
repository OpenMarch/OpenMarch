import { unzlibSync } from "fflate";

// cspell:words fontkit sfnt unzlib

/** "wOFF", the first four bytes of a WOFF file */
const WOFF = 0x774f4646;

/**
 * A WOFF font as the plain font file (sfnt) inside it, its tables decompressed. Anything else
 * comes back as it is.
 *
 * PDFKit reads WOFF itself, but the decompressor in its font library (fontkit) fails on some
 * valid files: Noto Sans SC's piece 101, with 業, 風 and 璨, stopped the whole export.
 */
export function unpackWoff(woff: Uint8Array): Uint8Array {
    const from = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
    if (woff.length < 44 || from.getUint32(0) !== WOFF) return woff;
    const count = from.getUint16(12);
    const tables = Array.from({ length: count }, (_, i) => {
        const entry = 44 + i * 20;
        const offset = from.getUint32(entry + 4);
        const packed = from.getUint32(entry + 8);
        const length = from.getUint32(entry + 12);
        const data = woff.subarray(offset, offset + packed);
        return {
            tag: from.getUint32(entry),
            checksum: from.getUint32(entry + 16),
            // A table that compressing wouldn't shrink is stored as it is
            data: packed < length ? unzlibSync(data) : data,
        };
    });

    const padded = (length: number) => Math.ceil(length / 4) * 4;
    let offset = 12 + count * 16;
    const font = new Uint8Array(
        tables.reduce((sum, { data }) => sum + padded(data.length), offset),
    );
    const to = new DataView(font.buffer);
    to.setUint32(0, from.getUint32(4)); // the kind of font inside
    to.setUint16(4, count);
    // For a reader's binary search of the table list
    const power = Math.floor(Math.log2(count));
    to.setUint16(6, 2 ** power * 16);
    to.setUint16(8, power);
    to.setUint16(10, (count - 2 ** power) * 16);
    tables.forEach(({ tag, checksum, data }, i) => {
        const entry = 12 + i * 16;
        to.setUint32(entry, tag);
        to.setUint32(entry + 4, checksum);
        to.setUint32(entry + 8, offset);
        to.setUint32(entry + 12, data.length);
        font.set(data, offset);
        offset += padded(data.length);
    });
    return font;
}
