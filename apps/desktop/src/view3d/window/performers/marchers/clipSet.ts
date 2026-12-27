/**
 * The clips a show's marchers play, by name, and the assets built on them.
 * No React and no materials here: the motion worker (`motion.worker.ts`)
 * loads the same assets with the same code as the window.
 */
import type { AnimationClip } from "three";
import type { Manifest } from "@/view3d/render/step-blend.js";
import {
    classSuffix,
    type BodyType,
    type HeightClass,
} from "@/view3d/core/marchers/looks";
import type { GlbClipPack } from "./glbClipPack";
import {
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
import { mirrorClip, shiftLoop, stillClip } from "./mirrorClip";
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

/** A clip of a height class by its base name, e.g. ("attention", 1.05). */
export const clipName = (base: string, h: HeightClass) =>
    `${base}${classSuffix(h)}`;

/** Which clips a set of marcher assets has: what `loadMarcherAssets` loads. */
export interface AssetSpec {
    /** The body whose rig bakes; every body shares one skeleton. */
    body: BodyType;
    classes: readonly HeightClass[];
    crab: boolean;
    turns: boolean;
    /** False for the fast first stage: the base manifest and the h100 clips only. */
    full: boolean;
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
    /** How to load the same assets again, on another thread; without it their bake stays on this one. */
    spec?: AssetSpec;
}

/**
 * Assets from what loaded: the manifests joined, the clips over their packs,
 * and the live changes built on top. Live changes add to a copy of the clip
 * list, never to the shared manifests.
 */
export function assembleAssets(
    bodies: Map<BodyType, LoadedBody>,
    manifests: readonly (Manifest | null)[],
    packs: readonly GlbClipPack[],
    rest: Pick<
        MarcherAssets,
        "classes" | "isFull" | "key" | "hasTurns" | "spec"
    >,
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
 * Loads and assembles the assets `spec` names, with the bodies `bodyTypes`
 * (`spec.body` first among them). Each file is loaded once per thread.
 */
export async function loadMarcherAssets(
    spec: AssetSpec,
    bodyTypes: readonly BodyType[],
    key: string,
): Promise<MarcherAssets> {
    const { classes, crab, turns, full } = spec;
    const none = Promise.resolve<GlbClipPack[]>([]);
    const [
        bodies,
        manifest,
        perClass,
        crabManifest,
        crabPacks,
        turnsManifest,
        turnPacks,
    ] = await Promise.all([
        loadBodySet(bodyTypes),
        loadManifest(),
        Promise.all(classes.map(loadClassClipPack)),
        crab ? loadCrabManifest() : null,
        crab ? Promise.all(classes.map(loadCrabClipPack)) : none,
        turns ? loadTurnsManifest() : null,
        turns ? Promise.all(classes.map(loadTurnClipPack)) : none,
    ]);
    return assembleAssets(
        bodies,
        [manifest, turnsManifest, crabManifest],
        [...perClass, ...turnPacks, ...crabPacks],
        {
            classes: new Set(classes),
            isFull: full,
            key,
            hasTurns: turns,
            spec,
        },
    );
}
