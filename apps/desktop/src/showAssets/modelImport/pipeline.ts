// cspell:words dedup khronos meshopt uninstance basisu precheck ndarray meshoptimizer's
/**
 * The model import step (fork #998; ADR 0010 amendment 2026-11-15; props-spec.md sections 2 and
 * 3): the picked `.glb`, or `.gltf` and its files, in; a clean asset or the reasons it can't be
 * one, out. It runs once, in the import worker, and returns finished bytes; the editor writes
 * them to the show (`saveImportedModel.ts`).
 *
 * 1. Refuse what can't work, before decoding: too many bytes, a URI outside the picked files,
 *    an unsupported required extension, an image too large to decode, more than 4× the
 *    triangle cap; then the Khronos validator's errors.
 * 2. Normalize: meters, +Y up, the front toward the audience (+Z), the pivot at the bottom
 *    center. Unit fixes, the tilt and the turn are choices, pre-selected and never
 *    silent.
 * 3. Fit the budget: simplify past the triangle cap (a pre-selected choice), shrink textures to
 *    the cap, and make a distant version.
 * 4. Derive what 2D needs: the plan from above (the built-ins' drawing), the stand point and a
 *    thumbnail.
 * 5. Prefill credits from the file.
 *
 * Calling again with the user's choices gives the final output; the same files and choices give
 * the same bytes.
 */
import {
    Logger,
    PropertyType,
    WebIO,
    GLB_BUFFER,
    VertexLayout,
    type Accessor,
    type Document,
    type Material,
    type Mesh,
    type Node,
    type Primitive,
    type Scene,
    type Texture,
    type TypedArray,
} from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
    cloneDocument,
    dedup,
    getBounds,
    listTextureInfoByMaterial,
    prune,
    simplifyPrimitive,
    uninstance,
    weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import { planFromAbove } from "@/view3d/core/pit/planFromAbove";
import { creditsOf, titleOf } from "./credits";
import { openPickedFiles, RefusedError, type OpenedModel } from "./files";
import { isTilt, tiltQuaternion, UPRIGHT } from "./orientation";
import type { ImageCodec } from "./imageCodec";
import { precheck } from "./precheck";
import {
    DETAILED_TRIANGLE_CAP,
    DISTANT_SIMPLIFY_FROM,
    DISTANT_TEXTURE_CAP,
    DISTANT_SIMPLIFY_ERRORS,
    DISTANT_TRIANGLE_CAP,
    DISTANT_TRIANGLE_RATIO,
    IMAGE_TYPES,
    MAX_IMPORT_BYTES,
    MODEL_IMPORT_VERSION,
    EXPORT_TEXTURE_CAP,
    OUTPUT_EXTENSIONS,
    PLAUSIBLE_SIZE_M,
    TEXTURE_CAP,
    TRIANGLE_CAP,
    TRIANGLE_HARD_LIMIT,
    UNIT_FIXES,
} from "./rules";
import {
    primitiveTriangles,
    sceneOf,
    sceneTriangles,
    topAt,
    worldTriangles,
} from "./sceneTriangles";
import { renderThumbnail } from "./thumbnail";
import {
    exportTextureRole,
    type Choice,
    type DetailLevel,
    type ExportTextureRole,
    type Fix,
    type ModelImportChoices,
    type ModelImportReport,
    type ModelImportResult,
    type ModelSidecar,
    type PickedFile,
    type Turn,
    type UnitFix,
    type Vec3,
} from "./types";
import { validateModel } from "./validate";
import { freezeSkins } from "./skins";
import { openZips } from "./zip";

export interface ModelImportEnv {
    images: ImageCodec;
    /** Loads Draco's decoder (WebAssembly), only for a file that needs it */
    dracoDecoder: () => Promise<unknown>;
}

const DECODED_EXTENSIONS = new Set([
    "KHR_draco_mesh_compression",
    "EXT_meshopt_compression",
    "EXT_mesh_gpu_instancing",
]);

export async function importModel(
    files: readonly PickedFile[],
    choices: ModelImportChoices,
    env: ModelImportEnv,
): Promise<ModelImportResult> {
    const report: ModelImportReport = {
        cantImport: [],
        needsChoice: [],
        fixedForYou: [],
        notes: [],
    };
    try {
        const unzipped = openZips(files);
        const opened = await openAndCheck(unzipped, report);
        if (!opened) return { ok: false, report };
        const read = await readClean(opened, env, report);
        if (!read) return { ok: false, report };
        const { io, doc, scene } = read;

        const { turn, root } = normalize(doc, scene, choices, report);
        await doc.transform(weld());
        const detail = await fitTriangles(doc, scene, choices, report);
        // After simplifying, which can move the lowest point
        placeOnGround(scene, root, report);
        stripExtras(doc);
        // Original detail keeps its textures larger too, for a Full video export (#1522): each one
        // past the cap, as it was before shrinking. The 3D View draws the model at the usual cap
        const larger =
            detail.row && detail.level === "original"
                ? texturesOver(doc, TEXTURE_CAP)
                : null;
        await shrinkTextures(doc, TEXTURE_CAP, env.images, report);
        await tidy(doc);

        // A level heavier than Light keeps a Light copy beside it, for devices that can't draw it
        const light =
            detail.row && detail.level !== "light"
                ? await makeLight(doc)
                : null;
        if (detail.row) detail.row.lightTriangles = light?.triangles ?? null;
        // From the Light copy when there is one: the same shapes, without building a record per
        // triangle of a model of millions (#1091, measured: 4M triangles took 6 GB)
        const lighter = light?.doc ?? doc;
        const distant = await makeDistant(io, lighter, env.images);
        const derived = await derive(lighter, env.images, doc);
        // Each copy's materials are merged last, once nothing simplifies from it any more
        const model = await writeMerged(io, doc);
        const lightBytes = light ? await writeMerged(io, light.doc) : null;
        // After the model is written: numbered by each texture's place in it
        const exportTextures = larger
            ? await exportTextureParts(doc, larger, env.images)
            : {};
        const sidecar: ModelSidecar = {
            format: "openmarch-model/1",
            importVersion: MODEL_IMPORT_VERSION,
            sizeM: derived.sizeM,
            facing: { front: "+z", turnDeg: turn },
            plan: derived.plan,
            stand: derived.stand,
            triangles: sceneTriangles(sceneOf(doc)),
            distantTriangles: distant.triangles,
            ...(detail.row ? { detail: detail.level } : {}),
            ...(light ? { lightTriangles: light.triangles } : {}),
            importNotes: {
                needsChoice: report.needsChoice,
                fixedForYou: report.fixedForYou,
                notes: report.notes,
            },
        };
        return {
            ok: true,
            report,
            model: {
                name:
                    titleOf(opened.json) ??
                    fileTitle(opened.name, unzipped.zipName),
                parts: {
                    model,
                    distant: distant.bytes,
                    thumbnail: derived.thumbnail,
                    ...(lightBytes ? { light: lightBytes } : {}),
                    ...exportTextures,
                },
                sidecar,
                credits: creditsOf(opened.json),
            },
        };
    } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        report.cantImport.push(error.refusal);
        return { ok: false, report };
    }
}

