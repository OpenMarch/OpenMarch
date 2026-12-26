/**
 * The 3D View's marchers drawn with the instanced renderer (ADR 0010 D-7,
 * performer-behavior.md section 8.3): one `InstancedMesh` per (body type,
 * `bodyKey`), skinned from the composer's texture, which composes each
 * performer's channels once a frame from the per-channel bake.
 *
 * - `high` quality draws the seven v4u bodies; `low` draws om-pose's block
 *   bodies (264 triangles against 1,796), which play the same clips.
 * - The shakos' plumes are one more `InstancedMesh` (`plumeSet.ts`), feather
 *   cards at `high` and one lumpy solid at `low`; the bodies leave their own
 *   plume out.
 * - A look that carries an instrument gets a second `InstancedMesh` over
 *   the same instances: the horn, posed by the look's hold, in a smooth
 *   metallic material (docs/3d/instruments.md §4). A slot whose Equipment
 *   cues change what it holds gets each piece, and draws the one in hand
 *   (`setHeld`).
 * - Built once per marcher set, look set, bake and quality; per frame the
 *   caller writes positions and the count clock, then `compose`s.
 * - Dispose with {@link MarcherBodies.dispose}: the instanced geometries
 *   share the bodies' vertex buffers, so they go through
 *   `disposeInstancedGeometry`, never `geometry.dispose()`.
 */
import * as THREE from "three";
import {
    blockGeometry,
    disposeInstancedGeometry,
    writeMatrix,
} from "@/view3d/render/instanced-marchers.js";
import {
    bakeChannels,
    type ChannelBake,
    type ChannelBakeOptions,
    type HornRowSpec,
} from "@/view3d/render/channelBake";
import {
    Composer,
    composedGeometry,
    composedSkinning,
    writeInstance,
} from "@/view3d/render/composer";
import type { ChannelPlay, FeetPlay } from "@/view3d/render/channelState";
import { createUniformMaterial } from "@/view3d/render/uniform-shader.js";
import { withFlats } from "@/view3d/render/uniform-flats.js";
import type {
    FlatsLayout,
    FlatsArtworkKey,
} from "@/view3d/core/marchers/uniformArtwork";
import type { FlatsAtlas } from "./flatsAtlas";
import {
    bodyKey,
    PART,
    partVisible,
    type BodyType,
    type PerformerBody,
    type UniformLook,
} from "@/view3d/core/marchers/looks";
import type { BlobLight } from "@/view3d/core/environment";
import { BlobShadows } from "./blobShadows";
import { STAND_Y } from "../performerData";
import { PIT_PLAYING, holdId } from "@/view3d/core/instruments/holds";
import { pitMallets, pitSticks } from "@/view3d/core/pit/handGear";
import type { PitGear } from "@/view3d/core/pit/catalog";
import type { Piece } from "@/view3d/core/instruments/mesh";
import {
    hairColor,
    hairPieces,
    hairStyleFor,
    wearsHair,
    type HairStyle,
} from "@/view3d/core/marchers/hair";
import type { LoadedBody } from "./marcherAssets";
import {
    bodyFrames,
    instrumentMaterial,
    piecesGeometry,
} from "./instrumentGeometry";
import { poseArms } from "./armPose";
import { SelectionOutline } from "./selectionOutline";
import { WornSet, hairMaterial } from "./wornSet";
import { HornSet, heldLooks } from "./hornSet";
import { SilkSet, silkMaterial, type SilkMotionFrame } from "./silkSet";
import { NO_FLAG_TILES, type FlagTiles } from "./flagDesigns";
import {
    PlumeSet,
    plumeMaterial,
    plumeSocket,
    type PlumeSocket,
    type PlumeWearer,
} from "./plumeSet";
import { mirrorClip, mirrorName } from "./mirrorClip";
import { plainRow } from "@/view3d/core/marchers/planner";
import {
    platformClip,
    platformRig,
    platformWeight,
    type PlatformRig,
} from "./platformClip";

/** Where pieces built in the body's frame ride (`bodyFrames`). */
type BodyFrames = ReturnType<typeof bodyFrames>;

/** The neck and head bones, as the bake names them (`HEAD_BONES` in `composeMath.ts`). */
const NECK_BONE = "DEF-spine004";
const HEAD_BONE = "DEF-spine006";
/**
 * Between the eyes, just inside the face, on the om-pose bodies at rest
 * (class 1.00, m): the eye geometry (part 6) spans y 1.659 to 1.697 and its
 * front is at z 0.084; the face's front is at z 0.095. The same on every
 * body type. Inside the head, whose faces point outward, nothing of the head
 * is drawn from here.
 */
