/**
 * A drill's props that wear a picture (`DrillPerformer.propImage`), drawn wearing it: each
 * picture, at each size and shape props wear it, becomes a model, a box ({@link pictureBoxGlb}),
 * for a round prop a cylinder ({@link pictureCylinderGlb}) or a shape the import generates
 * ({@link shapeModelGlb}: a sphere, a ramp; `drillPropShapes.ts`), that goes through the model
 * import as a picked file would and is stored as a show asset. A generated shape is made even
 * with no picture, plain in the prop's color, since a block isn't its shape; a box or a cylinder
 * with none stays a block. A round prop and a generated shape are a solid body under its picture:
 * the picture's see-through parts are filled with the prop's own color (else gray) before it is
 * put on, so each body color is a model of its own. The props' items then name it in
 * `items.model` (`planDrillImport`'s `propModels`).
 *
 * The box is built at the prop's own size, so the model draws at the size the file gives
 * (`modelScale` is 1). Show assets are outside undo history, as every imported model is; the
 * `items.model` write is part of the import's own undo step.
 */
import type { DrillShow, DrillShowImage } from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import {
    hasTooManyPixels,
    readImageHeader,
} from "@/showAssets/modelImport/imageSize";
import { UPRIGHT } from "@/showAssets/modelImport/orientation";
import { runModelImport } from "@/showAssets/modelImport/runModelImport";
import { saveImportedModel } from "@/showAssets/modelImport/saveImportedModel";
import type {
    ImportedModel,
    ModelImportChoices,
    ModelImportResult,
    PickedFile,
} from "@/showAssets/modelImport/types";
import { parsePropColor } from "@/items/propColor";
import tolgee from "@/global/singletons/Tolgee";
import {
    pictureBoxGlb,
    PLAIN_GRAY_SRGB,
    type PictureBoxInput,
    type RgbColor,
} from "./pictureBoxGlb";
import { pictureCylinderGlb } from "./pictureCylinderGlb";
import { shapeModelGlb } from "./drillPropGeometry";
import {
    isGeneratedShape,
    propKindOf,
    propShapeOf,
    propTakesPicture,
    ROUND_PROP_BODY,
    type DrillPropShape,
} from "./drillPropShapes";
import { formatFeetInches } from "@/view3d/core/sizes/units";
import { isFloorProp, podiumModels, propItemSize } from "./planDrillImport";

/** A picture's longer side is shrunk to this before it is embedded, in pixels */
export const MAX_PICTURE_EDGE = 2048;

/** The props that wear one picture (or, for a generated shape, none) at one size and shape */
export interface PropPictureGroup {
    /** Null for a generated shape wearing no picture */
    picture: DrillShowImage | null;
    /** Meters, as the props' items are sized */
    size: { width: number; depth: number; height: number };
    shape: DrillPropShape;
    /**
     * The translation key of the props' kind (`drillPropShapes.ts`), to name a generated shape's
     * model by; null for a prop with no shape id
     */
    kindKey: string | null;
    /** A round or generated prop's body color, the file's color for it; null for gray or a box */
    body: RgbColor | null;
    /** Prop ids */
    props: string[];
}

/** Sizes closer than this are one size, in meters */
const SIZE_GRAIN_M = 0.001;

/**
 * The show's props that wear a picture the package holds, and those of a generated shape wearing
 * none, grouped by picture, size, shape and, for a round or generated prop, body color, in the
 * order they first appear. Props in `skip` are left out, and so are those the source never puts
 * a picture on (`propTakesPicture`: pit props) and those drawn as a built-in podium (`podiums`,
 * by prop id: the plan's own, since one in people's way is a block and wears its picture).
 */
