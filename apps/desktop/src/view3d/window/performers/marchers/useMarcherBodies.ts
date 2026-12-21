/**
 * Loads, bakes and builds the 3D View's marchers for the current show
 * (ADR 0010 D-7). Returns null until they are ready; the caller keeps the
 * stand-in figures until then.
 */
import { platformRig, prepBase, type PlatformRig } from "./platformClip";
import { plainRow } from "@/view3d/core/marchers/planner";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AnimationClip, WebGLRenderer } from "three";
import type { Manifest } from "@/view3d/render/step-blend.js";
import {
    BakeRowWriter,
    type ChannelBake,
    type ChannelBakeOptions,
} from "@/view3d/render/channelBake";
import { bakeLimits } from "@/view3d/render/bakeFormat";
import { LivePool, type PoolUploader } from "@/view3d/render/livePool";
import { composeModeFor } from "@/view3d/render/composer";
import { isWebBuild } from "@/utilities/webBuild";
import {
    BODY_TYPES,
    classSuffix,
    type BodyType,
    type HeightClass,
} from "@/view3d/core/marchers/looks";
import type { GlbClipPack } from "./glbClipPack";
import {
    areClipPacksReady,
    joinManifests,
    loadBodySet,
    loadClassClipPack,
    loadCrabClipPack,
    loadCrabManifest,
    loadManifest,
    loadTurnClipPack,
    loadTurnsManifest,
    type LoadedBody,
} from "./marcherAssets";
import {
    MarcherBodies,
    bakeForBodies,
    clipForBake,
    type FlatsResources,
    type MarcherQuality,
    type MarcherSlotLook,
    type StepOffFoot,
} from "./marcherBodies";
import type { FlagTiles } from "./flagDesigns";
import { hornRowSpec, isSampledRow } from "./hornRows";
import { holdClip, poseArms, type ArmPose } from "./armPose";
import { PIT_PLAYING } from "@/view3d/core/instruments/holds";
import { playingSource } from "@/view3d/core/pit/pitPlayers";
import { mirrorClip, mirrorName, shiftLoop, stillClip } from "./mirrorClip";
import { LiveChanges } from "./liveChange";

/**
 * Clips by name, backed by eager clips and/or lazy `GlbClipPack`s, with the
 * ones a manifest marks `mirror_of` or `still_of` made the first time they're
 * asked for: crab right's loops and halts are crab left's mirrored, the loops
 * a count on (`shift`), so they ship once, and a stop-and-go's still count
 * holds its stop's last pose.
 */
export class ClipSet extends Map<string, AnimationClip> {
    private readonly mirrors = new Map<string, { of: string; shift: number }>();
    private readonly stills = new Map<string, string>();
    private readonly packs: readonly GlbClipPack[];
    /** Builds a clip this set doesn't have by name: live changes (`liveChange.ts`). */
    resolve: ((name: string) => AnimationClip | undefined) | null = null;

    constructor(
        clips: Iterable<AnimationClip>,
        manifest: Manifest | null,
        packs: readonly GlbClipPack[] = [],
    ) {
        super();
        this.packs = packs;
        for (const c of clips) this.set(c.name, c);
        const entries = manifest
            ? Array.isArray(manifest)
                ? manifest
                : manifest.clips
            : [];
        for (const e of entries)
            if (typeof e.mirror_of === "string")
                this.mirrors.set(e.name, {
                    of: e.mirror_of,
                    shift: typeof e.shift === "number" ? e.shift : 0,
                });
            else if (typeof e.still_of === "string")
                this.stills.set(e.name, e.still_of);
    }

    private findRaw(name: string): AnimationClip | undefined {
        const have = super.get(name);
        if (have) return have;
        for (const pack of this.packs) {
            const decoded = pack.get(name);
            if (decoded) {
                this.set(name, decoded);
                return decoded;
            }
        }
        return undefined;
    }

