/**
 * The per-channel bake (performer-behavior.md section 8.3): every row a
 * sample of every bone's skinning matrix, laid out by `bakeLayout`.
 *
 * - **Feet** rows are the planner's clips, sampled as they come (arms and
 *   all), as om-pose's `bakeClips` did.
 * - **Horn/Equipment** rows are arm poses on the rest body: a hold (one
 *   sample), a transition between two holds (the arm bones slerped, eased),
 *   or a sampled row, which asks its spec for the pose at every sample (a
 *   guard move, or a change between two guard positions: `hornRows.ts`).
 *   The compose pass re-anchors them to the chest the Feet or Body channel
 *   moves, so one row serves every clip.
 * - **Body** rows are clips, like Feet (none ship yet).
 *
 * Each row also carries a **prop bone** after the skeleton's bones: the
 * right hand's matrix times a grip. On Feet and Body rows the grip is the
 * identity; on a Horn row it is the hold's grip (`ArmHold.grip`), eased
 * between the two grips on a transition and each sample's own on a sampled
 * row. A grip puts the prop where its hold has the piece wherever the hand
 * is, so a sampled row also carries a piece that has left the hands (a
 * toss), and it moves with the chest like the arms. Instruments skin to it.
 *
 * The leg turn's per-row data sits in the bottom row of `root`'s matrix, as
 * om-pose stores it (LEG TURN in `instanced-marchers.js`). How rows, bones
 * and that data are stored is `bakeFormat.ts`'s alone.
 *
 * On the CPU a bake keeps all its texels only when asked (`cpuCopy:
 * "full"`, for composing on the CPU); otherwise the few bones CPU readers
 * need (`excerptBones`), and the texture's copy goes once it's uploaded.
 */
import * as THREE from "three";
import { cloneRig, legTurnSetup, type LegTurn } from "./instanced-marchers.js";
import {
    BAKE_FORMAT,
    BASE_LIMITS,
    bakeExcerpt,
    bakeTexture,
    newBakeData,
    readBone,
    releaseAfterUpload,
    writeBone,
    writeHandShape,
    writeTurnData,
    type BakeExcerpt,
    type BakeFormat,
    type BakeImage,
    type BakeLimits,
    type BakeSource,
} from "./bakeFormat";
import { BLADE_HAND, type HandShape } from "@/view3d/core/marchers/hand";
import { excerptBones } from "./composeMath";
import { poolSlotCount, type PoolRequest } from "./livePool";
import {
    bakeLayout,
    SAMPLES_PER_COUNT,
    type BakeEntry,
    type BakeLayout,
    type ChannelRow,
} from "./bakeLayout";

/** Clips are keyed on a 120 bpm clock: one count is 0.5 s. */
const BAKED_COUNT_S = 0.5;

/** Samples in a transition row: one count's worth, stretched by its rate. */
export const TRANSITION_FRAMES = SAMPLES_PER_COUNT;

/** An arm pose for the Horn/Equipment channel. */
export interface ArmHold {
    /** Local quaternion per arm bone (sanitized names, as GLTFLoader gives). */
    local: ReadonlyMap<string, THREE.Quaternion>;
    /** The prop bone relative to the right hand's skinning matrix. */
    grip: THREE.Matrix4;
    /** How the hands are shaped; flat when left out. */
    hands?: { right: HandShape; left: HandShape };
}

export interface HornRowSpec {
    name: string;
    from: ArmHold;
    /** A transition's end; a hold row has none. */
    to?: ArmHold;
    /**
     * Samples in the row; a hold has 1, a transition or a sampled row
     * {@link TRANSITION_FRAMES} unless it says.
     */
    frames?: number;
    /**
     * A sampled row: the pose at each point `u` (0 to 1) of the row, in
     * place of `from` and `to`. Called once per sample, in order.
     */
    at?: (u: number) => ArmHold;
    /**
     * A prop leaving the hand (a toss): the prop bone's matrix in body space
     * at each point `u` (0 to 1) of the row, in place of the hand times the
     * grip. Play the row with `propInBody` so the compose pass doesn't move
     * it with the chest.
     */
    propPath?: (u: number) => THREE.Matrix4;
}