/** Names model files get from exporters, which say nothing about the model */
const GENERIC_NAMES = new Set(["scene", "model", "untitled", "object"]);

/**
 * A title from the model's file name, or from the zip it came in when the file is only called
 * `scene` (Sketchfab's `scene.gltf`), as `scaffold stairs` for `scaffold_stairs.zip`.
 */
export function fileTitle(path: string, zipName: string | null): string {
    const name = path
        .slice(path.lastIndexOf("/") + 1)
        .replace(/\.(glb|gltf)$/i, "");
    if (zipName && GENERIC_NAMES.has(name.toLowerCase()))
        return zipName.replace(/[_]+/g, " ").trim() || name;
    return name;
}

/**
 * The checks before decoding, then the validator: the opened model, or null with the refusals
 * in `report`.
 */
async function openAndCheck(
    { files, skipped }: { files: readonly PickedFile[]; skipped: string[] },
    report: ModelImportReport,
): Promise<OpenedModel | null> {
    const bytes = files.reduce((n, f) => n + f.bytes.byteLength, 0);
    if (bytes > MAX_IMPORT_BYTES) {
        report.cantImport.push({
            code: "tooLarge",
            bytes,
            limit: MAX_IMPORT_BYTES,
        });
        return null;
    }
    const opened = openPickedFiles(files, skipped);
    const checked = precheck(opened);
    if (checked.refusals.length) {
        report.cantImport.push(...checked.refusals);
        return null;
    }
    const validation = await validateModel(opened);
    if (validation.refusal) {
        report.cantImport.push(validation.refusal);
        return null;
    }
    if (validation.note) report.notes.push(validation.note);
    return opened;
}

/**
 * The document, decoded, with one scene and only what the stored GLB keeps; null with a
 * refusal in `report` for a rigged model or one with nothing to draw.
 */
async function readClean(
    opened: OpenedModel,
    env: ModelImportEnv,
    report: ModelImportReport,
): Promise<{ io: WebIO; doc: Document; scene: Scene } | null> {
    const { io, doc } = await readDocument(opened, env, report);
    // Draco and meshopt size their output from the compressed data, not the JSON the precheck
    // counted, so the decoded meshes are counted again: every mesh, used or not
    const decoded = doc
        .getRoot()
        .listMeshes()
        .reduce(
            (n, mesh) =>
                n +
                mesh
                    .listPrimitives()
                    .reduce((m, prim) => m + primitiveTriangles(prim), 0),
            0,
        );
    const limit = TRIANGLE_HARD_LIMIT;
    if (decoded > limit) {
        report.cantImport.push({
            code: "tooManyTriangles",
            triangles: decoded,
            cap: TRIANGLE_CAP,
            limit,
        });
        return null;
    }
    const scene = keepOneScene(doc, report);
    // A rigged model stands still in the pose it has with no animation playing (#1168)
    const frozen = freezeSkins(doc, scene);
    if (frozen === null) {
        report.cantImport.push({ code: "rigged" });
        return null;
    }
    if (frozen > 0) report.fixedForYou.push({ code: "rigFrozen" });
    await dropExtensions(doc, opened, report);
    if (sceneTriangles(scene) > limit) {
        report.cantImport.push({
            code: "tooManyTriangles",
            triangles: sceneTriangles(scene),
            cap: TRIANGLE_CAP,
            limit,
        });
        return null;
    }
    if (sceneTriangles(scene) === 0) {
        report.cantImport.push({ code: "noGeometry" });
        return null;
    }
    const bounds = getBounds(scene);
    if (![...bounds.min, ...bounds.max].every(Number.isFinite)) {
        report.cantImport.push({
            code: "unreadable",
            reason: "the model's positions aren't finite numbers",
        });
        return null;
    }
    return { io, doc, scene };
}

// ------------------------------------------------------------------ reading