export const EYE_AT_REST: readonly [number, number, number] = [0, 1.678, 0.06];

/**
 * The head's base at bind, metres: the head bone's origin in `skeleton`, or
 * null when it has no head bone. A head drawn without itself folds to here.
 */
export function headBase(
    skeleton: THREE.Skeleton,
): [number, number, number] | null {
    return boneBase(skeleton, HEAD_BONE);
}

/** Bone `name`'s origin at bind in `skeleton` (dots dropped from names), metres, or null. */
function boneBase(
    skeleton: THREE.Skeleton,
    name: string,
): [number, number, number] | null {
    const i = skeleton.bones.findIndex(
        (b) => b.name.replace(/\./g, "") === name,
    );
    if (i < 0) return null;
    const at = new THREE.Vector3().setFromMatrixPosition(
        skeleton.boneInverses[i].clone().invert(),
    );
    return [at.x, at.y, at.z];
}

/** The uniform shader's glove line (`render/uniform-shader.js`). */
export const GLOVE_LINE = "if (part == 5) return uGloves;";
/** The per-instance skin tone, as `composedSkinning` declares it. */
const BARE_HAND_LINE = "if (part == 5) return vSkinTone;";

/**
 * Patches a material from `composedSkinning` so its hands (the gloves part)
 * show each instance's skin tone instead of the glove color: a look without
 * gloves. Call it after `composedSkinning`, which declares `vSkinTone`.
 */
export function bareHands(material: THREE.Material): THREE.Material {
    const base = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
        base.call(material, shader, renderer);
        if (!shader.fragmentShader.includes(GLOVE_LINE))
            console.warn(
                "bareHands: uniform shader's glove line not found; the hands keep the glove color",
            );
        shader.fragmentShader = shader.fragmentShader.replace(
            GLOVE_LINE,
            BARE_HAND_LINE,
        );
    };
    material.customProgramCacheKey = () => key + "|bare-hands";
    return material;
}

/**
 * The source's triangles that a look shows: parts the look doesn't wear
 * (other instruments, the aussie hat, the cape, the shako on guard) are
 * left out of the draw instead of skinned and then discarded. Every v4u
 * triangle belongs to one part, so this draws exactly what the shader would.
 * Parts in `drop` are left out too: ones another mesh draws instead.
 */
export function visibleIndex(
    source: THREE.BufferGeometry,
    look: UniformLook,
    drop: readonly number[] = [],
): THREE.BufferAttribute | null {
    const index = source.index;
    const part = source.getAttribute("_part");
    if (!index || !part) return null;
    const keep: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
        const a = index.getX(t);
        const p = Math.round(part.getX(a));
        if (partVisible(look, p) && !drop.includes(p))
            keep.push(a, index.getX(t + 1), index.getX(t + 2));
    }
    if (keep.length === index.count) return null;
    return new THREE.BufferAttribute(
        index.count > 65535 || source.attributes.position.count > 65535
            ? new Uint32Array(keep)
            : new Uint16Array(keep),
        1,
    );
}

/**
 * `disposeInstancedGeometry` for a geometry with its own index: frees the
 * per-instance buffers and that index, never the body's shared buffers.
 */
function disposeMarcherGeometry(
    g: THREE.BufferGeometry,
    own: "shared" | "index",
) {
    if (own === "shared") {
        disposeInstancedGeometry(g);
        return;
    }
    for (const k of Object.keys(g.attributes))
        if (
            !(g.attributes[k] as THREE.InstancedBufferAttribute)
                .isInstancedBufferAttribute
        )
            g.deleteAttribute(k);
    g.dispose();
}

/** One marcher's instance: which body it wears and in which uniform. */
export interface MarcherSlotLook {
    body: PerformerBody;
    uniform: UniformLook;
    /**
     * sRGB: a carried flag's silk, plain, from a Silk cue (props-spec.md
     * section 6). Without one the silk takes the uniform's carry: a show
     * flag's design, else its preset's color and silk pattern.
     */
    silkColor?: number;
    /**
     * Every look the slot's hands take over the show, when Equipment cues
     * change what it holds (ADR 0015 D-6): the same uniform carrying each
     * piece (or nothing), the first being `uniform`. Each piece gets its
     * instrument and silks; {@link MarcherBodies.setHeld} picks the one
     * drawn. Without it the slot holds `uniform`'s carry all show.
     */
    held?: readonly UniformLook[];
}

export type MarcherQuality = "low" | "high";

