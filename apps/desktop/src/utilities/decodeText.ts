/**
 * Decodes a text file a person chose. Files say nothing about their encoding, so: a byte order
 * mark decides if there is one, then UTF-8 if every byte is valid UTF-8, else Windows-1252, which
 * is what Excel on Windows writes for "CSV (Comma delimited)".
 */
export function decodeText(bytes: ArrayBuffer): string {
    const [first, second, third] = new Uint8Array(bytes);
    if (first === 0xff && second === 0xfe)
        return new TextDecoder("utf-16le").decode(bytes);
    if (first === 0xfe && second === 0xff)
        return new TextDecoder("utf-16be").decode(bytes);
    // `fatal` off: a damaged letter becomes "\uFFFD" and the rest still reads
    if (first === 0xef && second === 0xbb && third === 0xbf)
        return new TextDecoder("utf-8").decode(bytes);
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
}