async function readDocument(
    opened: OpenedModel,
    env: ModelImportEnv,
    report: ModelImportReport,
): Promise<{ io: WebIO; doc: Document }> {
    const used = stringList(opened.json.extensionsUsed);
    await MeshoptDecoder.ready;
    const dependencies: Record<string, unknown> = {
        "meshopt.decoder": MeshoptDecoder,
    };
    if (used.includes("KHR_draco_mesh_compression"))
        dependencies["draco3d.decoder"] = await env.dracoDecoder();
    const io = new WebIO()
        .setLogger(new Logger(Logger.Verbosity.ERROR))
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies(dependencies)
        // One buffer view per attribute: three reads interleaved ones as attributes the 3D View
        // can't merge, so every part would be its own draw (#1201)
        .setVertexLayout(VertexLayout.SEPARATE);
    // Never `read(uri)`: every resource comes from the picked files
    const resources: Record<string, Uint8Array<ArrayBuffer>> = {};
    for (const [uri, bytes] of Object.entries(opened.resources))
        resources[uri] = bytes as Uint8Array<ArrayBuffer>;
    if (opened.bin)
        resources[GLB_BUFFER] = opened.bin as Uint8Array<ArrayBuffer>;
    let doc: Document;
    try {
        doc = await io.readJSON({
            json: structuredClone(opened.json) as never,
            resources,
        });
    } catch (error) {
        throw new RefusedError({
            code: "unreadable",
            reason: error instanceof Error ? error.message : String(error),
        });
    }
    if (used.includes("KHR_draco_mesh_compression"))
        report.fixedForYou.push({ code: "dracoDecoded" });
    if (used.includes("EXT_meshopt_compression"))
        report.fixedForYou.push({ code: "meshoptDecoded" });
    return { io, doc };
}

/** The default scene; other scenes, animations, cameras and morph targets go. */
function keepOneScene(doc: Document, report: ModelImportReport): Scene {
    const root = doc.getRoot();
    let scene = root.getDefaultScene() ?? root.listScenes()[0];
    if (!scene) {
        scene = doc.createScene("Scene");
        for (const node of root.listNodes())
            if (!node.getParentNode()) scene.addChild(node);
    }
    root.setDefaultScene(scene);
    const otherScenes = root.listScenes().filter((s) => s !== scene);
    const animations = root.listAnimations();
    const cameras = root.listCameras();
    let morphTargets = 0;
    for (const mesh of root.listMeshes()) {
        for (const prim of mesh.listPrimitives())
            for (const target of prim.listTargets()) {
                target.dispose();
                morphTargets++;
            }
        if (mesh.getWeights().length) mesh.setWeights([]);
    }
    for (const node of root.listNodes())
        if (node.getWeights().length) node.setWeights([]);
    otherScenes.forEach((s) => s.dispose());
    animations.forEach((a) => a.dispose());
    cameras.forEach((c) => c.dispose());
    if (
        otherScenes.length ||
        animations.length ||
        cameras.length ||
        morphTargets
    )
        report.fixedForYou.push({
            code: "contentDropped",
            animations: animations.length,
            cameras: cameras.length,
            morphTargets,
            scenes: otherScenes.length,
        });
    return scene;
}

/** Instances become plain nodes; extensions bare `GLTFLoader` can't use go. */
async function dropExtensions(
    doc: Document,
    opened: OpenedModel,
    report: ModelImportReport,
): Promise<void> {
    const used = stringList(opened.json.extensionsUsed);
    if (used.includes("EXT_mesh_gpu_instancing")) {
        await doc.transform(uninstance());
        report.fixedForYou.push({ code: "instancesExpanded" });
    }
    for (const ext of doc.getRoot().listExtensionsUsed())
        if (!OUTPUT_EXTENSIONS.has(ext.extensionName)) ext.dispose();
    // A KTX2 texture can't be shrunk or drawn without a transcoder, so it goes and its material
    // draws without it. Only an optional KTX2 texture reaches here: a required one was refused
    for (const texture of doc.getRoot().listTextures())
        if (!IMAGE_TYPES.has(texture.getMimeType())) texture.dispose();
    const dropped = used.filter(
        (e) => !OUTPUT_EXTENSIONS.has(e) && !DECODED_EXTENSIONS.has(e),
    );
    if (dropped.length)
        report.fixedForYou.push({
            code: "extensionsDropped",
            extensions: dropped,
        });
}

// ------------------------------------------------------------------ normalizing

const isPlausible = (largestM: number) =>
    largestM >= PLAUSIBLE_SIZE_M.min && largestM <= PLAUSIBLE_SIZE_M.max;

/** The node `normalize` turns and scales the scene with, and `placeOnGround` moves */
const ROOT_NODE = "OM_import_root";

/**
 * Meters, +Y up, the front toward +Z: one new root node scales and turns the scene
 * (`placeOnGround` moves it later). Returns the turn applied and the node.
 */
