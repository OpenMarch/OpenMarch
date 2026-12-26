import type { Vector3Tuple } from "three";
import { ft } from "../environment/units";
import type { FieldFootprint, VenueKitId } from "../types";
import { fixedFieldFootprint } from "./fixedField";
import { pressBoxWindow } from "./hs/pressBoxWindow";

/**
 * Pure, zero-geometry opening camera poses (plus enclosure and lighting-table
 * metadata) for every venue kit so Frame 0 can place the camera at the exact
 * opening seat BEFORE the venue kit finishes loading. This keeps the field
 * framed identically and prevents the camera from sitting inside (or flying
 * through) bleachers, upper decks, or stadium walls when the venue mounts.
 *
 * How this was done:
 * - Each existing kit currently computes its cameras inside its full mesh and
 *   texture builder (`buildHs`, `buildMarkDiesel`, etc.). Importing those
 *   modules here would pull all 9 kit bundles back into `View3dRoot`, defeating
 *   lazy kit code-splitting (`loadKit.ts`).
 * - Instead, this module mirrors only the opening camera (`cameras[0]`) math
 *   for each `VenueKitId` with zero Three.js geometry/texture imports.
 * - `previewCameraFor` is an exhaustive switch on `VenueKitId`, and
 *   `__test__/previewCamera.test.ts` builds every kit and asserts exact parity
 *   against `kit.cameras[0]` so dimension edits cannot silently drift.
 *
 * Adding or updating a venue (and how future venues should be built):
 * - Short term: add the new `VenueKitId` case to `previewCameraFor`, add it to
 *   `ENCLOSED_KITS` if it has a roof or walls an exterior fly-in would clip,
 *   add it to `lightingVenueForKit` if it has its own entry in
 *   `environment/lighting.ts`, and include it in `__test__/previewCamera.test.ts`.
 * - Preferred pattern for future venues (or when refactoring an existing kit):
 *   keep each kit's opening camera math, `enclosed` flag, and `lightingVenue`
 *   in a tiny pure-math `meta.ts` / `spec.ts` with no mesh or texture imports,
 *   and import that single source of truth from both the kit builder and this
 *   file so constants are never duplicated.
 */

export interface PreviewCameraPose {
    position: Vector3Tuple;
    target: Vector3Tuple;
}

/**
 * Venues with roofs/enclosures where starting 67 m back and 43 m up
 * (`FLY_IN_OFFSET`) would place the camera outside the walls or roof.
 */
const ENCLOSED_KITS: ReadonlySet<VenueKitId> = new Set([
    "markDiesel",
    "nightpound",
    "pro",
    "arena",
    "gym",
]);

/** True when a venue has a roof or enclosed bowl that an exterior fly-in would clip. */
export function isEnclosedKit(kitId: VenueKitId): boolean {
    return ENCLOSED_KITS.has(kitId);
}

/**
 * Venue-specific lighting table key (`environment/lighting.ts`) known before
 * the kit chunk finishes loading, so Frame 0 sky, lighting, and environment
 * reflections already match the target venue.
 */
export function lightingVenueForKit(kitId: VenueKitId): string | undefined {
    if (kitId === "pro") return "pro";
    if (kitId === "markDiesel") return "markDiesel";
    if (kitId === "nightpound") return "nightpound";
    return undefined;
}

/** Computes the exact `pressEye` of a `stands.ts` / `hs/pressBox.ts` stand. */
function standsPressEye(
    footprint: FieldFootprint,
    gap: number,
    rows: number,
    depth: number,
    rise: number,
    base: number,
    pressHeight: number,
    pressLift: number,
    stories: number,
): Vector3Tuple {
    const cx = (footprint.minX + footprint.maxX) / 2;
    const frontZ = footprint.maxZ + gap;
    const top = base + (rows - 1) * rise;
    const back = rows * depth;
    const y0 = top + pressLift;
    const storyH = pressHeight / stories;
    const eyeY = y0 + storyH * (stories - 1 + 0.55);
    const eyeZ = frontZ + back - pressBoxWindow(storyH).eyeOut;
    return [cx, eyeY, eyeZ];
}

