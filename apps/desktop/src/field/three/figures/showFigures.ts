/**
 * The show's own performer figures (ADR 0019): read from the show file, the missing ones baked
 * in a worker (`figureBake.worker.ts`; on the main thread where a worker can't draw) and written
 * back quietly (not an edit), then packed into
 * one texture for the field. Until every performer's figure is there, the field draws dots
 * (fork #1370). A performer whose Equipment cues hand them
 * other pieces, or Position cues hold them another way, has a figure for each, picked and faded
 * by count (`useFigureKeys`, fork #1368).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LinearFilter, LinearMipmapLinearFilter, Texture } from "three";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { allSectionAppearancesQueryOptions } from "@/hooks/queries/useSectionAppearances";
import type { PerformerFigureRow } from "@om-electron/database/performerFigures";
import { UNITS_PER_METER, type Figure, type FigureAtlas } from "./figureAtlas";
import {
    figureAt,
    figuresKey,
    showFigureLooks,
    type FigureEvent,
    type FigurePerformer,
    type FigurePick,
    type ShowFigureLooks,
} from "./figureLooks";
import type { EditorCues } from "@/cues/useShowCues";
import { countClockAtFieldBeat } from "@/cues/useEquipmentIcons";
import { performerLook } from "@/view3d/window/performers/performerChannel";
import { showFlagOf } from "@/view3d/core/marchers/equipmentSpans";
import { flagDesignOf } from "@/view3d/window/performers/marchers/flagDesigns";
import { showAssetBlobCache } from "@/hooks/queries/useShowAssets";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import type { BakedFigure, FigureLayout } from "./bakeFigures";
import type {
    FigureBakeReply,
    FigureBakeRequest,
    FigureFlatsArt,
} from "./figureBakeProtocol";
import { FIGURE_BODY } from "@/view3d/core/marchers/figureDress";
import {
    flatsArtworkOf,
    flatsDpi,
    isUniformPackValue,
} from "@/view3d/core/marchers/uniformArtwork";
import {
    flatsBody,
    flatsResourceKey,
} from "@/view3d/window/performers/marchers/marcherBodies";
import { useFlatsWear } from "@/view3d/window/uniformPack/useFlatsWear";
import { uniformPackQueryOptions } from "@/hooks/queries/useUniformPack";
import FigureBakeWorker from "./figureBake.worker.ts?worker";
import { fillToNumber, type UniformLook } from "@/view3d/core/marchers/looks";

/** A figure as the show file keeps it. */
interface StoredFigure {
    image: Uint8Array;
    layout: FigureLayout;
}

const FIGURES_KEY = ["performerFigures"] as const;

/** How long the looks hold still before a bake starts, ms: a run of edits bakes once. */
const SETTLE_MS = 600;

/** The atlas's width, px, and the gap around each figure (mipmaps bleed into it). */
const ATLAS_WIDTH = 2048;
const PAD = 8;

const api = () => (typeof window !== "undefined" ? window.electron : undefined);

function parseLayout(text: string): FigureLayout | null {
    try {
        const l = JSON.parse(text) as Partial<FigureLayout>;
        const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v);
        return ok(l.w) &&
            ok(l.h) &&
            ok(l.cx) &&
            ok(l.cy) &&
            ok(l.pxPerMeter) &&
            l.w! > 0 &&
            l.h! > 0 &&
            l.pxPerMeter! > 0
            ? (l as FigureLayout)
            : null;
    } catch {
        return null;
    }
}

/** The file's figures by fingerprint; a row whose layout can't be read is left out. */
async function readStored(): Promise<Map<string, StoredFigure>> {
    const rows: PerformerFigureRow[] =
        (await api()?.readPerformerFigures?.()) ?? [];
    const out = new Map<string, StoredFigure>();
    for (const row of rows) {
        const layout = parseLayout(row.layout);
        if (layout) out.set(row.fingerprint, { image: row.image, layout });
    }
    return out;
}

/** False once a worker couldn't bake this session: later bakes run on the main thread. */
let workerBakes = typeof Worker !== "undefined";

// eslint-disable-next-line no-console -- where a bake's time goes
const logReport = (text: string) => console.info(text);