function normalize(
    doc: Document,
    scene: Scene,
    choices: ModelImportChoices,
    report: ModelImportReport,
): { turn: Turn; root: Node } {
    const before = getBounds(scene);
    const size = before.max.map((v, i) => v - before.min[i]) as Vec3;
    const largest = Math.max(...size);

    // Units: a fix is offered only when the size is clearly off
    const offered = isPlausible(largest)
        ? []
        : UNIT_FIXES.filter((f) => isPlausible(largest * f.factor));
    let unit: UnitFix = choices.unitFix ?? "none";
    if (offered.length || choices.unitFix !== undefined) {
        const preselected = offered[0]?.unit ?? "none";
        unit = choices.unitFix ?? preselected;
        report.needsChoice.push({
            code: "unitFix",
            largestM: largest,
            options: ["none", ...offered.map((f) => f.unit)],
            preselected,
            applied: unit,
        });
    }
    const factor = UNIT_FIXES.find((f) => f.unit === unit)?.factor ?? 1;
    if (!isPlausible(largest * factor))
        report.notes.push({
            code: "sizeOutOfRange",
            largestM: largest * factor,
            minM: PLAUSIBLE_SIZE_M.min,
            maxM: PLAUSIBLE_SIZE_M.max,
        });

    // Upright as the file has it: glTF is Y-up by its spec, and the exporters people use (Blender,
    // Sketchfab) convert to it. No guess from the model's shape: a car facing glTF's +Z front is
    // longest along Z, just as a tall Z-up post is. Tipping is always offered for a file that lies
    // on a side anyway
    const tilt = choices.tilt && isTilt(choices.tilt) ? choices.tilt : UPRIGHT;
    report.needsChoice.push({
        code: "tilt",
        preselected: UPRIGHT,
        applied: tilt,
    });

    // The front: glTF's +Z unless the user turns it; always offered, since no file says
    const turn = choices.turn ?? 0;
    report.needsChoice.push({ code: "turn", preselected: 0, applied: turn });

    const root = doc.createNode(ROOT_NODE);
    root.setScale([factor, factor, factor]);
    // Turn about +Y (counter-clockwise from above), after standing it up
    const half = (turn * Math.PI) / 360;
    const yaw: [number, number, number, number] = [
        0,
        Math.sin(half),
        0,
        Math.cos(half),
    ];
    root.setRotation(multiplyQuat(yaw, tiltQuaternion(tilt)));
    for (const child of scene.listChildren()) {
        scene.removeChild(child);
        root.addChild(child);
    }
    scene.addChild(root);
    return { turn, root };
}

/** Moves the pivot to the bottom center of the footprint: the origin, on the ground. */
function placeOnGround(
    scene: Scene,
    root: Node,
    report: ModelImportReport,
): void {
    const { min, max } = getBounds(scene);
    const pivot: Vec3 = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
    root.setTranslation([-pivot[0], -pivot[1], -pivot[2]]);
    if (Math.hypot(...pivot) > 0.001)
        report.fixedForYou.push({
            code: "pivotMoved",
            offsetM: pivot.map((v) => -v) as Vec3,
        });
}

function multiplyQuat(
    a: readonly number[],
    b: readonly number[],
): [number, number, number, number] {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}

// ------------------------------------------------------------------ the budget

/**
 * Brings the model to the chosen level (#1091): Light (pre-selected) simplifies to
 * `TRIANGLE_CAP`, Detailed to `DETAILED_TRIANGLE_CAP`, Original keeps every triangle. A model
 * within the Light cap has nothing to choose. Notes what a simplification couldn't reach.
 */
async function fitTriangles(
    doc: Document,
    scene: Scene,
    choices: ModelImportChoices,
    report: ModelImportReport,
): Promise<{
    level: DetailLevel;
    row: Extract<Choice, { code: "detail" }> | null;
}> {
    const triangles = sceneTriangles(scene);
    if (triangles <= TRIANGLE_CAP) return { level: "original", row: null };
    const levels: DetailLevel[] =
        triangles > DETAILED_TRIANGLE_CAP
            ? ["light", "detailed", "original"]
            : ["light", "original"];
    const asked = choices.detail ?? "light";
    const applied = levels.includes(asked) ? asked : "light";
    const row: Extract<Choice, { code: "detail" }> = {
        code: "detail",
        triangles,
        levels,
        preselected: "light",
        applied,
        appliedTriangles: triangles,
        lightTriangles: null,
    };
    report.needsChoice.push(row);
    const target =
        applied === "light"
            ? TRIANGLE_CAP
            : applied === "detailed"
              ? DETAILED_TRIANGLE_CAP
              : null;
    if (target !== null) {
        row.appliedTriangles = await simplifyTo(doc, scene, target);
        if (row.appliedTriangles > target)
            report.notes.push({
                code: "overTriangleCap",
                triangles: row.appliedTriangles,
                cap: target,
            });
    }
    return { level: applied, row };
}

/**
 * The Light copy kept beside a heavier level: the finished model, simplified to the cap and set
 * back on the ground, since simplifying can take away its lowest points (thin legs, a pole's
 * foot), so the fallback's swap doesn't make it float.
 */
async function makeLight(
    doc: Document,
): Promise<{ triangles: number; doc: Document }> {
    const light = cloneDocument(doc);
    const scene = sceneOf(light);
    await simplifyTo(light, scene, TRIANGLE_CAP);
    const lowest = getBounds(scene).min[1];
    const root = light
        .getRoot()
        .listNodes()
        .find((n) => n.getName() === ROOT_NODE);
    if (root && Math.abs(lowest) > 1e-6) {
        const [x, y, z] = root.getTranslation();
        root.setTranslation([x, y - lowest, z]);
    }
    await light.transform(
        prune({ keepAttributes: true, keepSolidTextures: true }),
    );
    return { triangles: sceneTriangles(scene), doc: light };
}

/**
 * meshoptimizer's simplifier toward `target` triangles: the ratio first, then a wider error
 * limit until it gets there (spike #995), up to the last of `errors`. Each limit is a share of a
 * part's own size, or with `ofModel` of the whole model's (#1180). Returns the triangles left.
 */