    override get(name: string): AnimationClip | undefined {
        const have = this.findRaw(name);
        if (have) return have;
        const still = this.stills.get(name);
        if (still !== undefined) {
            const source = this.get(still);
            if (!source) return undefined;
            const clip = stillClip(source, name);
            this.set(name, clip);
            return clip;
        }
        const mirror = this.mirrors.get(name);
        const source = mirror && this.findRaw(mirror.of);
        if (!mirror || !source) return this.resolve?.(name);
        const mirrored = mirrorClip(source, name);
        const clip = mirror.shift ? shiftLoop(mirrored, name) : mirrored;
        this.set(name, clip);
        return clip;
    }
}

export interface MarcherAssets {
    bodies: Map<BodyType, LoadedBody>;
    /** The loaded manifests joined; live changes add their entries to it. */
    manifest: Manifest;
    /** Builds the changes no shipped clip covers, for the planner (`PlanInput.liveChange`). */
    live: LiveChanges;
    /** Clips by name, for every class loaded so far. */
    clips: Map<string, AnimationClip>;
    classes: ReadonlySet<HeightClass>;
    /**
     * True once every requested height class and percussion crab pack has
     * loaded; false during the fast Stage-1 pass (h100 clips only) so real
     * 3D marchers appear immediately while extra heights and crab stream in.
     */
    isFull?: boolean;
    /** Which request these assets answer: the classes, bodies, crab and turns flags. */
    key: string;
    /** Whether the lazy `turns/` direction-change pack is joined into these assets. */
    hasTurns?: boolean;
}

/**
 * Assets from what loaded: the manifests joined, the clips over their packs,
 * and the live changes built on top. Live changes add to a copy of the clip
 * list, never to the shared manifests.
 */
function assembleAssets(
    bodies: Map<BodyType, LoadedBody>,
    manifests: readonly (Manifest | null)[],
    packs: readonly GlbClipPack[],
    rest: Pick<MarcherAssets, "classes" | "isFull" | "key" | "hasTurns">,
): MarcherAssets {
    const [base, ...more] = manifests;
    const joined = joinManifests(base!, ...more);
    const clips = new ClipSet([], joined, packs);
    const planned: Manifest = {
        ...(Array.isArray(joined) ? {} : joined),
        clips: [...(Array.isArray(joined) ? joined : joined.clips)],
    };
    const live = new LiveChanges(
        bodies.values().next().value!.scene,
        clips,
        planned,
    );
    clips.resolve = live.clipFor;
    return { bodies, manifest: planned, live, clips, ...rest };
}

/**
 * The bodies, the manifest and the clips of `classes`, once loaded. `crab`
 * adds the crab step's clips, for a show with percussion; `turns` adds the
 * direction changes at sizes other than 8-to-5, only once a show needs one.
 *
 * Loads in two stages when extra height classes or percussion crab packs are
 * needed and not yet cached:
 * - Stage 1 (`isFull: false`): loads only the needed body types, `manifest.json`
 *   and `clips-h100.glb` (already prefetched on window open), getting full 3D
 *   uniformed marchers on screen quickly;
 * - Stage 2 (`isFull: true`): finishes the remaining height classes and crab
 *   packs in the background and upgrades seamlessly.
 */
