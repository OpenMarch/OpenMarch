/**
 * A drill's props that wear a picture (`DrillPerformer.propImage`), drawn wearing it: each
 * picture, at each size props wear it, becomes a box model ({@link pictureBoxGlb}) that goes
 * through the model import as a picked file would and is stored as a show asset. The props'
 * items then name it in `items.model` (`planDrillImport`'s `propModels`).
 *
 * The box is built at the prop's own size, so the model draws at the size the file gives
 * (`modelScale` is 1). Show assets are outside undo history, as every imported model is; the
 * `items.model` write is part of the import's own undo step.
 */
import type { DrillShow, DrillShowImage } from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { readImageHeader } from "@/showAssets/modelImport/imageSize";
import { UPRIGHT } from "@/showAssets/modelImport/orientation";
import { runModelImport } from "@/showAssets/modelImport/runModelImport";
import { saveImportedModel } from "@/showAssets/modelImport/saveImportedModel";
import type {
    ImportedModel,
    ModelImportChoices,
    ModelImportResult,
    PickedFile,
} from "@/showAssets/modelImport/types";
import { pictureBoxGlb, type PictureBoxInput } from "./pictureBoxGlb";
import { isFloorProp, propItemSize } from "./planDrillImport";

/** A picture's longer side is shrunk to this before it is embedded, in pixels */
export const MAX_PICTURE_EDGE = 2048;

/** The props that wear one picture at one size */
export interface PropPictureGroup {
    picture: DrillShowImage;
    /** Meters, as the props' items are sized */
    size: { width: number; depth: number; height: number };
    /** Prop ids */
    props: string[];
}

/** Sizes closer than this are one size, in meters */
const SIZE_GRAIN_M = 0.001;

/**
 * The show's props that wear a picture the package holds, grouped by picture and size in the
 * order they first appear. Props in `skip` are left out.
 */
export function propPictureGroups(
    show: DrillShow,
    skip: ReadonlySet<string> = new Set(),
): PropPictureGroup[] {
    const pictures = new Map((show.images ?? []).map((i) => [i.name, i]));
    const groups = new Map<string, PropPictureGroup>();
    for (const p of show.props) {
        const picture = p.propImage && pictures.get(p.propImage);
        if (!picture || skip.has(p.id)) continue;
        const size = propItemSize(p, show.grid);
        const grain = (v: number) => Math.round(v / SIZE_GRAIN_M);
        const key = [
            picture.name,
            grain(size.width),
            grain(size.depth),
            grain(size.height),
        ].join("\u0000");
        const group = groups.get(key);
        if (group) group.props.push(p.id);
        else groups.set(key, { picture, size, props: [p.id] });
    }
    return [...groups.values()];
}

/** A picture decoded once, to measure, look through and draw from */
export interface DecodedPicture {
    /** Its size in pixels as drawn: a JPEG's orientation flag applied */
    width: number;
    height: number;
    /** Whether any pixel is see-through, even in part */
    seeThrough(): Promise<boolean>;
    /** The picture drawn at `width` × `height` as `type` */
    encode(
        width: number,
        height: number,
        type: "image/png" | "image/jpeg",
    ): Promise<Uint8Array>;
    close(): void;
}

/** Decoding pictures; the browser's canvas in the app, a stand-in in tests */
export interface PictureCodec {
    /** Throws when the picture can't be decoded */
    decode(bytes: Uint8Array): Promise<DecodedPicture>;
}

/**
 * The picture as a GLB can carry it: a PNG or JPEG with its longer side at most
 * {@link MAX_PICTURE_EDGE}, kept as it is when it already is one and draws at the size its header
 * gives, else redrawn (another format as a PNG). Its size is the decoded picture's, so a JPEG its
 * orientation flag turns is redrawn upright, not squashed (glTF ignores the flag). A picture
 * with see-through pixels is marked to be cut out. Null when it can't be decoded.
 */
export async function preparePicture(
    bytes: Uint8Array,
    codec: PictureCodec,
): Promise<PictureBoxInput["picture"] | null> {
    let decoded: DecodedPicture | undefined;
    try {
        const header = readImageHeader(bytes);
        decoded = await codec.decode(bytes);
        const { width, height } = decoded;
        if (!(width > 0 && height > 0)) return null;
        const type =
            header?.mimeType === "image/jpeg" ? "image/jpeg" : "image/png";
        const cutout = type === "image/png" && (await decoded.seeThrough());
        const scale = Math.min(1, MAX_PICTURE_EDGE / Math.max(width, height));
        const asStored =
            header?.mimeType === type &&
            header.width === width &&
            header.height === height;
        if (scale === 1 && asStored) return { bytes, mimeType: type, cutout };
        const size = (v: number) => Math.max(1, Math.round(v * scale));
        return {
            bytes: await decoded.encode(size(width), size(height), type),
            mimeType: type,
            cutout,
        };
    } catch {
        return null;
    } finally {
        decoded?.close();
    }
}

/** What making the models needs: the browser's in the app, stand-ins in tests */
export interface PropPictureModelDeps {
    codec: PictureCodec;
    importModel(
        files: PickedFile[],
        choices: ModelImportChoices,
    ): Promise<ModelImportResult>;
    /** Stores the model as a show asset; returns its `items.model` value */
    save(model: ImportedModel): Promise<string>;
}