async function simplifyTo(
    doc: Document,
    scene: Scene,
    target: number,
    errors: readonly number[] = [0.01, 0.05, 0.2, 1],
    ofModel = false,
): Promise<number> {
    await MeshoptSimplifier.ready;
    await doc.transform(weld({ overwrite: false }));
    // The floor never takes more than the target between all the parts: a model of hundreds of
    // small parts still fits its copy's cap, keeping a few triangles of each
    const parts = doc
        .getRoot()
        .listMeshes()
        .reduce((n, mesh) => n + mesh.listPrimitives().length, 0);
    const floor = Math.max(
        1,
        Math.min(PART_TRIANGLE_FLOOR, Math.floor(target / Math.max(1, parts))),
    );
    // A part's share of the model's size: a limit of the model's size is this many times wider
    // a limit of the part's, which the simplifier measures against
    const widen = ofModel ? partWidening(doc, scene) : () => 1;
    const start = sceneTriangles(scene);
    let now = start;
    for (const error of errors) {
        if (now <= target) break;
        const ratio = Math.min(1, (target / now) * 0.95);
        for (const mesh of doc.getRoot().listMeshes())
            for (const prim of mesh.listPrimitives()) {
                const triangles = primitiveTriangles(prim);
                if (triangles <= floor) continue;
                // The error is relative to the part's own size, so at a wide limit a thin
                // part (a pole, a rail) would collapse to nothing (#1169): each part keeps
                // at least the floor
                simplifyKeeping(
                    prim,
                    Math.max(ratio, floor / triangles),
                    Math.min(1, error * widen(mesh)),
                    ofModel,
                );
            }
        now = sceneTriangles(scene);
    }
    return now;
}

/**
 * For each mesh, how many times larger the model is than the mesh as drawn (its largest
 * instance): a model of many small parts lets each simplify by the model's measure, so its far
 * copy fits its target, while a large part keeps its shape (#1180)
 */
function partWidening(doc: Document, scene: Scene): (mesh: Mesh) => number {
    const diagonal = (min: number[], max: number[]) =>
        Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const { min, max } = getBounds(scene);
    const model = diagonal(min, max);
    const widening = new Map<Mesh, number>();
    for (const mesh of doc.getRoot().listMeshes()) {
        const scale = Math.max(
            0,
            ...mesh
                .listParents()
                .filter((p): p is Node => p.propertyType === PropertyType.NODE)
                .map((node) => {
                    const m = node.getWorldMatrix();
                    return Math.max(
                        Math.hypot(m[0], m[1], m[2]),
                        Math.hypot(m[4], m[5], m[6]),
                        Math.hypot(m[8], m[9], m[10]),
                    );
                }),
        );
        const size = Math.max(
            0,
            ...mesh.listPrimitives().map((prim) => {
                const position = prim.getAttribute("POSITION");
                return position
                    ? diagonal(position.getMin([]), position.getMax([]))
                    : 0;
            }),
        );
        const drawn = size * scale;
        widening.set(
            mesh,
            drawn > 0 && model > 0 ? Math.max(1, model / drawn) : 1,
        );
    }
    return (mesh) => widening.get(mesh) ?? 1;
}

/**
 * Simplifies one part, or leaves it as it was when simplifying would leave nothing of it: the
 * simplifier's count is a ceiling, so a part asked for a triangle or two can collapse to none,
 * and an empty part is invalid glTF that won't load. That costs the cap only for models of
 * hundreds of parts, which keep every part over fitting it.
 */
function simplifyKeeping(
    prim: Primitive,
    ratio: number,
    error: number,
    distant: boolean,
) {
    // Shares its accessors, so the simplifier keeps them for it
    const before = prim.clone();
    simplifyPrimitive(prim, {
        simplifier: distant ? distantSimplifier(prim) : MeshoptSimplifier,
        ratio,
        error,
    });
    if (primitiveTriangles(prim) === 0) prim.copy(before);
    else if (distant) splitTornShading(prim);
    before.dispose();
}

// Some Light copies remain heavy. Bound the additional attribute buffer copied into WASM.
const MAX_DISTANT_ATTRIBUTE_BYTES = 16 * 1024 ** 2;

// meshopt_SimplifyVertex_Protect: in permissive mode, the vertex's seam may not collapse
const PROTECT_SEAM = 2;
/**
 * Texture seams whose sides lie more than this share of the texture apart stay. Across a nearer
 * one, a triangle smears a few neighboring texels, unseen from far off; keeping every seam keeps
 * most of the triangles of a model unwrapped into many small islands (ToyCar: over 6,000, not
 * 1,898).
 */
const SEAM_GAP = 1 / 4;

/**
 * Let coincident vertices across shading seams collapse in the far copy.
 * The simplifier still weighs the appearance attributes when choosing a collapse.
 * glTF Transform compacts the resulting indices with all original vertex attributes, so a
 * collapse leaves the triangles of one side using the other side's vertex (#1473). Seams between
 * distant parts of a texture stay: a triangle across one draws a far-off piece of the texture
 * over itself. Shading seams may go, for most of the savings; splitTornShading cuts them again.
 */
function distantSimplifier(prim: Primitive): typeof MeshoptSimplifier {
    return {
        ...MeshoptSimplifier,
        simplify(indices, positions, stride, target, error, flags = []) {
            // Read the accessors here, after simplifyPrimitive has compacted sparse meshes.
            const attributes = prim
                .listSemantics()
                .filter((semantic) =>
                    /^(NORMAL$|TANGENT$|TEXCOORD_|COLOR_)/.test(semantic),
                )
                .map((semantic) => prim.getAttribute(semantic)!);
            const width = attributes.reduce(
                (sum, attr) => sum + attr.getElementSize(),
                0,
            );
            const count = positions.length / stride;
            const attributeBytes =
                count * width * Float32Array.BYTES_PER_ELEMENT;
            if (
                width === 0 ||
                width > 32 || // Meshoptimizer's attribute component limit
                attributeBytes > MAX_DISTANT_ATTRIBUTE_BYTES
            )
                return MeshoptSimplifier.simplify(
                    indices,
                    positions,
                    stride,
                    target,
                    error,
                    flags,
                );

            const values = new Float32Array(count * width);
            const element: number[] = [];
            let offset = 0;
            for (let i = 0; i < count; i++)
                for (const attr of attributes) {
                    attr.getElement(i, element);
                    for (let j = 0; j < attr.getElementSize(); j++)
                        values[offset++] = element[j];
                }

            return MeshoptSimplifier.simplifyWithAttributes(
                indices,
                positions,
                stride,
                values,
                width,
                // Keep position error dominant at the far-copy viewing distance.
                Array<number>(width).fill(0.1),
                textureSeams(prim, positions, stride),
                target,
                error,
                [...flags, "Permissive"],
            );
        },
    };
}