/** What a body type's flats art needs: its atlas, its lookup table and the shared layout. */
export interface FlatsResource {
    atlas: FlatsAtlas;
    lut: THREE.Texture;
    layout: FlatsLayout;
}
/** Flats art by {@link flatsResourceKey}. */
export type FlatsResources = ReadonlyMap<string, FlatsResource>;
export const flatsResourceKey = (id: FlatsArtworkKey, body: BodyType) =>
    `${id}|${body}`;
/**
 * The body type whose table and atlas a marcher's flats use: its own at
 * `high`; at `low` every marcher wears the block body, measured as the
 * median's.
 */
export function flatsBody(type: BodyType, quality: MarcherQuality): BodyType {
    return quality === "low" ? "neutral-average" : type;
}

interface MeshEntry {
    mesh: THREE.InstancedMesh;
    /** Slot index per instance. */
    slots: number[];
    /** What the body geometry owns: nothing (shared buffers) or its own part-filtered index. */
    own: "shared" | "index";
}

/** The hold id of a slot that carries nothing: its clips bake unposed. */
export const NO_HOLD = "none";

/** The hold a look plays: `<family>:<state>`, or NO_HOLD when it carries nothing. */
export function slotHoldId(look: UniformLook): string {
    const c = look.options.carry;
    return c ? holdId(c.family, look.options.hold) : NO_HOLD;
}

/** Which foot the band steps off on. "right" plays every clip mirrored. */
export type StepOffFoot = "left" | "right";

/** Whether row `name` bakes mirrored, and the row it mirrors. */
function mirrored(name: string, foot: StepOffFoot) {
    const { row, mirrored: rightFootRow } = plainRow(name);
    return { row, mirror: rightFootRow !== (foot === "right") };
}

/**
 * The clips to load for `names`: each mirrored row's partner too. A row
 * is mirrored when a right-foot move plays it (`mirrorRow`), or for every
 * row when the whole bake is on the right foot.
 */
export function clipsToLoad(
    names: readonly string[],
    foot: StepOffFoot,
): string[] {
    const out = new Set(names);
    for (const n of names) {
        const { row, mirror } = mirrored(n, foot);
        if (mirror) out.add(mirrorName(row));
    }
    return [...out];
}

/**
 * The clip a row bakes from: a mirrored row (a right-foot move's, or any
 * row on a right-foot bake) is the mirror of its partner (`mirrorName`), so
 * slides and built turns keep their travel direction while the feet swap;
 * then backward marching and closes go up on the platform of the foot
 * (`platformClip.ts`).
 */
export function clipForBake(
    name: string,
    clips: Record<string, THREE.AnimationClip>,
    foot: StepOffFoot,
    rig: PlatformRig,
): THREE.AnimationClip {
    const { row, mirror } = mirrored(name, foot);
    let clip = clips[name] ?? clips[row];
    if (mirror) {
        const partner = mirrorName(row);
        const source = clips[partner];
        if (!source)
            throw new Error(
                `3D View: clip ${partner} isn't loaded to mirror as ${name}`,
            );
        clip = mirrorClip(source, name);
    }
    const weight = platformWeight(name);
    return weight ? platformClip(clip, rig, weight) : clip;
}

/**
 * Every v4u body shares one skeleton, so any of them bakes for all. The
 * Feet rows are the clips, each from `clipForBake`; the Horn/Equipment rows
 * are `horn` (holds and transitions, `hornRows.ts`). Rows add up across the
 * channels: a clip bakes once whatever the marchers carry.
 */
export function bakeForBodies(
    bodies: ReadonlyMap<BodyType, LoadedBody>,
    clips: Record<string, THREE.AnimationClip>,
    foot: StepOffFoot = "left",
    horn: readonly HornRowSpec[] = [],
    /** When given, only these Feet rows are baked: the ones marchers play. */
    only?: ReadonlySet<string>,
    /** The device's limits and what the CPU keeps (`bakeChannels`). */
    opts: ChannelBakeOptions = {},
): ChannelBake {
    const first = bodies.values().next().value;
    if (!first) throw new Error("3D View: no bodies to bake on");
    const rig = platformRig(first.mesh.skeleton);
    const feet: Record<string, THREE.AnimationClip> = {};
    for (const name of Object.keys(clips)) {
        if (only && !only.has(name)) continue;
        feet[name] = clipForBake(name, clips, foot, rig);
    }
    return bakeChannels(first.scene, { feet, horn }, opts);
}