export function useMarcherAssets(
    classes: readonly HeightClass[],
    crab = false,
    bodyTypes: readonly BodyType[] = BODY_TYPES,
    onError?: (stage: "stage1" | "stage2") => void,
    turns = false,
): MarcherAssets | null {
    const classKey = [...new Set(classes)].sort().join(",");
    const bodyKey = [...new Set(bodyTypes)].sort().join(",");
    const key = `${classKey}|${crab ? "crab" : ""}|${bodyKey}|${turns ? "turns" : ""}`;
    const [assets, setAssets] = useState<MarcherAssets | null>(null);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;
    useEffect(() => {
        // Nothing to load before marchers arrive from the database.
        if (!classKey || !bodyKey) return;
        let live = true;
        const wanted = classKey.split(",").map(Number) as HeightClass[];
        const wantedBodies = bodyKey.split(",") as BodyType[];
        // Stage 1 only stands in for missing heights and crab steps: the
        // turns pack alone loads behind the assets already showing
        const needsStage2 = crab || wanted.some((h) => h !== 1);
        const alreadyCached = areClipPacksReady(wanted, crab);

        // Always start fetching Stage-1 and Stage-2 in parallel; only emit
        // Stage-1 first when Stage-2 isn't already in memory.
        const bodiesP = loadBodySet(wantedBodies);
        const manifestP = loadManifest();
        const basePackP = loadClassClipPack(1);

        let fullDone = false;
        let stageTwoTimer: ReturnType<typeof setTimeout> | null = null;
        const startFullLoad = () => {
            if (!live) return;
            const allClassPacksP = Promise.all(
                wanted.map((h) => (h === 1 ? basePackP : loadClassClipPack(h))),
            );
            const crabManifestP = crab
                ? loadCrabManifest()
                : Promise.resolve(null);
            const crabPacksP = crab
                ? Promise.all(wanted.map(loadCrabClipPack))
                : Promise.resolve<GlbClipPack[]>([]);
            const turnsManifestP = turns
                ? loadTurnsManifest()
                : Promise.resolve(null);
            const turnPacksP = turns
                ? Promise.all(wanted.map(loadTurnClipPack))
                : Promise.resolve<GlbClipPack[]>([]);

            Promise.all([
                bodiesP,
                manifestP,
                allClassPacksP,
                crabManifestP,
                crabPacksP,
                turnsManifestP,
                turnPacksP,
            ])
                .then(
                    ([
                        bodies,
                        manifest,
                        perClass,
                        crabManifest,
                        crabPacks,
                        turnsManifest,
                        turnPacks,
                    ]) => {
                        fullDone = true;
                        if (!live) return;
                        setAssets(
                            assembleAssets(
                                bodies,
                                [manifest, turnsManifest, crabManifest],
                                [...perClass, ...turnPacks, ...crabPacks],
                                {
                                    classes: new Set(wanted),
                                    isFull: true,
                                    key,
                                    hasTurns: turns,
                                },
                            ),
                        );
                    },
                )
                .catch((e: unknown) => {
                    // eslint-disable-next-line no-console -- the stand-ins stay; say why
                    console.error("3D View: could not load the marchers", e);
                    if (live)
                        onErrorRef.current?.(
                            needsStage2 && !alreadyCached ? "stage2" : "stage1",
                        );
                });
        };

        if (needsStage2 && !alreadyCached) {
            Promise.all([bodiesP, manifestP, basePackP])
                .then(([bodies, manifest, basePack]) => {
                    if (!live || fullDone) return;
                    setAssets(
                        assembleAssets(bodies, [manifest], [basePack], {
                            classes: new Set<HeightClass>([1]),
                            isFull: false,
                            key,
                            hasTurns: false,
                        }),
                    );
                    // Give Stage 1 models a breather to render before fetching
                    // & parsing extra height classes and the 10 MB crab manifest.
                    stageTwoTimer = setTimeout(startFullLoad, 150);
                })
                .catch((e: unknown) => {
                    // eslint-disable-next-line no-console -- the stand-ins stay; say why
                    console.error("3D View: could not load the marchers", e);
                    if (live) onErrorRef.current?.("stage1");
                });
        } else {
            startFullLoad();
        }
        return () => {
            live = false;
            if (stageTwoTimer !== null) clearTimeout(stageTwoTimer);
        };
    }, [key, classKey, bodyKey, crab, turns]);
    // Keep previously loaded assets visible during quality/body-set transitions
    // so toggling quality never flashes back to stand-ins.
    if (!classKey || !bodyKey) return null;
    return assets;
}

/** A clip of a height class by its base name, e.g. ("attention", 1.05). */
export const clipName = (base: string, h: HeightClass) =>
    `${base}${classSuffix(h)}`;