/** The box is built upright, in meters, facing the audience: nothing to fix or turn */
export const PICTURE_MODEL_CHOICES: ModelImportChoices = {
    unitFix: "none",
    tilt: UPRIGHT,
    turn: 0,
};

/** A picture's name without its folder or extension, to name its model by */
const stem = (name: string) =>
    (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]*$/, "") || "picture";

/** Meters to one decimal */
const meters = (v: number) => v.toFixed(1);

/** The box a group's props wear their picture on */
const boxOf = (
    group: PropPictureGroup,
    picture: PictureBoxInput["picture"],
): PictureBoxInput => ({
    ...group.size,
    floor: isFloorProp(group.size.height),
    picture,
});

/**
 * A group's model's name: the picture's and its size, as a floor piece is seen (width × depth) or
 * a prop that stands up (width × height), so one picture at two sizes gives two names.
 */
function modelName(group: PropPictureGroup): string {
    const { width, depth, height } = group.size;
    const across = isFloorProp(height) ? depth : height;
    return `${stem(group.picture.name)} ${meters(width)} × ${meters(across)} m`;
}

/**
 * Makes and stores a model for each of {@link propPictureGroups}; returns prop id -> the
 * model's `items.model` value. Each picture is decoded and prepared once, however many sizes wear
 * it. A picture that can't be decoded, or a model the import refuses or can't store, leaves its
 * props out (they stay blocks). Never throws.
 */
export async function makePropPictureModels(
    show: DrillShow,
    {
        skip,
        deps = browserPropPictureDeps(),
    }: { skip?: ReadonlySet<string>; deps?: PropPictureModelDeps } = {},
): Promise<Map<string, string>> {
    const models = new Map<string, string>();
    const prepared = new Map<
        string,
        Promise<PictureBoxInput["picture"] | null>
    >();
    for (const group of propPictureGroups(show, skip)) {
        try {
            const name = group.picture.name;
            if (!prepared.has(name))
                prepared.set(
                    name,
                    preparePicture(group.picture.data, deps.codec),
                );
            const picture = await prepared.get(name)!;
            if (!picture) continue;
            const result = await deps.importModel(
                [
                    {
                        name: `${stem(name)}.glb`,
                        bytes: pictureBoxGlb(boxOf(group, picture)),
                    },
                ],
                PICTURE_MODEL_CHOICES,
            );
            if (!result.ok) {
                console.error(
                    "A drill prop's picture wasn't made into a model",
                    result.report.cantImport,
                );
                continue;
            }
            const value = await deps.save({
                ...result.model,
                name: modelName(group),
            });
            for (const id of group.props) models.set(id, value);
        } catch (error) {
            console.error(
                "A drill prop's picture wasn't made into a model",
                error,
            );
        }
    }
    return models;
}

const asBlob = (bytes: Uint8Array) =>
    new Blob([bytes as Uint8Array<ArrayBuffer>]);

/** A picture is looked through for see-through pixels at most this large, in pixels */
const SEE_THROUGH_CHECK_EDGE = 1024;

/** A 2D canvas `width` × `height` with `bitmap` drawn on it */
function drawn(bitmap: ImageBitmap, width: number, height: number) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D canvas here");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    return { canvas, context };
}

/**
 * The browser's own decoder (the orientation flag applied, as `createImageBitmap` does by
 * default), drawing on an `OffscreenCanvas`
 */
export const browserPictureCodec: PictureCodec = {
    async decode(bytes) {
        const bitmap = await createImageBitmap(asBlob(bytes));
        const { width, height } = bitmap;
        return {
            width,
            height,
            async seeThrough() {
                // Drawn smaller, a see-through pixel still leaves its neighbors' average under 255
                const k = Math.min(
                    1,
                    SEE_THROUGH_CHECK_EDGE / Math.max(width, height),
                );
                const w = Math.max(1, Math.round(width * k));
                const h = Math.max(1, Math.round(height * k));
                const { data } = drawn(bitmap, w, h).context.getImageData(
                    0,
                    0,
                    w,
                    h,
                );
                for (let i = 3; i < data.length; i += 4)
                    if (data[i]! < 255) return true;
                return false;
            },
            async encode(w, h, type) {
                const blob = await drawn(bitmap, w, h).canvas.convertToBlob({
                    type,
                    quality: type === "image/jpeg" ? 0.9 : undefined,
                });
                if (blob.type !== type)
                    throw new Error(`can't write ${type} here`);
                return new Uint8Array(await blob.arrayBuffer());
            },
            close() {
                bitmap.close();
            },
        };
    },
};

/** The app's: the browser's codec, the model import worker and the open show's asset store */
export function browserPropPictureDeps(): PropPictureModelDeps {
    return {
        codec: browserPictureCodec,
        async importModel(files, choices) {
            // The worker's chunk loads only when a drill has a picture to make
            const { createModelImportWorker } =
                await import("@/showAssets/modelImport/createModelImportWorker");
            return runModelImport(files, choices, {
                createWorker: createModelImportWorker,
            });
        },
        async save(model) {
            return (await saveImportedModel({ db, model })).modelValue;
        },
    };
}