/** Bakes `looks` in a worker of its own, ended after; null when the worker couldn't. */
function bakeInWorker(
    looks: readonly UniformLook[],
    flagArtworks: ReadonlyMap<string, Uint8Array>,
    flats: readonly FigureFlatsArt[],
): Promise<(BakedFigure | null)[] | null> {
    return new Promise((resolve) => {
        let worker: Worker;
        try {
            worker = new FigureBakeWorker();
        } catch (error) {
            console.warn("Performer figures: no bake worker", error);
            resolve(null);
            return;
        }
        const done = (result: (BakedFigure | null)[] | null) => {
            worker.terminate();
            resolve(result);
        };
        worker.onmessage = ({ data }: MessageEvent<FigureBakeReply>) => {
            if (data.type !== "unsupported") data.reports.forEach(logReport);
            if (data.type === "baked") done(data.figures);
            else {
                if (data.type === "error")
                    console.warn(
                        "Performer figures: the bake worker failed",
                        data.message,
                    );
                done(null);
            }
        };
        worker.onerror = (event) => {
            console.warn("Performer figures: the bake worker failed", event);
            done(null);
        };
        // the designs' bytes are copied (they stay in the assets' cache); the uniforms' art,
        // copied for this bake, moves
        worker.postMessage(
            { looks, flagArtworks, flats } satisfies FigureBakeRequest,
            flats.flatMap((f) => [f.atlas, f.lut.buffer]),
        );
    });
}

/** The PNG of each show flag design `looks` hold, by its Artwork's hash; unread ones left out. */
async function readFlagArtworks(
    looks: readonly UniformLook[],
): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>();
    const hashes = new Set(
        looks.flatMap((l) => flagDesignOf(l.options.carry)?.artwork ?? []),
    );
    await Promise.all(
        [...hashes].map(async (hash) => {
            const png = await showAssetBlobCache.get(hash).catch(() => null);
            if (png) out.set(hash, png as Uint8Array);
        }),
    );
    return out;
}

/**
 * The art of each custom uniform `looks` wear, on the figures' body, composed here as the 3D
 * View composes it (a worker can't). `copy` makes a bake's own copy of it (a worker bake takes
 * it); `release` lets go of the atlases once the bake is done.
 */
async function readFlatsArt(looks: readonly UniformLook[]): Promise<{
    copy: () => Promise<FigureFlatsArt[]>;
    release: () => void;
}> {
    const ids = [...new Set(looks.flatMap((l) => l.options.artwork ?? []))];
    if (ids.length === 0) return { copy: async () => [], release: () => {} };
    const { acquireFlats, releaseFlats, loadFlatsGeometry, loadFlatsLut } =
        await import("@/view3d/window/performers/marchers/flatsAtlas");
    // the bake's marchers are "high" quality, so they wear their own body type's art
    const body = flatsBody(FIGURE_BODY.bodyType, "high");
    const dpi = flatsDpi("high");
    const acquired: typeof ids = [];
    const release = () => {
        for (const id of acquired) releaseFlats(id, body, dpi);
    };
    try {
        const [{ layout }, lut] = await Promise.all([
            loadFlatsGeometry(),
            loadFlatsLut(body),
        ]);
        const atlases = await Promise.all(
            ids.map((id) => {
                acquired.push(id);
                return acquireFlats(id, body, dpi);
            }),
        );
        const table = lut.image.data as Uint16Array;
        return {
            copy: () =>
                Promise.all(
                    ids.map(async (id, i) => ({
                        key: flatsResourceKey(id, body),
                        atlas: await createImageBitmap(
                            atlases[i].texture.image as ImageBitmap,
                        ),
                        rect: atlases[i].rect,
                        lut: table.slice(),
                        layout,
                    })),
                ),
            release,
        };
    } catch (error) {
        release();
        throw error;
    }
}

/** Bakes `looks` in a worker, or on the main thread when a worker can't. */
async function bakeLooks(
    looks: readonly UniformLook[],
): Promise<(BakedFigure | null)[]> {
    const flagArtworks = await readFlagArtworks(looks);
    const flats = await readFlatsArt(looks);
    try {
        if (workerBakes) {
            const baked = await bakeInWorker(
                looks,
                flagArtworks,
                await flats.copy(),
            );
            if (baked) return baked;
            workerBakes = false;
        }
        const { bakeFigures } = await import("./bakeFigures");
        const art = await flats.copy();
        // one at a time: a main-thread bake lends the flags' texture to the shared silk material
        const run = mainThreadBakes.then(() =>
            bakeFigures(looks, undefined, undefined, flagArtworks, art),
        );
        mainThreadBakes = run.catch(() => undefined);
        return await run;
    } finally {
        flats.release();
    }
}

/** The main-thread bake running now, if any: the next waits for it. */
let mainThreadBakes: Promise<unknown> = Promise.resolve();

/**
 * Looks whose bake failed, with the figure set they failed for: not tried again while the looks
 * stay the same, tried again once the show's looks change.
 */