/** How the window bakes: `bakeChannels`' options, and a count that bakes again when it changes. */
export interface WindowBakeOptions extends ChannelBakeOptions {
    /** Bumped on each restored WebGL context, when the texture's texels were released. */
    restores?: number;
}

const NO_BAKE_OPTIONS: WindowBakeOptions = {};

/**
 * How the 3D View bakes on `gl`: columns and width as the device allows,
 * with the platform's memory budget (`bakeLimits`), and every texel kept
 * on the CPU only where the CPU composes (`composeModeFor`).
 */
export function bakeOptionsFor(
    gl: Pick<WebGLRenderer, "capabilities" | "extensions">,
): Required<Omit<ChannelBakeOptions, "pool" | "keep">> {
    return {
        limits: bakeLimits(
            gl.capabilities.maxTextureSize,
            isWebBuild ? "web" : "desktop",
        ),
        cpuCopy: composeModeFor(gl) === "cpu" ? "full" : "excerpt",
    };
}

/**
 * How many times `canvas`'s WebGL context has been restored, while
 * `watch`: a restored context gets a blank bake texture once its texels
 * were released, so the bake is made again from the clips.
 */
export function useContextRestores(
    canvas: HTMLCanvasElement,
    watch: boolean,
): number {
    const [restores, setRestores] = useState(0);
    useEffect(() => {
        if (!watch) return;
        const restored = () => setRestores((n) => n + 1);
        canvas.addEventListener("webglcontextrestored", restored);
        return () =>
            canvas.removeEventListener("webglcontextrestored", restored);
    }, [canvas, watch]);
    return restores;
}

/**
 * Bakes `names` (clip names with their class suffix) as Feet rows and
 * `hornRows` (hold, transition, change and work rows, `hornRows.ts`) as
 * Horn/Equipment rows, and builds the meshes. Rebuilt when the assets,
 * rows, looks or quality change; the previous set and its bake texture are
 * disposed.
 */