export interface ChannelBakeSpec {
    feet: Readonly<Record<string, THREE.AnimationClip>>;
    horn?: readonly HornRowSpec[];
    body?: Readonly<Record<string, THREE.AnimationClip>>;
}

/**
 * What a bake keeps on the CPU: `full`, every texel (the CPU compose
 * fallback needs them); `excerpt`, a few bones (`excerptBones`), the
 * texture's own copy released once uploaded.
 */
export type CpuCopy = "full" | "excerpt";

export interface ChannelBakeOptions {
    /** The device's limits (`bakeLimits`); WebGL2's own when omitted. */
    limits?: Partial<BakeLimits>;
    /** What the CPU keeps; `full` when omitted. */
    cpuCopy?: CpuCopy;
    /**
     * Bones an excerpt keeps besides those every show's CPU readers need
     * (`excerptBones`), by name, the prop bone as "prop": the silks' (`SILK_BONES`).
     */
    keep?: readonly string[];
    /**
     * Slots kept free after the rows for built direction changes
     * (`livePool.ts`, fork #1682), as many as `poolSlotCount` gives; none
     * when omitted.
     */
    pool?: PoolRequest;
}

export interface ChannelBake {
    /** How the texture stores its rows (`bakeFormat.ts`). */
    format: BakeFormat;
    texture: THREE.DataTexture;
    /** The limits the bake was laid out under, its memory budget included. */
    limits: BakeLimits;
    /** The CPU copy of every texel when `cpuCopy` is `full`, which a pool writes into too. */
    image: BakeImage | null;
    /** What CPU readers read (`Composer.animSource()`): all the texels, or an excerpt. */
    cpu: BakeSource;
    cpuCopy: CpuCopy;
    /** Bytes the CPU keeps once the texture is uploaded. */
    cpuBytes: number;
    layout: BakeLayout;
    rows: Record<string, ChannelRow>;
    /** Bones per row: the skeleton's plus the prop bone. */
    bones: number;
    /** The prop bone's index in a row (the skeleton's bone count). */
    propBone: number;
    rowsPerColumn: number;
    /** Bytes of the texture. */
    bytes: number;
    turn: LegTurn | null;
    /** Bone names per index (dots dropped), the prop bone last as "prop". */
    boneNames: string[];
}

const smooth = (u: number) => u * u * (3 - 2 * u);

const framesOf = (clip: THREE.AnimationClip) =>
    Math.round((clip.duration / BAKED_COUNT_S) * SAMPLES_PER_COUNT);

/**
 * Samples clips on a rig into bake rows, as `bakeChannels` does: every bone's
 * skinning matrix, and the prop bone (the right hand times a grip). The
 * direction-change pool (`livePool.ts`) writes its rows with one too, so they
 * are the same as a full bake's, float for float.
 */
export class BakeRowWriter {
    readonly rig: THREE.Object3D;
    readonly bones: THREE.Bone[];
    /** Bones per row: the skeleton's and the prop bone. */
    readonly stride: number;
    readonly prop: number;
    readonly turn: LegTurn | null;
    readonly boneNames: string[];
    private readonly inv: THREE.Matrix4[];
    private readonly handR: number;
    private readonly handL: number;
    private readonly bind: THREE.Matrix4;
    private readonly bindInv: THREE.Matrix4;
    private readonly m = new THREE.Matrix4();
    private readonly hand = new THREE.Matrix4();
    private mixer: THREE.AnimationMixer | null = null;