export class MarcherBodies {
    readonly group = new THREE.Group();
    readonly bake: ChannelBake;
    /** Composes every slot's channels each frame; bodies and instruments skin from it. */
    readonly composer: Composer;
    private readonly entries: MeshEntry[] = [];
    private readonly materials: THREE.Material[] = [];
    /** The instruments, one group per look, near and far detail (`hornSet.ts`). */
    private readonly horns: HornSet | null;
    /** The flags' silks, one cloth mesh per tier (`silkSet.ts`). */
    private readonly silks: SilkSet | null;
    /** The shakos' plumes, one mesh for the band (`plumeSet.ts`). */
    private readonly plumes: PlumeSet | null = null;
    /** The pit's mallets and sticks, in the hands of the slots playing what they play (`setPlaying`, `setGear`). */
    private readonly mallets: WornSet;
    private readonly sticks: WornSet;
    /** Short hair on the bare heads, one set per style, at high quality (`core/marchers/hair.ts`). */
    private readonly hair: WornSet[];
    /** Per slot: 1 while it holds the pit's playing pose (`setPlaying`). */
    private readonly playingOf: Uint8Array;
    /** Per slot: what its hands hold at the instrument it stands at (`setGear`): 0 nothing, 1 mallets, 2 sticks. */
    private readonly gearOf: Uint8Array;
    /** Per slot, this frame: whether it draws mallets, and sticks. */
    private readonly malletsShown: Uint8Array;
    private readonly sticksShown: Uint8Array;
    private readonly blockSource: THREE.BufferGeometry | null = null;
    /** The outline round the selected performers (`selectionOutline.ts`, `setOutlined`). */
    private readonly outline: SelectionOutline;
    /** Blob shadows at the feet (`blobShadows.ts`). */
    private readonly contact: BlobShadows;
    /** Mesh entry and instance index per slot. */
    private readonly meshOf: Int32Array;
    private readonly instanceOf: Int32Array;
    private readonly scaleOf: Float32Array;
    /** Each slot's head turn from its chest, as last set (`setHeadYaw`). */
    private readonly headYawOf: Float32Array;
    /** The hold id each slot plays (`slotHoldId`). */
    private readonly holdIds: string[];
    /** Per slot: which of its held looks draws (`heldLooks`). */
    private readonly heldOf: Uint8Array;
    /** The count clock of the last `writeFrame`. */
    private count = 0;
    private headIndex: number | null = null;
    /** The head bone's index in the composed bones, or -1. */
    private get headBone(): number {
        return (this.headIndex ??= this.bake.boneNames.indexOf(HEAD_BONE));
    }
    private eyeScratch: Float32Array | null = null;
    /** The head's base at bind (`headBase`), for `setHeadless`. */
    private readonly headAt: [number, number, number] | null;