export function useMarcherBodies(
    assets: MarcherAssets | null,
    names: readonly string[],
    looks: readonly MarcherSlotLook[] | null,
    quality: MarcherQuality,
    foot: StepOffFoot = "left",
    /** The Feet rows marchers play; only these are baked. All when omitted. */
    rows?: readonly string[],
    /** The Horn/Equipment rows marchers play. */
    hornRows: readonly string[] = [],
    /** Flats art for the looks that wear it (`useMarcherFlats`). */
    flats?: FlatsResources,
    /** Each show flag design's tile in the flags' texture (`useFlagArtworkAtlas`). */
    flagTiles?: FlagTiles,
    /** The device's limits and CPU copy (`bakeOptionsFor`); keep it the same object between renders. */
    bakeOptions: WindowBakeOptions = NO_BAKE_OPTIONS,
): MarcherBodies | null {
    const namesKey = [...new Set(names)].sort().join(",");
    const rowsKey = rows ? [...new Set(rows)].sort().join("|") : null;
    const hornKey = [...new Set(hornRows)].sort().join("|");
    const bake = useMemo<ChannelBake | null>(() => {
        if (!assets || !namesKey) return null;
        const skeleton = assets.bodies.values().next().value?.mesh.skeleton;
        const clips: Record<string, AnimationClip> = {};
        let playingPose: ArmPose | null = null;
        for (const n of namesKey.split(",")) {
            // a pit player's row is attention's legs with the playing arms
            const legs = playingSource(n);
            if (legs !== null) {
                const clip = assets.clips.get(legs);
                if (!clip || !skeleton)
                    throw new Error(`3D View: clip ${legs} isn't loaded`);
                playingPose ??= poseArms(skeleton, PIT_PLAYING);
                clips[n] = holdClip(clip, playingPose, n);
                continue;
            }
            // a prep or right-foot row bakes from its base clip
            // (`clipForBake` lifts or mirrors it)
            const clip = assets.clips.get(prepBase(plainRow(n).row));
            if (!clip) throw new Error(`3D View: clip ${n} isn't loaded`);
            clips[n] = clip;
        }
        const horn = skeleton
            ? (hornKey ? hornKey.split("|") : [])
                  .map((name) => hornRowSpec(name, skeleton))
                  .filter((r) => r !== null)
            : [];
        const t0 = performance.now();
        const baked = bakeForBodies(
            assets.bodies,
            clips,
            foot,
            horn,
            rowsKey === null ? undefined : new Set(rowsKey.split("|")),
            bakeOptions,
        );
        const { feet, horn: hornCh } = baked.layout.channels;
        // eslint-disable-next-line no-console -- the bake size and time are the main cost to watch
        console.info(
            `3D View: baked ${Object.keys(baked.rows).length} rows ` +
                `(Feet ${feet.rows} texture rows, Horn ${hornCh.rows}, ` +
                `${horn.filter((r) => isSampledRow(r.name)).length} of its rows sampled), ` +
                `${baked.layout.width} texels wide, ` +
                `${(baked.bytes / 1e6).toFixed(1)} MB, in ` +
                `${(performance.now() - t0).toFixed(0)} ms; ` +
                `${baked.layout.rowsPerColumn} rows a column, ` +
                `${(baked.cpuBytes / 1e6).toFixed(1)} MB kept on the CPU (${baked.cpuCopy}), ` +
                `room for ${baked.layout.pool?.starts.length ?? 0} direction changes`,
        );
        return baked;
    }, [assets, namesKey, foot, rowsKey, hornKey, bakeOptions]);
    useEffect(() => () => bake?.texture.dispose(), [bake]);

    const bodies = useMemo(() => {
        if (!assets || !bake || !looks || looks.length === 0) return null;
        return new MarcherBodies(
            assets.bodies,
            bake,
            looks,
            quality,
            flats,
            flagTiles,
        );
    }, [assets, bake, looks, quality, flats, flagTiles]);
    useEffect(() => () => bodies?.dispose(), [bodies]);
    return bodies;
}

/** What a pool row is made with: the bodies' rig, as `bakeForBodies` bakes on it. */
export interface PoolRig {
    writer: BakeRowWriter;
    platform: PlatformRig;
}

/**
 * The pool of `bake` for built direction changes (`livePool.ts`), written on
 * the rig `bakeForBodies` bakes on and uploaded by `uploader`; null when the
 * bake keeps no pool.
 */
export function livePoolFor(
    assets: MarcherAssets,
    bake: ChannelBake,
    uploader: PoolUploader | null,
): { pool: LivePool; rig: PoolRig } | null {
    if (!bake.layout.pool) return null;
    const first = assets.bodies.values().next().value;
    if (!first) return null;
    const writer = new BakeRowWriter(first.scene);
    return {
        pool: new LivePool(bake, writer, uploader),
        rig: { writer, platform: platformRig(first.mesh.skeleton) },
    };
}

/**
 * The clip a built change's row bakes from, as a full bake takes it
 * (`useMarcherBodies`, `clipForBake`): the change built if its clip isn't
 * kept (about 25 ms), and off the right foot its mirrored partner too. Null
 * when either doesn't hold up.
 */
export function liveRowClip(
    assets: MarcherAssets,
    row: string,
    rig: PoolRig,
): AnimationClip | null {
    const { row: plain, mirrored } = plainRow(row);
    const clips: Record<string, AnimationClip> = {};
    // the change itself, whose manifest entry carries its travel
    const own = assets.clips.get(prepBase(plain));
    if (!own) return null;
    clips[row] = own;
    if (mirrored) {
        const partner = mirrorName(plain);
        const clip = assets.clips.get(prepBase(partner));
        if (!clip) return null;
        clips[partner] = clip;
    }
    return clipForBake(row, clips, "left", rig.platform);
}