export function propPictureGroups(
    show: DrillShow,
    skip: ReadonlySet<string> = new Set(),
    podiums: ReadonlyMap<string, string> = podiumModels(show),
): PropPictureGroup[] {
    const pictures = new Map((show.images ?? []).map((i) => [i.name, i]));
    const groups = new Map<string, PropPictureGroup>();
    for (const p of show.props) {
        if (skip.has(p.id) || podiums.has(p.id) || !propTakesPicture(p))
            continue;
        const shape = propShapeOf(p);
        const picture = (p.propImage && pictures.get(p.propImage)) || null;
        if (!picture && !isGeneratedShape(shape)) continue;
        const size = propItemSize(p, show.grid);
        const color = shape !== "box" ? parsePropColor(p.color) : null;
        const body = color && { r: color.r, g: color.g, b: color.b };
        const kindKey = propKindOf(p)?.key ?? null;
        const grain = (v: number) => Math.round(v / SIZE_GRAIN_M);
        const key = [
            picture?.name ?? "",
            shape,
            grain(size.width),
            grain(size.depth),
            grain(size.height),
            body ? `${body.r},${body.g},${body.b}` : "",
        ].join("\u0000");
        const group = groups.get(key);
        if (group) group.props.push(p.id);
        else
            groups.set(key, {
                picture,
                size,
                shape,
                kindKey,
                body,
                props: [p.id],
            });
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
    /** The picture drawn at `width` × `height` as `type`, over `under` when given */
    encode(
        width: number,
        height: number,
        type: "image/png" | "image/jpeg",
        under?: RgbColor,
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
 * with see-through pixels is marked to be cut out, or, given `under`, redrawn over that color so
 * nothing is see-through. Null when it can't be decoded, or has too many pixels to decode.
 */
export async function preparePicture(
    bytes: Uint8Array,
    codec: PictureCodec,
    under?: RgbColor,
): Promise<PictureBoxInput["picture"] | null> {
    let decoded: DecodedPicture | undefined;
    try {
        // Refused by its header, before decoding it takes the memory its pixels would
        if (hasTooManyPixels(bytes)) return null;
        const header = readImageHeader(bytes);
        decoded = await codec.decode(bytes);
        const { width, height } = decoded;
        if (!(width > 0 && height > 0)) return null;
        const type =
            header?.mimeType === "image/jpeg" ? "image/jpeg" : "image/png";
        const seeThrough = type === "image/png" && (await decoded.seeThrough());
        const filled = seeThrough && under !== undefined;
        const cutout = seeThrough && !filled;
        const scale = Math.min(1, MAX_PICTURE_EDGE / Math.max(width, height));
        const asStored =
            header?.mimeType === type &&
            header.width === width &&
            header.height === height;
        if (scale === 1 && asStored && !filled)
            return { bytes, mimeType: type, cutout };
        const size = (v: number) => Math.max(1, Math.round(v * scale));
        return {
            bytes: await decoded.encode(
                size(width),
                size(height),
                type,
                filled ? under : undefined,
            ),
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

const METERS_PER_INCH = 0.0254;

/** Meters in feet and inches to the nearest inch (`7' 3"`, `11"`), for a name only */
const feetInches = (m: number) =>
    formatFeetInches(Math.round(m / METERS_PER_INCH) * METERS_PER_INCH);

/** The model a group's props wear their picture on (none for a plain generated shape), by shape */
function glbOf(
    group: PropPictureGroup,
    picture: PictureBoxInput["picture"] | null,
): Uint8Array {
    const body = group.body ?? undefined;
    if (isGeneratedShape(group.shape))
        return shapeModelGlb(group.shape, { ...group.size, picture, body });
    if (!picture) throw new Error("a box or a cylinder model needs a picture");
    const box = {
        ...group.size,
        floor: isFloorProp(group.size.height),
        picture,
    };
    if (group.shape === "box") return pictureBoxGlb(box);
    return pictureCylinderGlb({ ...box, body });
}

/**
 * The color a group's picture is filled with under its see-through parts: a solid round prop's
 * or a generated shape's body color, else nothing (the picture is cut out)
 */
const underOf = (group: PropPictureGroup): RgbColor | undefined =>
    isGeneratedShape(group.shape) ||
    (group.shape === "cylinder" && ROUND_PROP_BODY === "solid")
        ? (group.body ?? PLAIN_GRAY_SRGB)
        : undefined;

/**
 * A group's model's name: the picture's and its size in feet and inches to the nearest inch, as a
 * floor piece is seen (width × depth) or a prop that stands up (width × height), so one picture
 * at two sizes gives two names; a round one's says so (`<picture> round <diameter> × <height>`),
 * so a box and a cylinder of one size do too. The name is only a label: groups split on the exact
 * size ({@link propPictureGroups}), so two sizes under an inch apart, or round props of one picture
 * and size but two body colors, are two models of one name.
 */
function modelName(group: PropPictureGroup): string {
    const { width, depth, height } = group.size;
    const across = isFloorProp(height) ? depth : height;
    const size = `${feetInches(width)} × ${feetInches(across)}`;
    const shape =
        group.shape === "cylinder"
            ? tolgee.t("drillImport.modelName.round")
            : isGeneratedShape(group.shape) && group.kindKey
              ? tolgee.t(`drillImport.modelName.${group.kindKey}`)
              : null;
    return [group.picture && stem(group.picture.name), shape, size]
        .filter(Boolean)
        .join(" ");
}

/** What {@link makePropPictureModels} made */
export interface PropPictureModels {
    /** Prop id -> its model's `items.model` value */
    models: Map<string, string>;
    /** The props in `models` whose picture couldn't be put on them: their shape is plain */
    withoutPicture: Set<string>;
}

/**
 * Makes and stores a model for each of {@link propPictureGroups}; returns prop id -> the
 * model's `items.model` value. Each picture is decoded and prepared once for each color filled
 * under it, however many sizes wear it. A generated shape whose picture can't be decoded is made
 * plain, in its body color, and its props are listed in `withoutPicture`; any other prop with such
 * a picture, and one whose model the import refuses or can't store, is left out (it stays a
 * block). Never throws.
 */
export async function makePropPictureModels(
    show: DrillShow,
    {
        skip,
        podiums,
        deps = browserPropPictureDeps(),
    }: {
        skip?: ReadonlySet<string>;
        podiums?: ReadonlyMap<string, string>;
        deps?: PropPictureModelDeps;
    } = {},
): Promise<PropPictureModels> {
    const models = new Map<string, string>();
    const withoutPicture = new Set<string>();
    // By picture and the color filled under it
    const prepared = new Map<
        string,
        Promise<PictureBoxInput["picture"] | null>
    >();
    for (const group of propPictureGroups(show, skip, podiums)) {
        try {
            const source = group.picture;
            let picture: PictureBoxInput["picture"] | null = null;
            if (source) {
                const under = underOf(group);
                const key = [
                    source.name,
                    under ? Object.values(under).join() : "",
                ].join("\u0000");
                if (!prepared.has(key))
                    prepared.set(
                        key,
                        preparePicture(source.data, deps.codec, under),
                    );
                picture = await prepared.get(key)!;
                if (!picture && !isGeneratedShape(group.shape)) continue;
            }
            const result = await deps.importModel(
                [
                    {
                        name: `${source ? stem(source.name) : group.shape}.glb`,
                        bytes: glbOf(group, picture),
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
            for (const id of group.props) {
                models.set(id, value);
                if (source && !picture) withoutPicture.add(id);
            }
        } catch (error) {
            console.error(
                "A drill prop's picture wasn't made into a model",
                error,
            );
        }
    }
    return { models, withoutPicture };
}

const asBlob = (bytes: Uint8Array) =>
    new Blob([bytes as Uint8Array<ArrayBuffer>]);

/** A picture is looked through for see-through pixels at most this large, in pixels */
const SEE_THROUGH_CHECK_EDGE = 1024;

/** A 2D canvas `width` × `height` with `bitmap` drawn on it, over `under` when given */
function drawn(
    bitmap: ImageBitmap,
    width: number,
    height: number,
    under?: RgbColor,
) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D canvas here");
    if (under) {
        context.fillStyle = `rgb(${under.r}, ${under.g}, ${under.b})`;
        context.fillRect(0, 0, width, height);
    }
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
            async encode(w, h, type, under) {
                const blob = await drawn(
                    bitmap,
                    w,
                    h,
                    under,
                ).canvas.convertToBlob({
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