/** Exact opening camera (`cameras[0]`) for `kitId` given the show's field footprint. */
export function previewCameraFor(
    kitId: VenueKitId,
    footprint: FieldFootprint,
): PreviewCameraPose {
    const cx = (footprint.minX + footprint.maxX) / 2;
    const cz = (footprint.minZ + footprint.maxZ) / 2;

    switch (kitId) {
        case "hs":
            return {
                position: standsPressEye(
                    footprint,
                    ft(52),
                    28,
                    ft(2.6),
                    ft(1),
                    ft(4),
                    ft(12),
                    ft(8),
                    1,
                ),
                target: [cx, 0, cz - ft(12)],
            };

        case "bighs":
            return {
                position: standsPressEye(
                    footprint,
                    ft(52),
                    44,
                    ft(2.7),
                    ft(1.1),
                    ft(8),
                    ft(36),
                    ft(4),
                    3,
                ),
                target: [cx, 0, cz - ft(16)],
            };

        case "college": {
            const halfD = (footprint.maxZ - footprint.minZ) / 2;
            const z0 = cz + halfD + ft(45);
            const lowerBack = 40 * ft(2.75);
            const dT = lowerBack - 4.6;
            const eyeY = (19.4 + 25.6) / 2 + 0.4;
            return {
                position: [cx, eyeY, z0 + dT - 1.0],
                target: [cx, 0, cz - ft(12)],
            };
        }

        case "pro": {
            const fz = footprint.maxZ + ft(25);
            const lowerBack = 32 * ft(2.8);
            return {
                position: [cx, ft(45), fz + lowerBack + ft(1)],
                target: [cx, 0, cz - ft(14)],
            };
        }

        case "markDiesel": {
            const { footprint: fp } = fixedFieldFootprint(footprint);
            const dcx = (fp.minX + fp.maxX) / 2;
            const dcz = (fp.minZ + fp.maxZ) / 2;
            const halfZ = (fp.maxZ - fp.minZ) / 2 + 14.2;
            const upperBack = 40.5 + 21 * 0.82;
            const upperTop = 34.1 + 20 * 0.59;
            const pressOffset = upperBack + 0.2;
            const pressSill = upperTop + 0.25;
            return {
                position: [
                    dcx,
                    pressSill + 1.15,
                    dcz + halfZ + pressOffset - 0.3,
                ],
                target: [dcx, 0, dcz - 6],
            };
        }

        case "nightpound": {
            // Row N (index 13) of the 200s on the front center aisle.
            // Matches `nightpound/bowlPlan.ts` (`bowlEye("front", "200", 13)`).
            const floorMaxZ = 13.41;
            const midOffset = 9.89;
            const midDepth = 0.76;
            const midRise = 0.3;
            const midBase = 3.35;
            const eye = 1.2;
            const d = midOffset + 13 * midDepth + midDepth - 0.3;
            const y = midBase + 13 * midRise + eye;
            return {
                position: [cx, y, cz + floorMaxZ + d],
                target: [cx, 0.5, cz - 2],
            };
        }

        case "gym": {
            // Matches `gym.ts` `rowEye(9)` (`geJudge`).
            const bz0 = footprint.maxZ + 3;
            const y = 0.43 + 9 * 0.35 + 1.22;
            const z = bz0 + 9 * 0.73 + 0.73 / 2;
            return {
                position: [cx, y, z],
                target: [cx, 0, cz - 0.6],
            };
        }

        case "arena": {
            // Matches `arena.ts` `geJudge` (lower row 15).
            const ocz = cz + (8 - 4.5) / 2;
            const az = (footprint.maxZ - footprint.minZ) / 2 + (8 + 4.5) / 2;
            const front = ocz + az;
            const y = 1.1 + 15 * 0.4 + 1.2;
            const d = (15 + 0.45) * 0.86;
            return {
                position: [cx, y, front + d],
                target: [cx, 0, cz - 0.6],
            };
        }

        case "blank":
            return {
                position: [cx - ft(380), ft(420), cz + ft(410)],
                target: [cx, 0, cz],
            };
    }
}
