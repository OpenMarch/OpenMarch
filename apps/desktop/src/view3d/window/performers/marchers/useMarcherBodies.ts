/**
 * Loads, bakes and builds the 3D View's marchers for the current show
 * (ADR 0010 D-7). Returns null until they are ready; the caller keeps the
 * stand-in figures until then.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { WebGLRenderer } from "three";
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
import { areClipPacksReady } from "./marcherAssets";
import {
    MarcherBodies,
    type MarcherQuality,
    type MarcherSlotLook,
} from "./marcherBodies";
import type { FlagTiles } from "./flagDesigns";
import { loadMarcherAssets, type MarcherAssets } from "./clipSet";
import type { PoolRig, StepOffFoot } from "./bakeClips";
import { platformRig } from "./platformClip";
import { useMarcherBake, type OffThreadBake } from "./useMarcherBake";
import { useDrawnFlats, type MarcherFlats } from "./useMarcherFlats";

export { ClipSet, type MarcherAssets } from "./clipSet";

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

        let fullDone = false;
        let stageTwoTimer: ReturnType<typeof setTimeout> | null = null;
        const startFullLoad = () => {
            if (!live) return;
            loadMarcherAssets(
                {
                    body: wantedBodies[0],
                    classes: wanted,
                    crab,
                    turns,
                    full: true,
                },
                wantedBodies,
                key,
            )
                .then((full) => {
                    fullDone = true;
                    if (live) setAssets(full);
                })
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
            // Stage 1 first, as Stage 2 isn't in memory yet
            loadMarcherAssets(
                {
                    body: wantedBodies[0],
                    classes: [1],
                    crab: false,
                    turns: false,
                    full: false,
                },
                wantedBodies,
                key,
            )
                .then((stageOne) => {
                    if (!live || fullDone) return;
                    setAssets(stageOne);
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
): Required<Omit<ChannelBakeOptions, "pool">> {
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

/** The bodies to draw, and whether they still wait for the bake that was asked for last. */
export interface MarcherBodiesState {
    /** Null until the first bake is in. */
    bodies: MarcherBodies | null;
    /** The last bodies are kept, drawn from the last bake, while the next one is made. */
    waiting: boolean;
}

/**
 * Bakes `names` (clip names with their class suffix) as Feet rows and
 * `hornRows` (hold and transition rows, `hornRows.ts`) as Horn/Equipment
 * rows, and builds the meshes. Rebuilt when the assets, rows, looks or
 * quality change; the previous set and its bake texture are disposed.
 *
 * With `offThread` the bake is made elsewhere (`useMarcherBake`); until it's
 * in, the bodies stay as they were (`waiting`), in the art they wear. Bodies
 * in flats also stay until the next ones' art is composed, so no performer
 * shows a bare palette in between (a change of quality is a new bake and new
 * art).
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
    art?: MarcherFlats,
    /**
     * Each show flag design's tile in the flags' texture (`useFlagArtworkAtlas`). That texture is
     * drawn over when the designs change, so the last bodies can't stand in then: put the designs
     * in `offThread.keep`.
     */
    flagTiles?: FlagTiles,
    /** The device's limits and CPU copy (`bakeOptionsFor`); keep it the same object between renders. */
    bakeOptions: WindowBakeOptions = NO_BAKE_OPTIONS,
    /** Bakes off this thread; null bakes here, in the render that asks. */
    offThread: OffThreadBake | null = null,
): MarcherBodiesState {
    /** The bodies drawn wear flats art, rather than still waiting for their first */
    const wearsArt = useRef(false);
    const { bake, waiting } = useMarcherBake(
        assets,
        {
            namesKey: [...new Set(names)].sort().join(","),
            rowsKey: rows ? [...new Set(rows)].sort().join("|") : null,
            hornKey: [...new Set(hornRows)].sort().join("|"),
            foot,
            options: bakeOptions,
        },
        offThread,
        !!art?.composing && wearsArt.current,
    );
    // what the bodies are made of changes with the bake, all at once
    const flats = art?.flats;
    const drawn = useHeld(
        useMemo(
            () => ({ assets, looks, quality, flats }),
            [assets, looks, quality, flats],
        ),
        waiting,
    );
    useDrawnFlats(drawn.flats);
    if (!waiting) wearsArt.current = !!flats && flats.size > 0;
    const bodies = useMemo(() => {
        if (!drawn.assets || !bake || !drawn.looks || drawn.looks.length === 0)
            return null;
        return new MarcherBodies(
            drawn.assets.bodies,
            bake,
            drawn.looks,
            drawn.quality,
            drawn.flats,
            flagTiles,
        );
    }, [drawn, bake, flagTiles]);
    useEffect(() => () => bodies?.dispose(), [bodies]);
    return { bodies, waiting };
}

/** `value`, or while `hold` the last one from before it. */
export function useHeld<T>(value: T, hold: boolean): T {
    const last = useRef(value);
    if (!hold) last.current = value;
    return last.current;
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
