/**
 * The looks a show's performer figures need (ADR 0019): each performer's uniform as the 3D View
 * dresses them (the show's uniform preset, their section's color on drum shells and flag silks,
 * what they carry), on the figures' one body (`figureDress.ts`), and each look's fingerprint.
 * A performer whose cues put other pieces in their hands (or none), or have them hold a piece
 * another way (horns up, down, at their side), gets a look for each piece and hold they use, the
 * same uniform carrying it, and when each starts (fork #1368, `figureCues.ts`).
 * Everything that draws a figure goes into the fingerprint: the uniform's colors, what the
 * performer carries and its options (a bass drum's size, the tuba or sousaphone), the brass
 * finish, the hold, the bake's body, the picture's scale and the figures' version. Nothing else
 * does: names and drill leave it alone.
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
import {
    guardUniformPresetOf,
    uniformPresetOf,
} from "@/view3d/core/marchers/uniformPresets";
import { brassFinishOf, tubaModelOf } from "@/view3d/core/venueSettings";
import { DEFAULT_HOLD } from "@/view3d/window/performers/windowHorn";
import type { Carry } from "@/view3d/core/instruments/catalog";
import type { HoldState } from "@/view3d/core/instruments/holds";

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
}

export interface FigurePerformer {
    id: number;
    section: string | null | undefined;
    /** sRGB: the section's 2D fill, which colors its drum shells and flag silks as in the 3D View */
    fill?: number | null;
}

/**
 * Every piece a performer holds over the show and how they hold it, given `base`, the piece their
 * look carries (`figureCues.ts`): the pieces (the first is `base`), and the hold events in order,
 * each on one of the pieces, running until the next. Null when they hold `base` on the default
 * hold all show.
 */
export type FigureChannelOf = (
    id: number,
    base: Carry | null,
) => {
    readonly carries: readonly (Carry | null)[];
    readonly events: readonly {
        /** Count clock where it starts */
        from: number;
        /** A transition's end (its click); `from` for a hold */
        to: number;
        state: HoldState;
        /** A transition's start hold; null for a hold */
        fromState: HoldState | null;
        /** Which of `carries` it plays on */
        held: number;
    }[];
} | null;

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
    channelOf?: FigureChannelOf,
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
    performers.forEach((p, i) => {
        const dress = (hold: HoldState, carry?: Carry | null) =>
            sectionUniform(
                sections[i],
                // empty hands hold nothing, however the cues would have them hold it
                carry === null ? DEFAULT_HOLD : hold,
                options[i],
                p.fill ?? undefined,
                undefined,
                preset,
                guardPreset,
                carry !== undefined ? { ...winds, carry } : winds,
            );
        const look = dress(DEFAULT_HOLD);
        const own = keep(look);
        byPerformer.set(p.id, own);
        const channel = channelOf?.(p.id, look.options.carry ?? null);
        if (!channel) return;
        const figure = (held: number, hold: HoldState) =>
            held === 0 && hold === DEFAULT_HOLD
                ? own
                : keep(dress(hold, channel.carries[held]));
        timeline.set(
            p.id,
            channel.events.map((e) => ({
                from: e.from,
                to: e.to,
                fingerprint: figure(e.held, e.state),
                fromFingerprint:
                    e.fromState !== null && e.to > e.from
                        ? figure(e.held, e.fromState)
                        : null,
            })),
        );
    });
    return { byPerformer, timeline, looks };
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