    constructor(
        bodies: ReadonlyMap<BodyType, LoadedBody>,
        bake: ChannelBake,
        looks: readonly MarcherSlotLook[],
        quality: MarcherQuality,
        /** Flats art for the looks that wear it; without an entry they show their palette. */
        flats: FlatsResources = new Map(),
        /** Each show flag design's tile in the flags' texture (`flagDesigns.ts`) */
        flagTiles: FlagTiles = NO_FLAG_TILES,
    ) {
        this.bake = bake;
        const anyBody = bodies.values().next().value!;
        this.headAt = headBase(anyBody.mesh.skeleton);
        this.composer = new Composer(
            bake,
            looks.length,
            boneBase(anyBody.mesh.skeleton, NECK_BONE),
        );
        const firstRow = this.firstRow();
        for (let i = 0; i < looks.length; i++)
            this.composer.writeFeet(i, { row: firstRow });
        this.group.name = "view3d-marchers";
        this.meshOf = new Int32Array(looks.length).fill(-1);
        this.instanceOf = new Int32Array(looks.length);
        this.scaleOf = new Float32Array(looks.length);
        this.headYawOf = new Float32Array(looks.length);
        this.holdIds = looks.map((l) => slotHoldId(l.uniform));
        this.heldOf = new Uint8Array(looks.length);

        this.contact = new BlobShadows(looks.length);
        this.group.add(this.contact.mesh);

        if (quality === "low")
            this.blockSource = blockGeometry(THREE, anyBody.mesh.skeleton);
        // Group the slots by mesh: (body type, body look) at high, body look
        // at low. Looks that differ only in what they carry share a mesh.
        const groups = new Map<
            string,
            { type: BodyType; look: UniformLook; slots: number[] }
        >();
        looks.forEach((l, i) => {
            const u = bodyKey(l.uniform);
            const key = quality === "low" ? u : `${l.body.bodyType}|${u}`;
            let g = groups.get(key);
            if (!g) {
                g = { type: l.body.bodyType, look: l.uniform, slots: [] };
                groups.set(key, g);
            }
            g.slots.push(i);
            this.scaleOf[i] = l.body.heightClass;
        });
        const materialByLook = new Map<string, THREE.Material>();
        // The sun's shadow pass skins the bodies from the same bake, so a
        // shadow shows the pose, not the rest pose. One material for all.
        const depth = composedSkinning(
            new THREE.MeshDepthMaterial(),
            this.composer,
        );
        this.materials.push(depth);
        for (const g of groups.values()) {
            // flats art is per body type (its table and graded atlas)
            const artwork = g.look.options.artwork;
            const art = artwork
                ? flats.get(
                      flatsResourceKey(artwork, flatsBody(g.type, quality)),
                  )
                : undefined;
            const u = art ? `${bodyKey(g.look)}|${g.type}` : bodyKey(g.look);
            let material = materialByLook.get(u);
            if (!material) {
                const base = createUniformMaterial(THREE, {
                    style: g.look.style,
                    colors: g.look.colors,
                    options: g.look.options,
                });
                material = composedSkinning(
                    art
                        ? withFlats(THREE, base, {
                              layout: art.layout,
                              body: flatsBody(g.type, quality),
                              lut: art.lut,
                              atlas: art.atlas.texture,
                              atlasRect: art.atlas.rect,
                          })
                        : base,
                    this.composer,
                );
                if (!g.look.options.gloves) bareHands(material);
                materialByLook.set(u, material);
                this.materials.push(material);
            }
            const { mesh, own } = this.buildMesh(bodies, material, g);
            mesh.customDepthMaterial = depth;
            mesh.castShadow = quality === "high";
            const entry = this.entries.length;
            g.slots.forEach((slot, k) => {
                this.meshOf[slot] = entry;
                this.instanceOf[slot] = k;
                writeInstance(mesh, k, slot, looks[slot].body.skinTone);
            });
            this.entries.push({ mesh, slots: g.slots, own });
            this.group.add(mesh);
        }
        this.plumes = this.buildPlumes(bodies, looks, quality);
        [this.horns, this.silks] = this.buildCarried(
            bodies,
            looks,
            quality,
            flagTiles,
        );
        this.playingOf = new Uint8Array(looks.length);
        this.gearOf = new Uint8Array(looks.length);
        this.malletsShown = new Uint8Array(looks.length);
        this.sticksShown = new Uint8Array(looks.length);
        // pieces built in the body's frame at the playing pose: the mallets in its hands, hair at bind
        const skeleton = anyBody.mesh.skeleton;
        const onBody = bodyFrames(skeleton, poseArms(skeleton, PIT_PLAYING));
        [this.mallets, this.sticks] = this.buildGear(onBody, looks.length);
        this.hair = quality === "high" ? this.buildHair(onBody, looks) : [];
        this.outline = this.buildOutline(looks.length, quality);
    }

    /** The outline round the selected performers, with all they wear and carry. */
    private buildOutline(
        count: number,
        quality: MarcherQuality,
    ): SelectionOutline {
        const skinned = [
            ...this.entries,
            ...this.hair,
            this.mallets,
            this.sticks,
        ].map((part) => part.mesh);
        const parts = [
            {
                meshes: [...skinned, ...(this.horns?.meshes ?? [])],
                material: composedSkinning(
                    new THREE.MeshDepthMaterial(),
                    this.composer,
                ) as THREE.Material,
            },
        ];
        if (this.plumes)
            parts.push({
                meshes: [this.plumes.mesh],
                material: plumeMaterial(this.composer, quality),
            });
        if (this.silks)
            parts.push({
                meshes: this.silks.meshes,
                material: silkMaterial(this.composer),
            });
        const outline = new SelectionOutline(count, parts);
        this.group.add(outline.mesh);
        return outline;
    }

    /** The mallets and the sticks, one per hand, for any slot that may play: drawn only while it does. */
    private buildGear(onBody: BodyFrames, count: number): [WornSet, WornSet] {
        const material = instrumentMaterial(this.composer);
        this.materials.push(material);
        const slots = Array.from({ length: count }, (_, i) => i);
        const set = (pieces: Piece[], name: string) => {
            const source = piecesGeometry(pieces, onBody);
            const worn = new WornSet(source, slots, material, name);
            this.group.add(worn.mesh);
            return worn;
        };
        return [
            set(pitMallets(), "view3d-mallets"),
            set(pitSticks(), "view3d-sticks"),
        ];
    }

