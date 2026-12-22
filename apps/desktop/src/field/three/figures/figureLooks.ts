/**
 * The looks a show's performer figures need (ADR 0019): each performer's uniform as the 3D View
 * dresses them (the show's uniform preset, their section's color on drum shells and flag silks,
 * what they carry), on the figures' one body (`figureDress.ts`), and each look's fingerprint.
 * A performer whose cues change how they look (`performerLook`, the description the 3D View draws
 * from too) gets a figure for each look they take, the same uniform dressed in it, and when each
 * starts (fork #1368). This file doesn't know which cues those are: a new cue that changes how
 * performers look reaches figures through `performerLook` with no change here.
 * Everything that draws a figure goes into the fingerprint: the uniform's colors, what the
 * performer carries and its options (a bass drum's size, the tuba or sousaphone, the guard's swing
 * flag or sabre), a show flag's design (its Artwork's hash, fork #1385: editing a flag bakes only
 * the figures holding it), the brass finish, the hold, the bake's body, the picture's scale and
 * the figures' version. Nothing else does: names and drill leave it alone.
 *
 * Pure: no three.js, React or database.
 */
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import {
    bassOptions,
    sectionUniform,
    type UniformLook,
} from "@/view3d/core/marchers/looks";
import { FIGURE_BODY } from "@/view3d/core/marchers/figureDress";
import type { FlatsWear } from "@/view3d/core/marchers/uniformArtwork";
import {
    guardUniformPresetOf,
    uniformPresetOf,
} from "@/view3d/core/marchers/uniformPresets";
import { brassFinishOf, tubaModelOf } from "@/view3d/core/venueSettings";
import { DEFAULT_HOLD } from "@/view3d/window/performers/windowHorn";
import type { Carry } from "@/view3d/core/instruments/catalog";
import {
    dressOptions,
    type LookState,
    type PerformerLook,
} from "@/view3d/window/performers/performerChannel";

/**
 * Raise when the models, the bake's light or how a figure is cut out change what a figure looks
 * like: every show bakes its figures again on open.
 */
export const FIGURE_VERSION = 2;

/** A figure's scale: pixels per meter on the ground. */
export const FIGURE_PX_PER_METER = 250;

/** The dark edge around each figure, so white parts read on a light field, in meters. */
export const FIGURE_EDGE_M = 0.024;

/** The show's settings that change a figure: the venue settings' own fields, unchecked. */
export interface FigureSettings {
    uniforms?: unknown;
    guardUniforms?: unknown;
    brassFinish?: unknown;
    tuba?: unknown;
    /** The band's custom uniform, as the 3D View wears it (`useFlatsWear`); null for its preset */
    artwork?: FlatsWear | null;
}

export interface FigurePerformer {
    id: number;
    section: string | null | undefined;
    /** sRGB: the section's 2D fill, which colors its drum shells and flag silks as in the 3D View */
    fill?: number | null;
}

/** Each performer's look over the show, given the piece their uniform carries (`performerLook`) */
export type FigureLooksOf = (id: number, base: Carry | null) => PerformerLook;

/**
 * From count-clock `from`, the performer's figure is `fingerprint`; a transition fades to it
 * from `fromFingerprint` until `to`.
 */
export interface FigureEvent {
    readonly from: number;
    readonly to: number;
    readonly fingerprint: string;
    readonly fromFingerprint: string | null;
}

/** The figure to draw: `to` over `from` by `mix` (0 is all `from`, 1 all `to`). */
export interface FigurePick {
    readonly from: string;
    readonly to: string;
    readonly mix: number;
}

export interface ShowFigureLooks {
    /** Each performer's figure holding their section's own piece the default way, by fingerprint. */
    readonly byPerformer: ReadonlyMap<number, string>;
    /**
     * For a performer whose cues change their figure: its events over the show, in order. Everyone
     * else is `byPerformer` all show.
     */
    readonly timeline: ReadonlyMap<number, readonly FigureEvent[]>;
    /** Each fingerprint's look, as the bake dresses it. */
    readonly looks: ReadonlyMap<string, UniformLook>;
}

/** JSON with every object's keys in order, so equal looks always write alike. */
export function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    if (value && typeof value === "object")
        return `{${Object.keys(value)
            .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
            .sort()
            .map(
                (k) =>
                    `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`,
            )
            .join(",")}}`;
    return JSON.stringify(value) ?? "null";
}

/** A look's fingerprint: lowercase hex sha256 of everything that draws its figure. */
export function figureFingerprint(look: UniformLook): string {
    const text = canonicalJson({
        figure: FIGURE_VERSION,
        pxPerMeter: FIGURE_PX_PER_METER,
        edge: FIGURE_EDGE_M,
        body: FIGURE_BODY,
        look,
    });
    return bytesToHex(sha256(utf8ToBytes(text)));
}