const failed = new Map<string, ShowFigureLooks>();
/** Looks being baked now, by any field. */
const baking = new Set<string>();

/**
 * Bakes the looks `needed` names that the file lacks, writes them with every look still used
 * (the rest drop), and hands the new figures back.
 */
async function bakeMissing(
    figures: ShowFigureLooks,
    missing: readonly string[],
): Promise<Map<string, StoredFigure>> {
    for (const f of missing) baking.add(f);
    try {
        const t0 = performance.now();
        const baked = await bakeLooks(
            missing.map((f) => figures.looks.get(f)!),
        );
        const out = new Map<string, StoredFigure>();
        baked.forEach((b, i) => {
            if (b) out.set(missing[i], b);
            else failed.set(missing[i], figures);
        });
        logReport(
            `Performer figures: baked ${out.size} in ${(performance.now() - t0).toFixed(0)} ms` +
                (workerBakes ? " (worker)" : " (main thread)"),
        );
        const write = api()?.writePerformerFigures;
        if (write && out.size > 0)
            await write({
                put: [...out].map(([fingerprint, f]) => ({
                    fingerprint,
                    image: f.image,
                    layout: JSON.stringify(f.layout),
                })),
                keep: [...figures.looks.keys()],
            }).catch((error: unknown) =>
                // kept for this session; written again with the next bake
                console.warn("Performer figures: couldn't save", error),
            );
        return out;
    } catch (error) {
        for (const f of missing) failed.set(f, figures);
        console.warn("Performer figures: couldn't bake", error);
        return new Map();
    } finally {
        for (const f of missing) baking.delete(f);
    }
}

/** Packs `figures` into one texture: shelves, tallest first. */
async function packAtlas(
    figures: ReadonlyMap<string, StoredFigure>,
): Promise<{ atlas: FigureAtlas; broken: string[] }> {
    const broken: string[] = [];
    const decoded: {
        key: string;
        bitmap: ImageBitmap;
        layout: FigureLayout;
    }[] = [];
    await Promise.all(
        [...figures].map(async ([key, f]) => {
            try {
                const bitmap = await createImageBitmap(
                    new Blob([f.image as Uint8Array<ArrayBuffer>]),
                );
                decoded.push({ key, bitmap, layout: f.layout });
            } catch {
                broken.push(key);
            }
        }),
    );
    decoded.sort(
        (a, b) => b.bitmap.height - a.bitmap.height || (a.key < b.key ? -1 : 1),
    );
    let x = 0;
    let y = 0;
    let shelf = 0;
    const placed = decoded.map((d) => {
        const w = d.bitmap.width + PAD * 2;
        const h = d.bitmap.height + PAD * 2;
        if (x + w > ATLAS_WIDTH) {
            x = 0;
            y += shelf;
            shelf = 0;
        }
        const at = { ...d, ax: x + PAD, ay: y + PAD };
        x += w;
        shelf = Math.max(shelf, h);
        return at;
    });
    const height = Math.max(1, y + shelf);
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_WIDTH;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    const out = new Map<string, Figure>();
    for (const p of placed) {
        ctx.drawImage(p.bitmap, p.ax, p.ay);
        p.bitmap.close();
        const unitsPerPx = UNITS_PER_METER / p.layout.pxPerMeter;
        out.set(p.key, {
            uv: [
                p.ax / ATLAS_WIDTH,
                p.ay / height,
                (p.ax + p.layout.w) / ATLAS_WIDTH,
                (p.ay + p.layout.h) / height,
            ],
            size: [p.layout.w * unitsPerPx, p.layout.h * unitsPerPx],
            anchor: [p.layout.cx * unitsPerPx, p.layout.cy * unitsPerPx],
        });
    }
    const texture = new Texture(canvas);
    texture.flipY = false;
    // the field draws in its colors' own values (a linear, flat canvas), unconverted
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return { atlas: { texture, figures: out }, broken };
}

export interface ShowFigures {
    atlas: FigureAtlas;
    /** Each performer's figure in `atlas` holding their section's own piece the default way */
    keys: ReadonlyMap<number, string>;
    /** Their figures over the show, for performers whose cues change them */
    timeline: ReadonlyMap<number, readonly FigureEvent[]>;
}

/** Which figure each performer draws at a beat; the same map object while nobody's changes. */
export interface FigureKeys {
    at(beat: number | null): ReadonlyMap<number, FigurePick>;
}

const samePick = (a: FigurePick | undefined, b: FigurePick) =>
    !!a && a.from === b.from && a.to === b.to && a.mix === b.mix;