    /**
     * Short hair on every slot whose look wears no hat (`wearsHair`), each
     * in its own style and color: one set per style worn. Not on the block
     * bodies, whose head is a box.
     */
    private buildHair(
        onBody: BodyFrames,
        looks: readonly MarcherSlotLook[],
    ): WornSet[] {
        const byStyle = new Map<
            HairStyle,
            { slots: number[]; colors: number[] }
        >();
        looks.forEach((l, slot) => {
            if (!wearsHair(l.uniform)) return;
            const style = hairStyleFor(slot);
            let worn = byStyle.get(style);
            if (!worn) byStyle.set(style, (worn = { slots: [], colors: [] }));
            worn.slots.push(slot);
            worn.colors.push(hairColor(l.body.skinTone, slot));
        });
        if (byStyle.size === 0) return [];
        const material = hairMaterial(this.composer);
        this.materials.push(material);
        return [...byStyle].map(([style, { slots, colors }]) => {
            const source = piecesGeometry(hairPieces(style), onBody);
            const set = new WornSet(
                source,
                slots,
                material,
                `view3d-hair-${style}`,
                colors,
            );
            this.group.add(set.mesh);
            return set;
        });
    }

    /**
     * The instruments and the flags' silks of every piece the looks hold,
     * added to the group; null for each when nobody holds one.
     */
    private buildCarried(
        bodies: ReadonlyMap<BodyType, LoadedBody>,
        looks: readonly MarcherSlotLook[],
        quality: MarcherQuality,
        flagTiles: FlagTiles,
    ): [HornSet | null, SilkSet | null] {
        if (!looks.some((l) => heldLooks(l).some((u) => u.options.carry)))
            return [null, null];
        // in `materials` so dispose frees it
        const material = instrumentMaterial(this.composer);
        this.materials.push(material);
        const horns = new HornSet(bodies, looks, quality, material);
        for (const m of horns.meshes) this.group.add(m);
        const skeleton = bodies.values().next().value!.mesh.skeleton;
        const cloth = silkMaterial(this.composer);
        const silks = new SilkSet(skeleton, looks, quality, cloth, flagTiles);
        if (silks.count === 0) {
            cloth.dispose();
            return [horns, null];
        }
        this.materials.push(cloth);
        for (const m of silks.meshes) this.group.add(m);
        return [horns, silks];
    }

    /**
     * The plumes of every slot whose look wears a shako, each standing where
     * its body's own plume did, added to the group. Null when nobody wears one.
     */
    private buildPlumes(
        bodies: ReadonlyMap<BodyType, LoadedBody>,
        looks: readonly MarcherSlotLook[],
        quality: MarcherQuality,
    ): PlumeSet | null {
        const sockets = new Map<BodyType | "block", PlumeSocket | null>();
        const socketOf = (type: BodyType) => {
            const key = this.blockSource ? "block" : type;
            if (!sockets.has(key))
                sockets.set(
                    key,
                    plumeSocket(
                        this.blockSource ?? bodies.get(type)!.mesh.geometry,
                    ),
                );
            return sockets.get(key)!;
        };
        const wearers: PlumeWearer[] = [];
        looks.forEach((l, slot) => {
            if (!partVisible(l.uniform, PART.plume)) return;
            const socket = socketOf(l.body.bodyType);
            if (socket)
                wearers.push({ slot, socket, color: l.uniform.colors.plume });
        });
        if (wearers.length === 0) return null;
        const material = plumeMaterial(this.composer, quality);
        // in `materials` so dispose frees it
        this.materials.push(material);
        const plumes = new PlumeSet(wearers, quality, material);
        this.group.add(plumes.mesh);
        return plumes;
    }

