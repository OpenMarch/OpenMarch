/**
 * A cursor over a C++ "text archive": the whitespace-separated serialization
 * format the `.drl` drill document is written in (see `FORMAT-DRL.md` §1).
 *
 * The archive has no field names or type tags. Integers, floats and strings
 * follow one another in declaration order; a string is its byte length, one
 * space, then exactly that many characters. What makes it parseable without a
 * schema file is the class bookkeeping, which this cursor reproduces:
 *
 * - The first time a class is written as a plain object, the writer emits a
 *   two-number header, `tracking version`. Later objects of that class have no
 *   header.
 * - A pointer starts with a class id. Ids are handed out in the order classes
 *   are first seen, objects and pointers alike. The first pointer to a class not
 *   seen before also carries the class's exported name (when it has one) and
 *   then its `tracking version` header.
 *
 * Readers describe the document by naming each class at the point it is read
 * (`object("Keyframe", …)`); the cursor assigns ids in the same order the
 * writer did, so a later pointer's id resolves to the right reader. A class
 * whose `tracking` is 1 would add object ids; the drill document never uses
 * tracking, so meeting one is reported as an error rather than guessed at.
 */

const INT = /^-?\d+$/;
const FLOAT = /^-?(?:\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|nan|inf)$/i;

export class TextArchiveError extends Error {
    constructor(
        message: string,
        readonly offset: number,
    ) {
        super(`${message} (at character ${offset})`);
        this.name = "TextArchiveError";
    }
}

type ClassInfo = { id: number; name: string; version: number };

export type PointerReaders<T> = Record<
    string,
    (archive: TextArchive, version: number) => T
>;

export class TextArchive {
    private pos = 0;
    private readonly byName = new Map<string, ClassInfo>();
    private readonly byId = new Map<number, ClassInfo>();
    private nextId = 0;
    /** The archive's library version from its signature line. */
    readonly libraryVersion: number;

    /**
     * `bytes`, when given, are the file the text was decoded from one character per byte; each
     * string is then decoded from its own bytes as UTF-8 when that's valid (the source app
     * writes UTF-8 names), else as Windows-1252.
     */
    constructor(
        private readonly text: string,
        private readonly bytes?: Uint8Array,
    ) {
        const length = this.int();
        const signature = this.raw(length);
        if (signature !== "serialization::archive") {
            throw new TextArchiveError(
                "Not a text archive (missing signature)",
                0,
            );
        }
        this.libraryVersion = this.int();
    }

    /** Characters consumed so far. */
    get offset(): number {
        return this.pos;
    }

    /** True when only whitespace is left. */
    atEnd(): boolean {
        this.skipSpace();
        return this.pos >= this.text.length;
    }

    private skipSpace(): void {
        const t = this.text;
        while (this.pos < t.length) {
            const c = t.charCodeAt(this.pos);
            if (c !== 32 && c !== 10 && c !== 13 && c !== 9) break;
            this.pos++;
        }
    }

    private token(): string {
        this.skipSpace();
        const t = this.text;
        const start = this.pos;
        while (this.pos < t.length) {
            const c = t.charCodeAt(this.pos);
            if (c === 32 || c === 10 || c === 13 || c === 9) break;
            this.pos++;
        }
        if (start === this.pos) {
            throw new TextArchiveError("Unexpected end of archive", start);
        }
        return t.slice(start, this.pos);
    }

    /** Reads `length` characters after exactly one separator. */
    private raw(length: number): string {
        if (this.text[this.pos] !== " ") {
            throw new TextArchiveError(
                "Expected a space before string data",
                this.pos,
            );
        }
        const start = this.pos + 1;
        const end = start + length;
        if (end > this.text.length) {
            throw new TextArchiveError("String runs past the end", start);
        }
        this.pos = end;
        return this.text.slice(start, end);
    }

    int(): number {
        const at = this.pos;
        const tok = this.token();
        if (!INT.test(tok)) {
            throw new TextArchiveError(`Expected an integer, got "${tok}"`, at);
        }
        return parseInt(tok, 10);
    }

    float(): number {
        const at = this.pos;
        const tok = this.token();
        if (!FLOAT.test(tok)) {
            throw new TextArchiveError(`Expected a number, got "${tok}"`, at);
        }
        return Number(tok);
    }

