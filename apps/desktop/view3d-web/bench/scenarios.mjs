// TEMPORARY, fork only (see README.md). The default benchmark scenarios.

/** Venues: kit and lighting preset (`core/venueSettings.ts`). */
export const VENUES = {
    "hs-night": { kit: "hs", lighting: "night" },
    "college-day": { kit: "college", lighting: "day" },
    "pro-dome": { kit: "pro", lighting: "roofClosed" },
    // Not in the default set; ask for them with --venues.
    "hs-day": { kit: "hs", lighting: "day" },
    "college-night": { kit: "college", lighting: "night" },
    "markDiesel-dome": { kit: "markDiesel", lighting: "roofClosed" },
    "hs-dusk": { kit: "hs", lighting: "dusk" },
    "pro-day": { kit: "pro", lighting: "day" },
    "bighs-night": { kit: "bighs", lighting: "night" },
    // No press box seat: ask for them with --cameras field,wide.
    "gym-house": { kit: "gym", lighting: "house" },
    "arena-show": { kit: "arena", lighting: "show" },
};
export const DEFAULT_VENUES = ["hs-night", "college-day", "pro-dome"];

/**
 * Cameras. `pressBox` is each venue's own press box seat (its kit camera of
 * that id), so it is a real high sideline view in every venue. The others
 * are fixed poses relative to the field's center (the venue's top-down
 * camera's target), in meters, +Z toward the home stands: the same view of
 * the field in every venue.
 */
export const CAMERAS = {
    pressBox: { kit: "pressBox" },
    field: {
        pose: { position: [-14, 1.7, 30], target: [6, 1.2, 0], fovDeg: 50 },
    },
    wide: {
        pose: { position: [-58, 30, 42], target: [0, 0, 0], fovDeg: 50 },
    },
    // Not in the default set. Out over the home stands to the horizon, for
    // the sky, land and fog meeting; and close over a few marchers, for
    // shadow detail.
    horizon: {
        pose: { position: [0, 70, 0], target: [0, 50, 800], fovDeg: 60 },
    },
    close: {
        pose: { position: [-8, 7, 12], target: [0, 0.6, 0], fovDeg: 35 },
    },
};
export const DEFAULT_CAMERAS = ["pressBox", "field", "wide"];

/**
 * The hero scene of the orbit GIF, and the orbit: radius and height in
 * meters round the field's center. `--hero` and `--orbit` (bench.mjs) are
 * canonical; `VIEW3D_BENCH_HERO=college-night` and `VIEW3D_BENCH_ORBIT=70,22`
 * only change their defaults, and a flag wins over them.
 */
export const HERO = {
    venue: process.env.VIEW3D_BENCH_HERO || "hs-night",
    quality: "high",
    dpr: 1,
};
const orbit = (process.env.VIEW3D_BENCH_ORBIT || "110,40").split(",");
export const ORBIT = { radius: Number(orbit[0]), height: Number(orbit[1]) };

export const DEFAULTS = {
    venues: DEFAULT_VENUES,
    quality: ["high", "medium", "low"],
    dpr: [1, 2],
    cameras: DEFAULT_CAMERAS,
    rounds: 3,
    /** Frames per timed batch, synced once at the end. */
    frames: 60,
    /** Frames per batch when every frame is synced. */
    syncedFrames: 30,
    /** Timed batches per camera per round; the round's value is their median. */
    batches: 5,
    /** Frames per warm-up batch; warm-up batches run for `warmMs`. */
    warmup: 30,
    /** How long to keep the GPU busy before timing a camera (ms). */
    warmMs: 1500,
    performers: 300,
    /**
     * The show moment: halfway through page 8's move (pages in show order),
     * the demo's page 6, where the whole band moves.
     */
    page: 8,
    fraction: 0.5,
    width: 1920,
    height: 1080,
    idleMs: 3000,
};