    /** One InstancedMesh for a group of slots sharing a body and a look. */
    private buildMesh(
        bodies: ReadonlyMap<BodyType, LoadedBody>,
        material: THREE.Material,
        g: { type: BodyType; look: UniformLook; slots: number[] },
    ) {
        const source = this.blockSource ?? bodies.get(g.type)!.mesh.geometry;
        // the plume is drawn by `plumeSet.ts`, so the body leaves its own out
        const filtered = visibleIndex(source, g.look, [PART.plume]);
        const own: MeshEntry["own"] = filtered ? "index" : "shared";
        const geometry = composedGeometry(source, g.slots.length);
        if (filtered) geometry.setIndex(filtered);
        const mesh = new THREE.InstancedMesh(
            geometry,
            material,
            g.slots.length,
        );
        mesh.name = `view3d-marchers-${g.type}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // The bounds are computed once and don't follow the instances.
        mesh.frustumCulled = false;
        // The constructor gives it a skinned depth material and casts at high
        // quality. It receives none: a body is a few texels wide in the sun's
        // map, so it would only shade itself with noise.
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        return { mesh, own };
    }

    /** The hold id slot `slot` plays, or `NO_HOLD` when it has none. */
    holdOf(slot: number): string {
        return this.holdIds[slot] ?? NO_HOLD;
    }

    private firstRow() {
        const row = Object.values(this.bake.rows).find(
            (r) => r.channel === "feet",
        );
        if (!row) throw new Error("3D View: no Feet rows in the bake");
        return row;
    }

    /** Draw calls this set issues per frame: a body mesh per group, plus the plumes, hair, mallets in use, instruments and silks. */
    get drawCalls(): number {
        return (
            this.entries.length +
            (this.plumes?.drawCalls ?? 0) +
            this.hair.length +
            (this.mallets.mesh.count > 0 ? 1 : 0) +
            (this.sticks.mesh.count > 0 ? 1 : 0) +
            (this.horns?.drawCalls ?? 0) +
            (this.silks?.drawCalls ?? 0)
        );
    }

    /** The slots that carry a silk: the ones `writeFrame`'s silk motion needs. */
    get silkSlots(): readonly number[] {
        return this.silks?.slots ?? [];
    }

    /** Sets what slot `slot`'s Feet play; call when its clip changes. */
    setClip(slot: number, clip: FeetPlay): void {
        this.composer.writeFeet(slot, clip);
    }

    /** Whether slot `slot` holds the pit's playing pose now: its hands hold what its instrument is played with (`setGear`). */
    setPlaying(slot: number, playing: boolean): void {
        this.playingOf[slot] = playing ? 1 : 0;
    }

    /**
     * What each slot's hands would hold at the instrument it stands at:
     * `players[slot]`, from `assignPlayers`, indexes `spots` (−1 none).
     */
    setGear(spots: readonly { gear: PitGear }[], players: Int32Array): void {
        for (let i = 0; i < this.gearOf.length; i++) {
            const gear = players[i] >= 0 ? spots[players[i]]?.gear : null;
            this.gearOf[i] = gear === "mallets" ? 1 : gear === "sticks" ? 2 : 0;
        }
    }

    /** Sets what slot `slot`'s Horn/Equipment channel plays; null follows the Feet. */
    setHorn(slot: number, play: ChannelPlay | null): void {
        this.composer.writeChannel(slot, "horn", play);
    }

    /** Turns slot `slot`'s head from its chest by `yaw` radians (`eyesFrontYaw`); 0 for none. */
    setHeadYaw(slot: number, yaw: number): void {
        // a body whose head can't turn looks where its chest does, camera too
        if (!this.composer.turnsHeads) return;
        this.headYawOf[slot] = yaw;
        this.composer.writeHeadYaw(slot, yaw);
    }

    /**
     * Moves slot `slot`'s chest and everything on it (arms, head, instrument)
     * by `x`, `y`, `z` metres in its own space, over the legs: a drummer's
     * glide (`upperBodySway.ts`). 0, 0, 0 for none.
     */
    setUpperShift(slot: number, x: number, y: number, z: number): void {
        this.composer.writeUpperShift(slot, x, y, z);
    }

    /** How far slot `slot`'s head is turned from its chest (radians, `setHeadYaw`). */
    headYaw(slot: number): number {
        return this.headYawOf[slot] ?? 0;
    }

    /**
     * Sets which of slot `slot`'s held looks (`heldLooks`) draws its
     * instrument and silks, from the next `writeFrame`; 0 is its own.
     */
    setHeld(slot: number, held: number): void {
        this.heldOf[slot] = held;
    }

    /** Where the light that the feet's blob shadows fall from comes from; applies from the next `writeFrame`. */
    setBlobLight(light: BlobLight): void {
        this.contact.setLight(light);
    }

    /** Composes this frame's bones (after `setClip`, `setHorn` and `writeFrame`). */
    compose(gl: THREE.WebGLRenderer, force = false): void {
        this.composer.update(gl, this.count, force);
    }

    /**
     * Draws slot `slot` without its head, hat and plume, for a camera
     * looking out of their eyes; null draws every head. Their arms, body
     * and instrument still draw.
     */
    setHeadless(slot: number | null): void {
        const head = this.headBone;
        if (head < 0 || !this.headAt) return;
        this.composer.setHeadless(slot, head, this.headAt);
    }

    /** Outlines the slots `marked` is 1 for, standing at (x, z), `lift` up; null outlines nobody. */
    setOutlined(
        marked: Uint8Array | null,
        xz: Float32Array,
        lift: Float32Array | null,
    ): void {
        this.outline.mark(marked, xz, lift);
    }

    /**
     * Where slot `slot`'s eyes are as last drawn, in world meters, into
     * `out`: the eye point of the body at rest (`EYE_AT_REST`) carried by the
     * head bone's composed matrix at the last `writeFrame`'s count, then
     * placed like the body at (x, z) facing `heading`, `lift` up. False when
     * the bake has no head bone.
     */
    eyeInto(
        slot: number,
        x: number,
        z: number,
        heading: number,
        lift: number,
        out: [number, number, number],
    ): boolean {
        const head = this.headBone;
        if (head < 0) return false;
        const m = (this.eyeScratch ??= new Float32Array(this.bake.bones * 16));
        // the head alone: what a bake keeping an excerpt can compose
        this.composer.composeSlotCpu(slot, this.count, m, [head]);
        const o = head * 16;
        const [ex, ey, ez] = EYE_AT_REST;
        const px = m[o] * ex + m[o + 4] * ey + m[o + 8] * ez + m[o + 12];
        const py = m[o + 1] * ex + m[o + 5] * ey + m[o + 9] * ez + m[o + 13];
        const pz = m[o + 2] * ex + m[o + 6] * ey + m[o + 10] * ez + m[o + 14];
        // as `writeMatrix` places the body
        const h = this.scaleOf[slot];
        const c = Math.cos(heading) * h;
        const s = Math.sin(heading) * h;
        out[0] = c * px + s * pz + x;
        out[1] = h * py + STAND_Y + lift;
        out[2] = -s * px + c * pz + z;
        return true;
    }

    /**
     * Places every slot: at (x, z) facing `heading` when placed, collapsed
     * (not drawn) otherwise. `count` is the show's count clock. `camera`
     * picks each instrument's detail; null draws them all at full detail.
     * `silk` is each slot's motion for the silks' wave; without it they
     * keep the last motion written, as when only the camera moved. `lift`
     * raises each slot (m) onto the platform under it; null stands them all
     * on the ground.
     */
    writeFrame(
        xz: Float32Array,
        heading: Float32Array,
        placed: Uint8Array,
        count: number,
        camera: [number, number, number] | null = null,
        silk: SilkMotionFrame | null = null,
        lift: Float32Array | null = null,
    ): void {
        for (const { mesh, slots } of this.entries) {
            const array = mesh.instanceMatrix.array as Float32Array;
            for (let k = 0; k < slots.length; k++) {
                const i = slots[k];
                writeMatrix(
                    array,
                    k,
                    xz[i * 2],
                    xz[i * 2 + 1],
                    heading[i],
                    placed[i] ? this.scaleOf[i] : 0,
                    STAND_Y + (lift?.[i] ?? 0),
                );
            }
            mesh.instanceMatrix.needsUpdate = true;
        }
        this.plumes?.writeFrame(xz, heading, placed, this.scaleOf, lift);
        for (const set of this.hair)
            set.writeFrame(xz, heading, placed, this.scaleOf, lift, null);
        for (let i = 0; i < this.playingOf.length; i++) {
            const gear = this.playingOf[i] ? this.gearOf[i] : 0;
            this.malletsShown[i] = gear === 1 ? 1 : 0;
            this.sticksShown[i] = gear === 2 ? 1 : 0;
        }
        this.mallets.writeFrame(
            xz,
            heading,
            placed,
            this.scaleOf,
            lift,
            this.malletsShown,
        );
        this.sticks.writeFrame(
            xz,
            heading,
            placed,
            this.scaleOf,
            lift,
            this.sticksShown,
        );
        this.horns?.writeFrame(
            xz,
            heading,
            placed,
            this.scaleOf,
            camera,
            lift,
            this.heldOf,
        );
        if (silk) this.silks?.writeMotion(silk);
        this.silks?.writeFrame(
            xz,
            heading,
            placed,
            this.scaleOf,
            camera,
            lift,
            this.heldOf,
        );
        this.contact.writeFrame(xz, placed, this.scaleOf, lift);
        this.count = count;
    }

    dispose(): void {
        this.outline.dispose();
        for (const { mesh, own } of this.entries) {
            disposeMarcherGeometry(mesh.geometry, own);
            mesh.dispose();
        }
        this.plumes?.dispose();
        for (const set of this.hair) set.dispose();
        this.mallets.dispose();
        this.sticks.dispose();
        this.horns?.dispose();
        this.silks?.dispose();
        for (const m of this.materials) m.dispose();
        this.composer.dispose();
        this.blockSource?.dispose();
        this.contact.dispose();
        this.entries.length = 0;
        this.group.clear();
    }
}
