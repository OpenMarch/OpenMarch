import * as z from "zod";
import { UNRESOLVED_CAMERA_SHOT } from "./shotPose";
import type { BuiltinRigId } from "./rigs";
import type { CinemaShot, RigRef, RigSettings } from "./types";

/**
 * Shots on the 3D View's own cameras (ADR 0021, amended 2026-12-07): a shot
 * names a camera by its id in the venue's camera list. This module holds the
 * schemas stored poses are checked with, turns shots on cameras into shots
 * `cameraAt` can play, and finds the cut that plays at a show time.
 */

const vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

/** Limits a stored pose is checked against. Wider than any editor allows, so nothing valid is refused. */
const FOV_LIMIT_DEG = 179;
const ROLL_LIMIT_DEG = 180;
const EYE_WIDTH_LIMIT_DEG = 180;

export const cinemaFocusSchema = z.object({
    fStop: z.number().positive(),
    on: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("lookAt") }),
        z.object({
            kind: z.literal("distance"),
            meters: z.number().positive(),
        }),
        z.object({ kind: z.literal("performer"), marcherId: z.number().int() }),
    ]),
});

/** A {@link CameraPose} as stored: roll, lens and focus are optional. */
export const cinemaPoseSchema = z.object({
    position: vec3Schema,
    target: vec3Schema,
    fovDeg: z.number().gt(0).max(FOV_LIMIT_DEG),
    rollDeg: z.number().min(-ROLL_LIMIT_DEG).max(ROLL_LIMIT_DEG).optional(),
    lens: z.enum(["eye", "camera"]).optional(),
    eyeWidthDeg: z.number().gt(0).max(EYE_WIDTH_LIMIT_DEG).optional(),
    focus: cinemaFocusSchema.optional(),
});

const BUILTIN_RIG_IDS = [
    "pressBox",
    "yard25",
    "topDown",
    "endZone",
    "lowSideline",
    "frontRow",
    "aerial",
    "closeUp",
    "follow",
] as const satisfies readonly BuiltinRigId[];

export const cinemaRigSettingsSchema = z.object({
    side: z.union([z.literal(1), z.literal(2)]).optional(),
    yardLine: z.number().optional(),
    heightM: z.number().optional(),
    backM: z.number().optional(),
});

/** A rig a camera resolves to: built-in or a fixed pose, never another camera. */
export const cinemaRigRefSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("builtin"), id: z.enum(BUILTIN_RIG_IDS) }),
    z.object({ kind: z.literal("pose"), pose: cinemaPoseSchema }),
]);

/**
 * The JSON in `cinema_shots.shot_json` (ADR 0021 D-2). A cut on the camera
 * lane stores `{}`: its camera aims for it. Every field is optional, and
 * fields a later build adds are kept.
 */
export const cinemaShotJsonSchema = z.looseObject({
    tightness: z.enum(["wide", "medium", "tight", "closeUp"]).optional(),
    move: z.string().optional(),
    moveSettings: z.record(z.string(), z.number()).optional(),
    rig: cinemaRigRefSchema.optional(),
    rigSettings: cinemaRigSettingsSchema.optional(),
});
export type CinemaShotJson = z.infer<typeof cinemaShotJsonSchema>;

/** Parses a stored `shot_json`, or returns `undefined` when it's malformed or invalid. */
export function parseCinemaShotJson(json: string): CinemaShotJson | undefined {
    try {
        const result = cinemaShotJsonSchema.safeParse(JSON.parse(json));
        return result.success ? result.data : undefined;
    } catch {
        return undefined;
    }
}

/** Where a camera in the venue's list puts the picture: a built-in rig or a fixed pose. */
export interface CameraRig {
    rig: Exclude<RigRef, { kind: "camera" }>;
    rigSettings?: RigSettings;
}

/**
 * Shots with every camera rig replaced by the camera's own rig, so
 * `cameraAt` sees only built-in and pose rigs (ADR 0021 D-2).
 *
 * - The camera's rig settings come first; a shot's own settings override them.
 * - A camera `lookup` can't find (removed from the venue's list, or the show
 *   is in another venue, D-8) plays the fallback wide shot: the band from
 *   the press box.
 * - The input is not changed.
 */
export function resolveCameraRigs<
    S extends Pick<CinemaShot, "rig" | "rigSettings" | "subject" | "tightness">,
>(shots: readonly S[], lookup: (id: string) => CameraRig | undefined): S[] {
    return shots.map((shot) => {
        if (shot.rig.kind !== "camera") return shot;
        const camera = lookup(shot.rig.id);
        if (!camera) {
            const { rigSettings: _unused, ...rest } = shot;
            return { ...rest, ...UNRESOLVED_CAMERA_SHOT } as S;
        }
        const rigSettings =
            camera.rigSettings || shot.rigSettings
                ? { ...camera.rigSettings, ...shot.rigSettings }
                : undefined;
        const { rigSettings: _old, ...rest } = shot;
        return {
            ...rest,
            rig: camera.rig,
            ...(rigSettings ? { rigSettings } : {}),
        } as S;
    });
}

/**
 * The cut that plays at show time `ms`: the last one that starts at or before
 * it. Before the first cut the lane opens on the first one, so a video of the
 * lane never starts on a camera nobody chose. Null when there are no cuts.
 * `cuts` must be in start order. Scrubbing gives the same cut as playing.
 */
export function cutAt<C extends { startMs: number }>(
    ms: number,
    cuts: readonly C[],
): C | null {
    if (cuts.length === 0) return null;
    // Binary search: the last cut with startMs <= ms
    let lo = 0;
    let hi = cuts.length - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cuts[mid]!.startMs <= ms) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return cuts[Math.max(0, found)]!;
}