    constructor(root: THREE.Object3D) {
        this.rig = cloneRig(THREE, root);
        let mesh: THREE.SkinnedMesh | undefined;
        this.rig.traverse((o) => {
            if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh)
                mesh = o as THREE.SkinnedMesh;
        });
        if (!mesh) throw new Error("bakeChannels: no skinned mesh");
        this.bones = mesh.skeleton.bones;
        this.inv = mesh.skeleton.boneInverses;
        const nb = this.bones.length;
        this.prop = nb;
        this.stride = nb + 1;
        this.handR = this.bones.findIndex((b) => b.name === "DEF-handR");
        this.handL = this.bones.findIndex((b) => b.name === "DEF-handL");
        if (this.handR < 0) throw new Error("bakeChannels: no DEF-handR bone");
        // what three's skinning shader forms per bone: bindMatrixInverse * bone world * bone inverse * bindMatrix
        this.bind = mesh.bindMatrix;
        this.bindInv = this.bind.clone().invert();
        this.turn = legTurnSetup(THREE, this.bones, this.inv, this.bindInv);
        this.boneNames = [
            ...this.bones.map((b) => b.name.replace(/\./g, "")),
            "prop",
        ];
    }

    /**
     * Every bone of the rig as it stands into row `row` of `img`, and the
     * prop bone: the hand times `gripAt`, or `propAt` itself (body space).
     */
    writeRow(
        img: BakeImage,
        row: number,
        gripAt: THREE.Matrix4 | null,
        propAt: THREE.Matrix4 | null = null,
    ): void {
        const { m, hand, bones, inv, stride } = this;
        this.rig.updateMatrixWorld(true);
        for (let b = 0; b < bones.length; b++) {
            m.multiplyMatrices(this.bindInv, bones[b].matrixWorld)
                .multiply(inv[b])
                .multiply(this.bind);
            writeBone(img, stride, row, b, m.elements);
            if (b === this.handR) hand.copy(m);
        }
        writeBone(
            img,
            stride,
            row,
            this.prop,
            (propAt ?? (gripAt ? m.multiplyMatrices(hand, gripAt) : hand))
                .elements,
        );
    }

    /**
     * The hands' shapes into row `row`: `from`'s, or `e` of the way from
     * them to `to`'s. A pose that says nothing of its hands leaves them flat.
     */
    writeHands(
        img: BakeImage,
        row: number,
        from: ArmHold,
        to?: ArmHold,
        e = 0,
    ): void {
        if (!from.hands && !to?.hands) return;
        for (const side of ["right", "left"] as const) {
            const bone = side === "right" ? this.handR : this.handL;
            if (bone < 0) continue;
            const a = from.hands?.[side] ?? BLADE_HAND;
            const b = to ? (to.hands?.[side] ?? BLADE_HAND) : a;
            const mix = (k: 0 | 1 | 2 | 3) => a[k] + (b[k] - a[k]) * e;
            writeHandShape(img, this.stride, row, bone, [
                mix(0),
                mix(1),
                mix(2),
                mix(3),
            ]);
        }
    }

    /** `clip`'s `frames + 1` samples into rows from `row`, a count's {@link SAMPLES_PER_COUNT}. */
    writeClip(
        img: BakeImage,
        row: number,
        frames: number,
        clip: THREE.AnimationClip,
    ): void {
        this.mixer ??= new THREE.AnimationMixer(this.rig);
        const action = this.mixer.clipAction(clip);
        action.play();
        action.paused = true;
        for (let i = 0; i <= frames; i++) {
            action.time = Math.min(
                (i / SAMPLES_PER_COUNT) * BAKED_COUNT_S,
                clip.duration,
            );
            this.mixer.update(0);
            this.writeRow(img, row + i, null);
        }
        action.stop();
    }

    /** Lets the clips sampled so far go (the rig keeps its rest pose). */
    release(): void {
        if (!this.mixer) return;
        this.mixer.stopAllAction();
        this.mixer.uncacheRoot(this.rig);
        this.mixer = null;
    }

    /** The leg turn's data (`writeTurnData`) for rows `from` up to `to`. */
    writeTurns(img: BakeImage, from: number, to: number): void {
        if (this.turn) writeTurnRows(img, this.stride, from, to, this.turn);
    }
}

/** Samples in a clip's rows: a count's {@link SAMPLES_PER_COUNT}, by its length. */
export const clipFrames = (clip: THREE.AnimationClip) => framesOf(clip);