/**
 * The figure each performer draws at the field's beat: their own, or for those the cues change,
 * the one for the piece in hand and its hold then, faded across a transition as the 3D View moves
 * it. `at` is cheap every frame: it works only on performers the cues change, and hands back the
 * last map while none of them changes.
 */
export function useFigureKeys(
    keys: ReadonlyMap<number, string>,
    timeline: ReadonlyMap<number, readonly FigureEvent[]> | undefined,
    cues: EditorCues | null,
): FigureKeys {
    const beats = useTimingObjects()?.beats;
    return useMemo((): FigureKeys => {
        const own = new Map(
            [...keys].map(([id, key]) => [id, { from: key, to: key, mix: 1 }]),
        );
        if (!timeline || timeline.size === 0 || !cues || !beats)
            return { at: () => own };
        let lastT: number | null = null;
        let last: ReadonlyMap<number, FigurePick> = own;
        return {
            at(beat) {
                const t = countClockAtFieldBeat(beats, cues.countOfBeat, beat);
                if (t === undefined) return own;
                if (t === lastT) return last;
                lastT = t;
                let next: Map<number, FigurePick> | null = null;
                for (const [id, events] of timeline) {
                    const pick = figureAt(events, t);
                    if (samePick(last.get(id), pick)) continue;
                    next ??= new Map(last);
                    next.set(id, pick);
                }
                if (next) last = next;
                return last;
            },
        };
    }, [keys, timeline, cues, beats]);
}

/** `figures`, or the last one while it draws the same (so effects and the layer stay put) */
function useStableFigures(
    figures: ShowFigureLooks | null,
): ShowFigureLooks | null {
    const last = useRef<{ key: string; figures: ShowFigureLooks } | null>(null);
    return useMemo(() => {
        if (!figures) return null;
        const key = figuresKey(figures);
        if (last.current?.key === key) return last.current.figures;
        last.current = { key, figures };
        return figures;
    }, [figures]);
}

/**
 * The show's figures for `performers` once every one of them has one, or null until then (the
 * field draws dots). Reads, bakes and writes only while `wanted`.
 */
