import { BinaryReader } from "./binaryReader";
import type { DrillPictureRole } from "./types";

/**
 * `COLR` (FORMAT.md §2.7): `u16 n`, then `n` colors of three `u32` (red, green,
 * blue), each 0–255. Each color becomes a CSS `rgb()` string, in file order. A color cut short
 * by the chunk's end is left out.
 */
export function readPalette(payload: Uint8Array): string[] {
    const reader = new BinaryReader(payload);
    if (reader.remaining < 2) return [];
    const count = reader.u16();
    const palette: string[] = [];
    for (let i = 0; i < count && reader.remaining >= 12; i++) {
        const [r, g, b] = [reader.u32(), reader.u32(), reader.u32()];
        palette.push(`rgb(${r}, ${g}, ${b})`);
    }
    return palette;
}

/**
 * Whether a chunk holds anything: some non-zero byte. Files carry chunks they leave empty, as no
 * bytes, a zero count or zero lengths (`FAB1` is always empty, `CVR1` is `u32 0` and `PRP1`
 * nearly always zeros), and those are nothing to report as not carried.
 */
export function hasContent(payload: Uint8Array): boolean {
    return payload.some((b) => b !== 0);
}

/** `[Files]` keys that name a picture layer, and the stable role each gives. */
const ROLE_BY_FILES_KEY: Record<string, DrillPictureRole> = {
    props: "prop",
    fabric: "fabric",
    ground: "ground",
    floorCover: "floorCover",
    figurines: "figurine",
    satelliteView: "satelliteView",
};

/** The `[Files]` key whose picture is the field surface. */
const SURFACE_FILES_KEY = "surface";

/** A package's picture layers, read from `package.ini`. Base names compare case-insensitively. */
export interface PictureLayers {
    /**
     * The base names the `surface` key lists, in order; empty when the key lists none, undefined
     * when the section has no such key.
     */
    surface?: string[];
    /** The role of the picture with this base name, or `"unknown"`. */
    roleOf(name: string): DrillPictureRole;
}

/**
 * Reads `package.ini`'s `[Files]` section: each key lists base names joined by `;`, and every
 * picture in a package is listed under exactly one key (FORMAT.md §2.7). Other
 * sections are not asset lists and are ignored. A name listed under several keys takes the first.
 */
export function readPictureLayers(iniText: string): PictureLayers {
    const keyByName = new Map<string, string>();
    let surface: string[] | undefined;
    let inFiles = false;
    for (const raw of iniText.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith(";") || line.startsWith("#")) continue;
        const section = /^\[(.*)\]$/.exec(line);
        if (section) {
            inFiles = section[1]!.trim() === "Files";
            continue;
        }
        const eq = line.indexOf("=");
        if (!inFiles || eq < 0) continue;
        const key = line.slice(0, eq).trim();
        const names = line
            .slice(eq + 1)
            .split(";")
            .map((value) => baseName(value.trim()))
            .filter((name) => name !== "");
        if (key === SURFACE_FILES_KEY) surface = [...(surface ?? []), ...names];
        for (const name of names) {
            if (!keyByName.has(name.toLowerCase())) {
                keyByName.set(name.toLowerCase(), key);
            }
        }
    }
    return {
        surface,
        roleOf: (name) => {
            const key = keyByName.get(name.toLowerCase());
            return key !== undefined && Object.hasOwn(ROLE_BY_FILES_KEY, key)
                ? ROLE_BY_FILES_KEY[key]!
                : "unknown";
        },
    };
}

/** The last path segment of a zip entry or listed file. */
export function baseName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
}