/**
 * A bake's texels and where its rows are, as plain data: what the motion
 * worker hands back (`motion.worker.ts`), and what `finishBake` makes a
 * `ChannelBake` from on the thread that draws.
 */
export interface BakedChannels {
    data: Float32Array;
    layout: BakeLayout;
    limits: BakeLimits;
    cpuCopy: CpuCopy;
    /** The CPU readers' bones, when `cpuCopy` is `excerpt`. */
    excerpt: BakeExcerpt | null;
    /** Bones per row: the skeleton's plus the prop bone. */
    stride: number;
    prop: number;
}

/** A full bake on this thread: `bakeChannelData`, then `finishBake`. */
export function bakeChannels(
    root: THREE.Object3D,
    spec: ChannelBakeSpec,
    opts: ChannelBakeOptions = {},
): ChannelBake {
    const writer = new BakeRowWriter(root);
    return finishBake(bakeChannelData(root, spec, opts, writer), writer);
}

/** The texture and the rest of a `ChannelBake` around baked texels; `rig` is a writer on the same skeleton. */
export function finishBake(
    baked: BakedChannels,
    rig: Pick<BakeRowWriter, "turn" | "boneNames">,
): ChannelBake {
    const { data, layout, limits, cpuCopy, stride, prop } = baked;
    const img: BakeImage = {
        data,
        width: layout.width,
        rowsPerColumn: layout.rowsPerColumn,
    };
    const texture = bakeTexture(
        THREE,
        data,
        layout.width,
        layout.rowsPerColumn,
    );
    let cpu: BakeSource = img;
    if (cpuCopy === "excerpt") {
        cpu = baked.excerpt!;
        releaseAfterUpload(texture);
    }
    return {
        format: BAKE_FORMAT,
        texture,
        limits,
        image: cpuCopy === "full" ? img : null,
        cpu,
        cpuCopy,
        cpuBytes: cpu.data.byteLength,
        layout,
        rows: layout.rows,
        bones: stride,
        propBone: prop,
        rowsPerColumn: layout.rowsPerColumn,
        bytes: data.byteLength,
        turn: rig.turn,
        boneNames: rig.boneNames,
    };
}