// eslint-disable-next-line max-lines-per-function -- read, bake and pack, one figure set
export function useShowFigures(
    performers: readonly FigurePerformer[] | undefined,
    wanted: boolean,
    cues: EditorCues | null,
): ShowFigures | null {
    const queryClient = useQueryClient();
    const { data: venue } = useVenueSettings();
    const { uniforms, guardUniforms, brassFinish, tuba } = venue ?? {};
    const hasVenue = !!venue;
    // the band's custom uniform, as the 3D View wears it
    const artwork = useFlatsWear(venue?.uniformArtwork, venue?.uniformMode);
    const artworkKey = flatsArtworkOf(venue?.uniformArtwork);
    const packValue =
        artworkKey && isUniformPackValue(artworkKey) ? artworkKey : null;
    const { status: packStatus } = useQuery(uniformPackQueryOptions(packValue));
    // a custom uniform still being read: wait for it, so nothing bakes in the preset first. One
    // that can't be read leaves the band in its preset, as in the 3D View
    const artworkReady = !packValue || !!artwork || packStatus !== "pending";
    // a section's fill colors its drum shells and flag silks, as in the 3D View
    const { data: sectionAppearances } = useQuery(
        allSectionAppearancesQueryOptions(),
    );
    const performersKey = useMemo(() => {
        const fillOf = new Map(
            (sectionAppearances ?? []).flatMap((a) =>
                a.fill_color
                    ? [[a.section, fillToNumber(a.fill_color)] as const]
                    : [],
            ),
        );
        return JSON.stringify(
            (performers ?? []).map((p) => [
                p.id,
                p.section ?? "",
                fillOf.get(p.section ?? "") ?? null,
            ]),
        );
    }, [performers, sectionAppearances]);
    // each count's length, for snaps keyed in fixed time
    const beats = useTimingObjects()?.beats;
    const ready =
        hasVenue && artworkReady && !!sectionAppearances && !!cues && !!beats;
    const computed = useMemo(() => {
        if (!ready) return null;
        const duration = new Map(beats.map((b) => [b.id, b.duration]));
        const secondsPerCount = (k: number) =>
            duration.get(cues.beatIds[Math.min(k, cues.beatIds.length - 1)]) ||
            0.5;
        const flagOf = showFlagOf(cues.flags);
        return showFigureLooks(
            (
                JSON.parse(performersKey) as [number, string, number | null][]
            ).map(([id, section, fill]) => ({ id, section, fill })),
            { uniforms, guardUniforms, brassFinish, tuba, artwork },
            (id, base) =>
                performerLook(cues.compiled, id, base, {
                    secondsPerCount,
                    flagOf,
                }),
        );
    }, [
        performersKey,
        ready,
        cues,
        beats,
        uniforms,
        guardUniforms,
        brassFinish,
        tuba,
        artwork,
    ]);
    // the same figures object while nothing a figure shows changed (a cue edit elsewhere)
    const figures = useStableFigures(computed);
    const { data: stored } = useQuery({
        queryKey: FIGURES_KEY,
        queryFn: readStored,
        enabled: wanted,
        staleTime: Infinity,
    });

    // bake what's missing once the looks hold still
    useEffect(() => {
        if (!wanted || !figures || !stored) return;
        const missing = [...figures.looks.keys()].filter(
            (f) =>
                !stored.has(f) && failed.get(f) !== figures && !baking.has(f),
        );
        if (missing.length === 0) return;
        const timer = setTimeout(() => {
            void bakeMissing(figures, missing).then((baked) => {
                if (baked.size === 0) return;
                queryClient.setQueryData<Map<string, StoredFigure>>(
                    FIGURES_KEY,
                    (previous) => new Map([...(previous ?? []), ...baked]),
                );
            });
        }, SETTLE_MS);
        return () => clearTimeout(timer);
    }, [wanted, figures, stored, queryClient]);

    // pack the show's figures once every look is baked, or its bake failed: a failed look shows
    // as below (the figure shown before, or the performer's own), and doesn't hold up the rest
    const [packed, setPacked] = useState<{
        key: string;
        atlas: FigureAtlas;
    } | null>(null);
    const neededKey =
        figures && stored
            ? [...figures.looks.keys()]
                  .filter((f) => stored.has(f))
                  .sort()
                  .join(",")
            : "";
    const complete =
        !!figures &&
        !!stored &&
        neededKey !== "" &&
        [...figures.looks.keys()].every(
            (f) => stored.has(f) || failed.get(f) === figures,
        );
    useEffect(() => {
        if (!wanted || !complete || !stored || packed?.key === neededKey)
            return;
        let live = true;
        const needed = new Map(
            neededKey.split(",").map((f) => [f, stored.get(f)!]),
        );
        void packAtlas(needed).then(({ atlas, broken }) => {
            if (!live) {
                atlas.texture.dispose();
                return;
            }
            if (broken.length > 0) {
                // a picture that can't be read is baked again
                atlas.texture.dispose();
                queryClient.setQueryData<Map<string, StoredFigure>>(
                    FIGURES_KEY,
                    (previous) => {
                        const next = new Map(previous);
                        for (const f of broken) next.delete(f);
                        return next;
                    },
                );
                return;
            }
            setPacked({ key: neededKey, atlas });
        });
        return () => {
            live = false;
        };
    }, [wanted, complete, stored, neededKey, packed?.key, queryClient]);
    useEffect(() => () => packed?.atlas.texture.dispose(), [packed]);

    // the last atlas serves while it has every performer's own figure, so a repack doesn't
    // flicker. A performer whose figures over the show changed keeps the ones they showed until
    // the new ones are baked (a flag's design edited, #1385); a piece or hold the cues just asked
    // for, with nothing shown before, shows their own figure until it's baked.
    const shown = useRef<ReadonlyMap<number, readonly FigureEvent[]>>(
        new Map(),
    );
    return useMemo(() => {
        if (!wanted || !figures || !packed) return null;
        const has = (f: string) => packed.atlas.figures.has(f);
        if (![...figures.byPerformer.values()].every(has)) return null;
        const drawn = (events: readonly FigureEvent[]) =>
            events.every(
                (e) =>
                    has(e.fingerprint) &&
                    (e.fromFingerprint === null || has(e.fromFingerprint)),
            );
        const timeline = new Map<number, readonly FigureEvent[]>();
        for (const [id, events] of figures.timeline) {
            const before = shown.current.get(id);
            if (drawn(events)) timeline.set(id, events);
            else if (before && drawn(before)) timeline.set(id, before);
            else {
                const own = figures.byPerformer.get(id)!;
                timeline.set(
                    id,
                    events.map((e) => ({
                        ...e,
                        fingerprint: has(e.fingerprint) ? e.fingerprint : own,
                        fromFingerprint:
                            e.fromFingerprint === null || has(e.fromFingerprint)
                                ? e.fromFingerprint
                                : own,
                    })),
                );
            }
        }
        shown.current = timeline;
        return { atlas: packed.atlas, keys: figures.byPerformer, timeline };
    }, [wanted, figures, packed]);
}