    string(): string {
        const length = this.int();
        if (length < 0) {
            throw new TextArchiveError("Negative string length", this.pos);
        }
        const value = this.raw(length);
        if (!this.bytes || !/[^\x00-\x7f]/.test(value)) return value;
        const end = this.pos;
        try {
            return utf8.decode(this.bytes.subarray(end - length, end));
        } catch {
            return value;
        }
    }

    /** Peeks the next integer without consuming it. */
    peekInt(): number {
        const at = this.pos;
        const value = this.int();
        this.pos = at;
        return value;
    }

    private register(name: string, version: number): ClassInfo {
        const info = { id: this.nextId++, name, version };
        this.byName.set(name, info);
        this.byId.set(info.id, info);
        return info;
    }

    private header(name: string): number {
        const at = this.pos;
        const tracking = this.int();
        const version = this.int();
        // The flag is only ever 0 or 1: anything else means the fields before it were misread
        if (tracking !== 0 && tracking !== 1) {
            throw new TextArchiveError(
                `Expected the header of class ${name}, got "${tracking} ${version}"`,
                at,
            );
        }
        if (tracking !== 0) {
            throw new TextArchiveError(
                `Class ${name} uses object tracking, which this reader does not support`,
                at,
            );
        }
        return version;
    }

    /**
     * Reads a plain (non-pointer) object of class `name`. The class header is
     * consumed on first use; `read` receives the class version.
     */
    object<T>(name: string, read: (archive: this, version: number) => T): T {
        let info = this.byName.get(name);
        if (!info) {
            const version = this.header(name);
            info = this.register(name, version);
        }
        return read(this, info.version);
    }

    /**
     * Registers classes that a fixed stretch of the document declares but this
     * reader skips field by field. Keeps later pointer ids in step.
     */
    declareSkipped(names: string[]): void {
        for (const name of names) {
            if (!this.byName.has(name)) this.register(name, 0);
        }
    }

    /** Whether class `name` has been seen (its header already read). */
    knows(name: string): boolean {
        return this.byName.has(name);
    }

    /** Ids handed out so far: the id the next new class will get. */
    get classCount(): number {
        return this.nextId;
    }

    /**
     * Reads a pointer. `readers` maps class names to readers; a new class is
     * named by its exported name when the archive carries one, else by
     * `unnamed` (the class the caller expects at this point). Returns null for
     * a null pointer.
     */
    pointer<T>(
        readers: PointerReaders<T>,
        unnamed?: string,
    ): { className: string; value: T } | null {
        const at = this.pos;
        const id = this.int();
        if (id === -1) return null;
        let info = this.byId.get(id);
        if (!info) {
            if (id !== this.nextId) {
                throw new TextArchiveError(
                    `Pointer to unknown class id ${id} (expected ${this.nextId})`,
                    at,
                );
            }
            const name = this.exportedName(readers) ?? unnamed;
            if (!name) {
                throw new TextArchiveError(
                    `New pointer class ${id} has no name and none was expected`,
                    at,
                );
            }
            const version = this.header(name);
            info = this.register(name, version);
        }
        const read = readers[info.name];
        if (!read) {
            throw new TextArchiveError(
                `Pointer to class ${info.name} is not allowed here`,
                at,
            );
        }
        return { className: info.name, value: read(this, info.version) };
    }

    /** An exported class name, if the next token is one the caller knows. */
    private exportedName(readers: PointerReaders<unknown>): string | undefined {
        const at = this.pos;
        try {
            const length = this.int();
            if (length <= 0 || length > 200) {
                this.pos = at;
                return undefined;
            }
            const name = this.raw(length);
            if (/^[A-Za-z_][\w:]*$/.test(name) && name in readers) {
                return name;
            }
        } catch {
            // not a name
        }
        this.pos = at;
        return undefined;
    }

    /** A `count item_version` collection header; returns the count. */
    collection(): number {
        const count = this.int();
        this.int(); // item version, unused
        return count;
    }
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * Decodes `.drl` bytes to text one character per byte, so the archive's byte
 * string lengths line up with string indexes.
 */
export function decodeArchiveBytes(input: Uint8Array | string): string {
    if (typeof input === "string") return input;
    return new TextDecoder("windows-1252").decode(input);
}
