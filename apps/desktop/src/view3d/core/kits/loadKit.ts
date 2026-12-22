import type {
    KitBuilder,
    KitBuildInput,
    KitResult,
    VenueKitId,
} from "../types";

export type AsyncKitBuilder = (
    input: KitBuildInput,
    isCancelled?: () => boolean,
) => Promise<KitResult | null>;

/**
 * Loads one venue kit builder on demand, so the 3D View window only downloads
 * and parses the single kit the show opens in instead of all nine (~39k lines).
 * Each loader promise is cached for the window's lifetime.
 *
 * When adding a new venue kit, also add its Frame-0 opening camera and
 * enclosure/lighting metadata in `previewCamera.ts` (and for heavy venues,
 * consider exporting a time-sliced async builder in `ASYNC_KIT_LOADERS`).
 */
const KIT_LOADERS: Readonly<Record<VenueKitId, () => Promise<KitBuilder>>> = {
    hs: () => import("./hs").then((m) => m.buildHs),
    bighs: () => import("./bighs").then((m) => m.buildBighs),
    college: () => import("./college").then((m) => m.buildCollege),
    pro: () => import("./pro").then((m) => m.buildProKit),
    markDiesel: () => import("./markDiesel").then((m) => m.buildMarkDiesel),
    nightpound: () => import("./nightpound").then((m) => m.buildNightpound),
    gym: () => import("./gym").then((m) => m.buildGym),
    arena: () => import("./arena").then((m) => m.buildArena),
    blank: () => import("./blank").then((m) => m.buildBlank),
};

/** Optional time-sliced async builders for the heaviest kits. */
const ASYNC_KIT_LOADERS: Partial<
    Readonly<Record<VenueKitId, () => Promise<AsyncKitBuilder>>>
> = {
    markDiesel: () =>
        import("./markDiesel").then((m) => m.buildMarkDieselAsync),
};

const cache = new Map<VenueKitId, Promise<KitBuilder>>();
const resolved = new Map<VenueKitId, KitBuilder>();
const asyncCache = new Map<VenueKitId, Promise<AsyncKitBuilder>>();

/** Returns the cached builder synchronously if already loaded, else null. */
export function peekKitBuilder(kitId: VenueKitId): KitBuilder | null {
    return resolved.get(kitId) ?? null;
}

/** Dynamically imports and caches `kitId`'s builder. */
export function loadKitBuilder(kitId: VenueKitId): Promise<KitBuilder> {
    let p = cache.get(kitId);
    if (!p) {
        p = KIT_LOADERS[kitId]()
            .then((builder) => {
                resolved.set(kitId, builder);
                return builder;
            })
            .catch((error: unknown) => {
                cache.delete(kitId);
                throw error;
            });
        cache.set(kitId, p);
    }
    return p;
}

/**
 * Loads and builds `kitId` cooperatively. Uses a time-sliced async builder
 * when the kit defines one (e.g. `markDiesel`) so heavy venues yield frames
 * between subsystems; falls back to the regular synchronous `KitBuilder`.
 */
export async function buildKitAsync(
    kitId: VenueKitId,
    input: KitBuildInput,
    isCancelled?: () => boolean,
): Promise<KitResult | null> {
    const asyncLoader = ASYNC_KIT_LOADERS[kitId];
    if (asyncLoader) {
        let p = asyncCache.get(kitId);
        if (!p) {
            p = asyncLoader().catch((error: unknown) => {
                asyncCache.delete(kitId);
                throw error;
            });
            asyncCache.set(kitId, p);
        }
        const buildAsync = await p;
        if (isCancelled?.()) return null;
        return buildAsync(input, isCancelled);
    }
    const builder = await loadKitBuilder(kitId);
    if (isCancelled?.()) return null;
    return builder(input);
}