/**
 * Vertices on a seam of a texture the part draws: at one position with another vertex of
 * different coordinates in a set the material reads
 */
export function textureSeams(
    prim: Primitive,
    positions: Float32Array,
    stride: number,
): Uint8Array | null {
    const material = prim.getMaterial();
    const sets = new Set(
        material
            ? listTextureInfoByMaterial(material).map((info) =>
                  info.getTexCoord(),
              )
            : [],
    );
    const coordinates = [...sets]
        .map((set) => prim.getAttribute(`TEXCOORD_${set}`))
        .filter((attr) => attr !== null);
    if (coordinates.length === 0) return null;
    const remap = MeshoptSimplifier.generatePositionRemap(positions, stride);
    const lock = new Uint8Array(remap.length);
    // Every vertex at each position, so each pair there is compared
    const together = new Map<number, number[]>();
    for (let v = 0; v < remap.length; v++)
        if (remap[v] !== v) {
            const list = together.get(remap[v]);
            if (list) list.push(v);
            else together.set(remap[v], [remap[v], v]);
        }
    const a: number[] = [];
    const b: number[] = [];
    const apart = (v: number, w: number) =>
        coordinates.some((attr) => {
            attr.getElement(v, a);
            attr.getElement(w, b);
            return a.some((value, i) => Math.abs(value - b[i]) > SEAM_GAP);
        });
    for (const list of together.values())
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++)
                if (apart(list[i], list[j]))
                    lock[list[i]] = lock[list[j]] = PROTECT_SEAM;
    return lock;
}

/**
 * After a collapse across a shading seam, triangles of one side use the other side's vertex and
 * normal: a disc's face lit as if it were its rim, dark or torn (#1473). This cuts the seam again
 * where a vertex has triangles facing more than 60° apart: each group of its triangles that face
 * alike gets its own copy of the vertex, lit by the group's average facing. Vertices whose
 * triangles all suit their normal keep it. A smooth tip simplified to a few triangles (a cone's
 * point, a low-poly nose) may come out faceted there. Tangents follow their new normals.
 */