// eslint-disable-next-line max-lines-per-function -- one sampling loop per row kind, kept together
export function bakeChannelData(
    root: THREE.Object3D,
    spec: ChannelBakeSpec,
    opts: ChannelBakeOptions = {},
    writer: BakeRowWriter = new BakeRowWriter(root),
): BakedChannels {
    const limits: BakeLimits = { ...BASE_LIMITS, ...opts.limits };
    const cpuCopy = opts.cpuCopy ?? "full";
    const { bones, stride, prop } = writer;

    const horn = spec.horn ?? [];
    const body = spec.body ?? {};
    const entries: BakeEntry[] = [
        ...Object.entries(spec.feet).map(([name, clip]) => ({
            name,
            channel: "feet" as const,
            frames: framesOf(clip),
        })),
        ...horn.map((h) => ({
            name: h.name,
            channel: "horn" as const,
            frames:
                h.frames ??
                (h.to || h.at || h.propPath ? TRANSITION_FRAMES : 1),
        })),
        ...Object.entries(body).map(([name, clip]) => ({
            name,
            channel: "body" as const,
            frames: framesOf(clip),
        })),
    ];
    const shape = {
        bones: stride,
        maxRows: limits.rowsPerColumn,
        maxWidth: limits.maxWidth,
    };
    // the pool takes what's left after the rows, within the budget
    const slots = opts.pool
        ? poolSlotCount(
              opts.pool,
              stride,
              bakeLayout(entries, shape).total,
              limits,
          )
        : 0;
    const layout = bakeLayout(entries, {
        ...shape,
        pool: slots > 0 ? { slots, slotRows: opts.pool!.slotRows } : undefined,
    });
    const { width } = layout;
    const data = newBakeData(width, layout.rowsPerColumn);
    const img: BakeImage = { data, width, rowsPerColumn: layout.rowsPerColumn };

    const grip = new THREE.Matrix4();
    const sampleClips = (
        clips: Readonly<Record<string, THREE.AnimationClip>>,
    ) => {
        for (const [name, clip] of Object.entries(clips)) {
            const r = layout.rows[name];
            writer.writeClip(img, r.row, r.frames, clip);
        }
        writer.release();
    };
    sampleClips(spec.feet);

    // Horn rows: the rest body with the arms posed
    const rest = bones.map((b) => ({
        position: b.position.clone(),
        quaternion: b.quaternion.clone(),
        scale: b.scale.clone(),
    }));
    const pos = [new THREE.Vector3(), new THREE.Vector3()];
    const rot = [new THREE.Quaternion(), new THREE.Quaternion()];
    const scl = [new THREE.Vector3(), new THREE.Vector3()];
    const q = new THREE.Quaternion();
    for (const h of horn) {
        const r = layout.rows[h.name];
        // a sampled row has no `to`: every sample is a pose of its own
        const to = h.at ? undefined : h.to;
        h.from.grip.decompose(pos[0], rot[0], scl[0]);
        if (to) to.grip.decompose(pos[1], rot[1], scl[1]);
        for (let i = 0; i <= r.frames; i++) {
            const from = h.at ? h.at(i / r.frames) : h.from;
            const e = to ? smooth(i / r.frames) : 0;
            bones.forEach((b, k) => {
                b.position.copy(rest[k].position);
                b.scale.copy(rest[k].scale);
                const a = from.local.get(b.name);
                const z = to?.local.get(b.name);
                if (a && z) b.quaternion.slerpQuaternions(a, z, e);
                else b.quaternion.copy(a ?? rest[k].quaternion);
            });
            if (to)
                grip.compose(
                    pos[0].clone().lerp(pos[1], e),
                    q.slerpQuaternions(rot[0], rot[1], e),
                    scl[0].clone().lerp(scl[1], e),
                );
            else grip.copy(from.grip);
            writer.writeRow(
                img,
                r.row + i,
                grip,
                h.propPath?.(i / r.frames) ?? null,
            );
            writer.writeHands(img, r.row + i, from, to, e);
        }
    }
    bones.forEach((b, k) => {
        b.position.copy(rest[k].position);
        b.quaternion.copy(rest[k].quaternion);
        b.scale.copy(rest[k].scale);
    });
    sampleClips(body);

    const { turn, boneNames } = writer;
    // the pool's rows get theirs as they're filled
    writer.writeTurns(img, 0, layout.baked);

    const excerpt =
        cpuCopy === "excerpt"
            ? bakeExcerpt(
                  img,
                  stride,
                  layout.total,
                  excerptBones(
                      boneNames,
                      turn?.root ?? null,
                      layout.channels.body.rows > 0,
                      opts.keep,
                  ),
                  turn?.root ?? null,
              )
            : null;
    return { data, layout, limits, cpuCopy, excerpt, stride, prop };
}

/**
 * The leg turn's per-row data (`writeTurnData`): where the upper body's
 * column stands (DEF-spine.003's head, x and z) and the hip line's yaw
 * (om-pose's LEG TURN), for every row.
 */
function writeTurnRows(
    img: BakeImage,
    bones: number,
    from: number,
    to: number,
    turn: LegTurn,
): void {
    const w = new THREE.Matrix4();
    const m3 = new THREE.Matrix3();
    const p = new THREE.Vector3();
    const hip = new THREE.Vector3();
    const read = (row: number, bone: number) =>
        w.fromArray(readBone(img, bones, row, bone));
    for (let row = from; row < to; row++) {
        p.copy(turn.upperHead).applyMatrix4(read(row, turn.upper));
        hip.copy(turn.hipLine).applyMatrix3(
            m3.setFromMatrix4(read(row, turn.pelvis)),
        );
        writeTurnData(
            img,
            bones,
            row,
            turn.root,
            p.x,
            p.z,
            Math.atan2(-hip.z, hip.x),
        );
    }
}