/** Each performer's figure look and its fingerprint, as the 3D View would dress them. */
export function showFigureLooks(
    performers: readonly FigurePerformer[],
    settings: FigureSettings | null | undefined,
    looksOf?: FigureLooksOf,
): ShowFigureLooks {
    const sections = performers.map((p) => p.section ?? "");
    const options = bassOptions(
        performers.map((p) => p.id),
        sections,
    );
    const winds = {
        finish: brassFinishOf(settings?.brassFinish),
        tuba: tubaModelOf(settings?.tuba),
    };
    const preset = uniformPresetOf(settings?.uniforms);
    const guardPreset = guardUniformPresetOf(settings?.guardUniforms);
    const byPerformer = new Map<number, string>();
    const timeline = new Map<number, FigureEvent[]>();
    const looks = new Map<string, UniformLook>();
    const fingerprintOf = new Map<string, string>();
    const keep = (look: UniformLook) => {
        const text = canonicalJson(look);
        let fingerprint = fingerprintOf.get(text);
        if (!fingerprint) {
            fingerprint = figureFingerprint(look);
            fingerprintOf.set(text, fingerprint);
            looks.set(fingerprint, look);
        }
        return fingerprint;
    };
    // performers dressed from the same inputs share a look: worked out and written once
    const dressed = new Map<string, string>();
    performers.forEach((p, i) => {
        const inputs = `${sections[i]}\u0000${p.fill ?? ""}\u0000${JSON.stringify(options[i] ?? null)}`;
        const keepDressed = (state: LookState) => {
            const key = `${inputs}\u0000${JSON.stringify(state)}`;
            let fingerprint = dressed.get(key);
            if (!fingerprint) {
                fingerprint = keep(dress(state));
                dressed.set(key, fingerprint);
            }
            return fingerprint;
        };
        const dress = (state?: LookState) =>
            sectionUniform(
                sections[i],
                state?.hold ?? DEFAULT_HOLD,
                options[i],
                p.fill ?? undefined,
                undefined,
                preset,
                guardPreset,
                state ? { ...winds, ...dressOptions(state) } : winds,
                settings?.artwork ?? null,
            );
        const ownKey = `${inputs}\u0000own`;
        const look = dress();
        let own = dressed.get(ownKey);
        if (!own) {
            own = keep(look);
            dressed.set(ownKey, own);
        }
        byPerformer.set(p.id, own);
        const over = looksOf?.(p.id, look.options.carry ?? null);
        if (!over || over.looks.length < 2) return;
        // the first look is their own
        const figures = over.looks.map((l, k) =>
            k === 0 ? own : keepDressed(l),
        );
        timeline.set(
            p.id,
            over.events.map((e) => ({
                from: e.from,
                to: e.to,
                fingerprint: figures[e.look],
                fromFingerprint:
                    e.fromLook === null ? null : figures[e.fromLook],
            })),
        );
    });
    return { byPerformer, timeline, looks };
}

/**
 * Each performer's figures over the show as one string, equal while nothing drawn changes. Each
 * fingerprint is written once and numbered, so a big show's key stays small.
 */
export function figuresKey(figures: ShowFigureLooks): string {
    const numbers = new Map<string, number>();
    const n = (fingerprint: string | null) => {
        if (fingerprint === null) return "";
        let k = numbers.get(fingerprint);
        if (k === undefined) {
            k = numbers.size;
            numbers.set(fingerprint, k);
        }
        return k;
    };
    const parts: string[] = [];
    for (const [id, fingerprint] of figures.byPerformer)
        parts.push(`${id}:${n(fingerprint)}`);
    parts.push("|");
    for (const [id, events] of figures.timeline)
        parts.push(
            `${id}:${events
                .map(
                    (e) =>
                        `${e.from},${e.to},${n(e.fingerprint)},${n(e.fromFingerprint)}`,
                )
                .join(";")}`,
        );
    return `${[...numbers.keys()].join(",")}|${parts.join(" ")}`;
}

/**
 * The performer's figure at count-clock `t` (fractional between clicks): the last of their
 * `events` started by then, mid-fade while a transition runs.
 */
export function figureAt(
    events: readonly FigureEvent[],
    t: number,
): FigurePick {
    let k = 0;
    while (k + 1 < events.length && events[k + 1].from <= t) k++;
    const e = events[k];
    if (e.fromFingerprint !== null && t < e.to && e.to > e.from)
        return {
            from: e.fromFingerprint,
            to: e.fingerprint,
            mix: Math.max(0, (t - e.from) / (e.to - e.from)),
        };
    return { from: e.fingerprint, to: e.fingerprint, mix: 1 };
}
