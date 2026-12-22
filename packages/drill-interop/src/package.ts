import JSZip from "jszip";
import { baseName, readPictureLayers, type PictureLayers } from "./appearance";
import { parseDrillDocument, type DrillDocument } from "./document";
import { moveTravel, settingsChanges } from "./settingsModel";
import type {
    DrillAudio,
    DrillPerformerChange,
    DrillShow,
    DrillShowImage,
} from "./types";

/** The inner drill document extension inside the interchange package. */
const DOCUMENT_EXTENSION = ".3dj";
const AUDIO_EXTENSIONS = [".ogg", ".wav", ".mp3", ".m4a", ".aac", ".flac"];
const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];
/** The package manifest naming each picture's layer. */
const MANIFEST_NAME = "package.ini";

/**
 * Reads a drill interchange package (a `.3dz` archive) into a normalized
 * {@link DrillShow}. The archive bundles a binary drill document, optional show
 * audio, asset pictures and a `package.ini` manifest that names each picture's
 * layer. The field surface becomes {@link DrillShow.surface}; every other
 * picture is kept in {@link DrillShow.images} with its layer.
 */
export async function parseDrillPackage(
    buffer: ArrayBuffer | Uint8Array,
): Promise<DrillShow> {
    const zip = await JSZip.loadAsync(buffer);

    const documentEntry = Object.keys(zip.files).find((name) =>
        name.toLowerCase().endsWith(DOCUMENT_EXTENSION),
    );
    if (!documentEntry) {
        throw new Error("Package does not contain a drill document");
    }

    const documentBytes = await zip.files[documentEntry]!.async("uint8array");
    const document = await parseDrillDocument(documentBytes);
    const audio = await extractAudio(zip);
    const layers = await readManifest(zip);
    const pictures = Object.keys(zip.files).filter(
        (name) => !zip.files[name]!.dir && isImage(name),
    );
    const surfaceEntry = findSurface(
        pictures,
        layers,
        document.grid.surfaceImageName,
    );
    const surface = surfaceEntry
        ? { name: baseName(surfaceEntry), data: await read(zip, surfaceEntry) }
        : undefined;
    const images: DrillShowImage[] = [];
    for (const entry of pictures) {
        if (entry === surfaceEntry) continue;
        const name = baseName(entry);
        images.push({
            name,
            data: await read(zip, entry),
            role: layers?.roleOf(name) ?? "unknown",
        });
    }

    return showOf(document, { audio, surface, images });
}

/**
 * Reads a bare drill document (a `.3dj`, the file a `.3dz` package wraps) into a
 * {@link DrillShow}. It carries no audio and no pictures: those live beside it in a package, so
 * whatever it names in pictures is dropped as it would be from a package that lacks them.
 */
export async function parseDrillDocumentFile(
    buffer: ArrayBuffer | Uint8Array,
): Promise<DrillShow> {
    const bytes =
        buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return showOf(await parseDrillDocument(bytes), { images: [] });
}

/** Whether `bytes` start like a bare drill document (`3DJV`) rather than a package or a `.drl` */
export function isDrillDocumentBytes(bytes: Uint8Array): boolean {
    return DOCUMENT_MAGIC.every((b, i) => bytes[i] === b);
}