export function splitTornShading(prim: Primitive) {
    const normal = prim.getAttribute("NORMAL");
    const position = prim.getAttribute("POSITION");
    const indices = prim.getIndices();
    if (!normal || !position || !indices) return;
    const triangles = Math.floor(indices.getCount() / 3);
    const faces = new Float64Array(triangles * 3);
    const p = [0, 1, 2].map(() => [0, 0, 0]);
    const n = [0, 0, 0];
    // Most parts' normals face along their winding; some files wind every triangle backward
    let along = 0;
    for (let t = 0; t < triangles; t++) {
        for (let k = 0; k < 3; k++)
            position.getElement(indices.getScalar(t * 3 + k), p[k]);
        const [a, b, c] = p;
        faces[t * 3] =
            (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
        faces[t * 3 + 1] =
            (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        faces[t * 3 + 2] =
            (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        for (let k = 0; k < 3; k++) {
            normal.getElement(indices.getScalar(t * 3 + k), n);
            along +=
                n[0] * faces[t * 3] +
                n[1] * faces[t * 3 + 1] +
                n[2] * faces[t * 3 + 2];
        }
    }
    const side = along < 0 ? -1 : 1;
    const facing = (t: number, m: ArrayLike<number>) => {
        const f = [faces[t * 3], faces[t * 3 + 1], faces[t * 3 + 2]];
        const length = Math.hypot(...f) * Math.hypot(m[0], m[1], m[2]);
        return length === 0
            ? 1
            : (side * (f[0] * m[0] + f[1] * m[1] + f[2] * m[2])) / length;
    };

    // The triangles at each vertex, and whether any faces too far from its normal
    const at = new Map<number, number[]>();
    const torn = new Set<number>();
    for (let t = 0; t < triangles; t++)
        for (let k = 0; k < 3; k++) {
            const v = indices.getScalar(t * 3 + k);
            const list = at.get(v);
            if (list) list.push(t);
            else at.set(v, [t]);
            normal.getElement(v, n);
            if (!(facing(t, n) >= 0.5)) torn.add(v);
        }
    if (torn.size === 0) return;

    // Group each torn vertex's triangles by facing; the first group keeps the vertex
    const copies: { from: number; normal: number[] }[] = [];
    const mended = new Map<number, number[]>();
    const corner = new Map<number, number>(); // triangle * 3 + corner -> new vertex
    const count = normal.getCount();
    for (const v of torn) {
        const groups: { sum: number[]; triangles: number[] }[] = [];
        for (const t of at.get(v)!) {
            const f = [faces[t * 3], faces[t * 3 + 1], faces[t * 3 + 2]];
            // A sliver faces no way: it stays on the vertex, and starts no group
            if (Math.hypot(...f) === 0) continue;
            const group = groups.find(({ sum }) => facing(t, sum) >= 0.5);
            if (group) {
                for (let j = 0; j < 3; j++) group.sum[j] += side * f[j];
                group.triangles.push(t);
            } else groups.push({ sum: f.map((x) => side * x), triangles: [t] });
        }
        groups.forEach(({ sum, triangles: ts }, i) => {
            const length = Math.hypot(...sum);
            normal.getElement(v, n);
            const lit = length === 0 ? [...n] : sum.map((x) => x / length);
            if (i === 0) {
                mended.set(v, lit);
                return;
            }
            const copy = count + copies.length;
            copies.push({ from: v, normal: lit });
            for (const t of ts)
                for (let k = 0; k < 3; k++)
                    if (indices.getScalar(t * 3 + k) === v)
                        corner.set(t * 3 + k, copy);
        });
    }

    copyVertices(
        prim,
        copies.map(({ from }) => from),
        corner,
    );
    const lit = prim.getAttribute("NORMAL")!;
    const tangent = prim.getAttribute("TANGENT");
    const relight = (v: number, value: number[]) => {
        lit.setElement(v, value);
        if (!tangent) return;
        // Square the tangent to its new normal, keeping its handedness
        const [x, y, z, w] = tangent.getElement(v, [0, 0, 0, 0]);
        const along = x * value[0] + y * value[1] + z * value[2];
        const square = [x, y, z].map((c, i) => c - along * value[i]);
        const length = Math.hypot(...square);
        if (length > 1e-6)
            tangent.setElement(v, [...square.map((c) => c / length), w]);
    };
    for (const [v, value] of mended) relight(v, value);
    copies.forEach(({ normal: value }, i) => relight(count + i, value));
}

/**
 * Appends a copy of each vertex in `from` to every attribute and morph target of `prim`, and
 * points the index positions in `corners` at the copies (by their new vertex number)
 */
function copyVertices(
    prim: Primitive,
    from: number[],
    corners: Map<number, number>,
) {
    const indices = prim.getIndices()!;
    const count = prim.getAttribute("POSITION")!.getCount();
    const element: number[] = [];
    const grown = (attr: Accessor) => {
        const array = attr.getArray()!;
        const out = new (array.constructor as new (
            length: number,
        ) => TypedArray)((count + from.length) * attr.getElementSize());
        out.set(array);
        const next = attr.clone().setArray(out);
        from.forEach((v, i) =>
            next.setElement(count + i, attr.getElement(v, element)),
        );
        return next;
    };
    for (const owner of [prim, ...prim.listTargets()])
        for (const semantic of owner.listSemantics()) {
            const attr = owner.getAttribute(semantic)!;
            owner.setAttribute(semantic, grown(attr));
            if (attr.listParents().length === 1) attr.dispose();
        }
    const order = new (count + from.length > 65535 ? Uint32Array : Uint16Array)(
        indices.getCount(),
    );
    for (let i = 0; i < order.length; i++)
        order[i] = corners.get(i) ?? indices.getScalar(i);
    prim.setIndices(indices.clone().setArray(order));
    if (indices.listParents().length === 1) indices.dispose();
}

/**
 * The fewest triangles simplifying leaves a part, so no part disappears (#1169); less when a
 * model has more parts than its copy's target allows this many each
 */
export const PART_TRIANGLE_FLOOR = 12;

/**
 * A finished copy, written so the 3D View can draw it in few draws (#1201). The View merges the
 * parts that share a material and a vertex layout when it loads a model (`mergeByMaterial`),
 * each part placed by its own world matrix, so one material is one draw. That needs attributes
 * written separately (the reader's vertex layout) and copies of one material made one here: the
 * CarConcept's 109 parts drew 218 times a frame with shadows. Run on each finished copy, after
 * simplifying. The cleanup is ours, as the worker can't look for solid-color textures.
 */
async function writeMerged(io: WebIO, doc: Document): Promise<Uint8Array> {
    await doc.transform(
        dedup({ propertyTypes: [PropertyType.MATERIAL] }),
        prune({ keepAttributes: true, keepSolidTextures: true }),
    );
    return io.writeBinary(doc);
}

function stripExtras(doc: Document): void {
    const root = doc.getRoot();
    root.setExtras({});
    for (const list of [
        root.listScenes(),
        root.listNodes(),
        root.listMeshes(),
        root.listMaterials(),
        root.listTextures(),
        root.listAccessors(),
        root.listBuffers(),
    ])
        for (const property of list) property.setExtras({});
    for (const mesh of root.listMeshes())
        for (const prim of mesh.listPrimitives()) prim.setExtras({});
}

/** Each texture longer than `cap` on an edge, with its image and size as they are now. */
function texturesOver(
    doc: Document,
    cap: number,
): Map<Texture, { image: Uint8Array; size: [number, number] }> {
    const out = new Map<
        Texture,
        { image: Uint8Array; size: [number, number] }
    >();
    for (const texture of doc.getRoot().listTextures()) {
        const size = texture.getSize();
        const image = texture.getImage();
        if (size && image && Math.max(size[0], size[1]) > cap)
            out.set(texture, { image, size: [size[0], size[1]] });
    }
    return out;
}

/**
 * The larger textures a Full video export puts on the stored model (#1522): for each texture of
 * the written model that was past the cap, its image before shrinking, at most
 * {@link EXPORT_TEXTURE_CAP} on an edge, as the part `export-image-<its image index in the GLB>`
 * (glTF-transform writes `json.images` in `listTextures()` order).
 */
async function exportTextureParts(
    doc: Document,
    larger: ReadonlyMap<Texture, { image: Uint8Array; size: [number, number] }>,
    images: ImageCodec,
): Promise<Record<ExportTextureRole, Uint8Array>> {
    const parts: Record<ExportTextureRole, Uint8Array> = {};
    for (const [index, texture] of doc.getRoot().listTextures().entries()) {
        const before = larger.get(texture);
        if (!before) continue;
        const [w, h] = before.size;
        const k = Math.min(1, EXPORT_TEXTURE_CAP / Math.max(w, h));
        parts[exportTextureRole(index)] =
            k < 1
                ? await images.resize(
                      before.image,
                      texture.getMimeType(),
                      Math.max(1, Math.round(w * k)),
                      Math.max(1, Math.round(h * k)),
                  )
                : before.image;
    }
    return parts;
}

/** Shares identical data and drops what nothing uses, after textures are sized. */
async function tidy(doc: Document): Promise<void> {
    await doc.transform(
        dedup({
            propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE],
        }),
        // Solid-color textures stay: finding them needs ndarray-pixels, which the worker
        // leaves out (it calls Function() as it loads)
        prune({ keepAttributes: true, keepSolidTextures: true }),
    );
}

/** Shrinks every texture longer than `cap` on an edge, keeping its format and aspect. */
async function shrinkTextures(
    doc: Document,
    cap: number,
    images: ImageCodec,
    report: ModelImportReport | null,
): Promise<void> {
    const shrunk: Extract<Fix, { code: "texturesShrunk" }>["textures"] = [];
    for (const [index, texture] of doc.getRoot().listTextures().entries()) {
        const size = texture.getSize();
        const image = texture.getImage();
        if (!size || !image || Math.max(size[0], size[1]) <= cap) continue;
        const k = cap / Math.max(size[0], size[1]);
        const to: [number, number] = [
            Math.max(1, Math.round(size[0] * k)),
            Math.max(1, Math.round(size[1] * k)),
        ];
        texture.setImage(
            await images.resize(image, texture.getMimeType(), to[0], to[1]),
        );
        shrunk.push({
            name: textureName(texture, index),
            from: [size[0], size[1]],
            to,
        });
    }
    if (shrunk.length && report)
        report.fixedForYou.push({
            code: "texturesShrunk",
            cap,
            textures: shrunk,
        });
}

const textureName = (texture: Texture, index: number) =>
    texture.getName() || texture.getURI() || `texture ${index + 1}`;

/**
 * The distant version: simplified as far as keeps its shape, with small textures. It may keep
 * more than its target: a far copy that caves in looks broken from the stands (#1180).
 */
async function makeDistant(
    io: WebIO,
    doc: Document,
    images: ImageCodec,
): Promise<{ bytes: Uint8Array; triangles: number }> {
    const distant = cloneDocument(doc);
    const scene = sceneOf(distant);
    const triangles = sceneTriangles(scene);
    if (triangles >= DISTANT_SIMPLIFY_FROM) {
        // Baked occlusion usually has its own unwrap, cut into many islands: keeping its seams
        // would keep most of the triangles, and crossing them smears other islands' shadow
        // over a part (#1473). From this far it is a faint darkening, so the far copy goes without
        for (const material of distant.getRoot().listMaterials())
            material.setOcclusionTexture(null);
        const target = Math.max(
            DISTANT_SIMPLIFY_FROM / 4,
            Math.min(
                DISTANT_TRIANGLE_CAP,
                Math.floor(triangles * DISTANT_TRIANGLE_RATIO),
            ),
        );
        await simplifyTo(distant, scene, target, DISTANT_SIMPLIFY_ERRORS, true);
    }
    await shrinkTextures(distant, DISTANT_TEXTURE_CAP, images, null);
    return {
        bytes: await writeMerged(io, distant),
        triangles: sceneTriangles(scene),
    };
}

// ------------------------------------------------------------------ 2D and thumbnail

/**
 * What 2D needs, from `doc` (the Light copy above Light); the size from `sizeOf`, the stored
 * model, which simplifying may have trimmed a hair.
 */
async function derive(doc: Document, images: ImageCodec, sizeOf: Document) {
    const scene = sceneOf(doc);
    const { min, max } = getBounds(sceneOf(sizeOf));
    const triangles = worldTriangles(scene);
    const top = topAt(triangles, 0, 0);
    const colors = new Map<Material | null, [number, number, number]>();
    for (const { material } of triangles)
        if (!colors.has(material))
            colors.set(material, await materialColor(material, images));
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    return {
        sizeM: {
            width: round(max[0] - min[0]),
            height: round(max[1] - min[1]),
            depth: round(max[2] - min[2]),
        },
        plan: planFromAbove(
            triangles.map((t) => t.positions),
            { slivers: true },
        ),
        stand:
            top === null
                ? null
                : { atM: [0, 0] as [number, number], topM: round(top) },
        thumbnail: await renderThumbnail(
            triangles.map((t) => ({
                positions: t.positions,
                color: colors.get(t.material)!,
            })),
        ),
    };
}

/** A material's average color as drawn, sRGB 0 to 1: its base color times its texture's average. */
async function materialColor(
    material: Material | null,
    images: ImageCodec,
): Promise<[number, number, number]> {
    if (!material) return [0.8, 0.8, 0.8];
    const factor = material.getBaseColorFactor();
    let tint = [1, 1, 1];
    const texture = material.getBaseColorTexture();
    const image = texture?.getImage();
    if (texture && image) {
        try {
            const [r, g, b] = await images.averageColor(
                image,
                texture.getMimeType(),
            );
            tint = [r, g, b].map(toLinear);
        } catch {
            // A texture the codec can't read only loses its tint
        }
    }
    return [0, 1, 2].map((i) => toSrgb(factor[i] * tint[i])) as [
        number,
        number,
        number,
    ];
}

const toLinear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toSrgb = (c: number) =>
    c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

function stringList(v: unknown): string[] {
    return Array.isArray(v)
        ? v.filter((e): e is string => typeof e === "string")
        : [];
}
