import JSZip from "jszip";
import { baseName, readPictureLayers, type PictureLayers } from "./appearance";
import { parseDrillDocument, type DrillDocument } from "./document";
import { moveTravel, settingsChanges } from "./settingsModel";
import type { DrillAudio, DrillShow, DrillShowImage } from "./types";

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

    // A prop names only a picture the package holds
    const imageNames = new Set(images.map((image) => image.name));
    for (const prop of document.props) {
        if (prop.propImage !== undefined && !imageNames.has(prop.propImage)) {
            delete prop.propImage;
        }
    }

    const changes = performerChanges(document);

    return {
        title: document.title,
        performers: document.performers,
        props: document.props,
        supplemental: document.supplemental,
        sets: document.sets,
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
 * The facing, equipment, visual and march-style changes the settings record for every marker
 * imported as a marcher: the cast and the supplemental performers. Props, cast props among
 * them, get none.
 */
function performerChanges(document: DrillDocument) {
    if (!document.settings) return [];
    const setCounts = document.sets.map((set) => set.startCount);
    return settingsChanges(document.settings, {
        performerIds: new Set(
            [...document.performers, ...document.supplemental].map((p) => p.id),
        ),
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