/** Whether `bytes` start like a zip archive (`PK`), as a `.3dz` package does */
export function isDrillPackageBytes(bytes: Uint8Array): boolean {
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/** `3DJV`, the first bytes of every drill document */
const DOCUMENT_MAGIC = [0x33, 0x44, 0x4a, 0x56];

/** The show `document` makes with the media it came with */
function showOf(
    document: DrillDocument,
    {
        audio,
        surface,
        images,
    }: {
        audio?: DrillAudio;
        surface?: DrillShow["surface"];
        images: DrillShowImage[];
    },
): DrillShow {
    // A prop or a performer names only a picture the package holds
    const imageNames = new Set(images.map((image) => image.name));
    for (const prop of document.props) {
        if (prop.propImage !== undefined && !imageNames.has(prop.propImage)) {
            delete prop.propImage;
        }
    }
    for (const p of [...document.performers, ...document.supplemental]) {
        if (p.wornImage !== undefined && !imageNames.has(p.wornImage)) {
            delete p.wornImage;
        }
    }
    const changes = heldPictureChanges(performerChanges(document), {
        imageNames,
        worn: new Map(
            [...document.performers, ...document.supplemental].map((p) => [
                p.id,
                p.wornImage,
            ]),
        ),
    });

    return {
        title: document.title,
        performers: document.performers,
        props: document.props,
        supplemental: document.supplemental,
        sets: document.sets,
        firstSetNumber: document.firstSetNumber,
        firstSetLetter: document.firstSetLetter,
        field: document.field,
        grid: document.grid,
        productionNotes: document.productionNotes,
        totalCounts: document.totalCounts,
        trailingCounts: document.trailingCounts,
        audioSync: document.audioSync,
        tracks: document.tracks,
        propTurns: document.propTurns,
        palette: document.palette,
        continuity: document.continuity,
        notCarried: document.notCarried,
        ...(changes.length > 0 ? { changes } : {}),
        audio,
        surface,
        images: images.length > 0 ? images : undefined,
    };
}

/**
 * The facing, equipment, visual, march-style and picture changes the settings record for every
 * marker imported as a marcher: the cast and the supplemental performers. Props, cast props among
 * them, get none. Run before the pictures the package doesn't hold are dropped, so a change from
 * one of those to one it holds is still a change.
 */
function performerChanges(document: DrillDocument) {
    if (!document.settings) return [];
    const setCounts = document.sets.map((set) => set.startCount);
    const marchers = [...document.performers, ...document.supplemental];
    return settingsChanges(document.settings, {
        performerIds: new Set(marchers.map((p) => p.id)),
        pictures: {
            slots: document.pictureSlots ?? [],
            atStart: new Map(
                marchers.flatMap((p) =>
                    p.wornImage === undefined ? [] : [[p.id, p.wornImage]],
                ),
            ),
        },
        travelDegrees: moveTravel(
            document.tracks ?? {},
            document.grid,
            setCounts,
        ),
        setCounts,
    });
}

const read = (zip: JSZip, entry: string) =>
    zip.files[entry]!.async("uint8array");

function isImage(name: string): boolean {
    const lower = name.toLowerCase();
    return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** The package's `package.ini` picture layers, when it has one. */
async function readManifest(zip: JSZip): Promise<PictureLayers | undefined> {
    const entry = Object.keys(zip.files).find(
        (name) => baseName(name).toLowerCase() === MANIFEST_NAME,
    );
    if (!entry) return undefined;
    return readPictureLayers(await zip.files[entry]!.async("string"));
}

async function extractAudio(zip: JSZip): Promise<DrillAudio | undefined> {
    const audioEntry = Object.keys(zip.files).find((name) => {
        const lower = name.toLowerCase();
        return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
    });
    if (!audioEntry) return undefined;

    const data = await zip.files[audioEntry]!.async("uint8array");
    const name = audioEntry.split("/").pop() ?? audioEntry;
    return { name, data };
}

/**
 * The zip entry holding the field surface. When `package.ini`'s `[Files]` has a
 * `surface` key, it is the first picture listed there that the zip holds, or
 * none: the manifest has said which picture is the ground, so no other is taken
 * in its place. Without that key: the picture the grid's `SRFC` token names,
 * else the first bundled picture.
 */
function findSurface(
    pictures: string[],
    layers: PictureLayers | undefined,
    surfaceImageName: string | undefined,
): string | undefined {
    const named = (name: string) =>
        pictures.find(
            (entry) => baseName(entry).toLowerCase() === name.toLowerCase(),
        );
    if (layers?.surface) {
        for (const name of layers.surface) {
            const entry = named(name);
            if (entry) return entry;
        }
        return undefined;
    }
    return (surfaceImageName && named(surfaceImageName)) || pictures[0];
}

/**
 * `changes` without the changes to a picture the package doesn't hold (`imageNames`), and then
 * without those that put on the picture already worn: leaving one out can make the next one say
 * nothing new. `worn` is each performer's picture at the start.
 */
function heldPictureChanges(
    changes: readonly DrillPerformerChange[],
    {
        imageNames,
        worn,
    }: {
        imageNames: ReadonlySet<string>;
        worn: Map<string, string | undefined>;
    },
): DrillPerformerChange[] {
    return changes.filter((c) => {
        if (c.kind !== "picture") return true;
        if (!imageNames.has(c.image) || worn.get(c.performerId) === c.image)
            return false;
        worn.set(c.performerId, c.image);
        return true;
    });
}
