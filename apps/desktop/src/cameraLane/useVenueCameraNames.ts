/**
 * The current venue's 3D View cameras, by id, name and spot, for the editor's camera lane (fork #1519)
 * and the cameras Preview draws on the field.
 *
 * The 3D View window knows its cameras from the venue it built. The editor builds the venue once,
 * at low quality, only to read its default cameras, then disposes it; the show's own list for the
 * venue (`view3d_cameras`) renames, reorders, removes and adds to them, as in the 3D View
 * (`resolveCameras`). The kits' code loads the first time the lane asks, as the 2D field's venue
 * underlay loads it.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { useShowCameras } from "@/hooks/queries/useShowCameras";
import { resolveCameras } from "@/view3d/core/cameraList";
import { shownKit } from "@/view3d/core/venueSettings";
import type { FieldProperties } from "@openmarch/core";
import type { CameraSeat, VenueKitId, VenueParams } from "@/view3d/core/types";

/** A camera the lane can cut to, and where it stands (world meters, as the 3D View's list has it). */
export interface LaneCamera {
    readonly id: string;
    readonly name: string;
    readonly position: readonly [number, number, number];
    readonly target: readonly [number, number, number];
    /** Vertical field of view; the window's when unset */
    readonly fovDeg?: number;
    /** Follows a performer: then `position` and `target` are only where it was saved */
    readonly follow?: CameraSeat["follow"];
}

/** The venue's cameras, or null while they load. */
export interface VenueCameraNames {
    readonly kitId: VenueKitId | null;
    readonly cameras: readonly LaneCamera[] | null;
    /** They couldn't load; `cameras` stays null */
    readonly failed: boolean;
}

/**
 * Each venue's default cameras, built once per venue, field and settings. The build itself is
 * kept, so the list, the field and the lane asking at once share one.
 */
const kitCamerasCache = new Map<string, Promise<CameraSeat[]>>();

async function buildKitCameras(
    kitId: VenueKitId,
    fieldProperties: FieldProperties,
    params: VenueParams,
): Promise<CameraSeat[]> {
    const [kits, field] = await Promise.all([
        import("@/view3d/core/kits"),
        import("@/view3d/core/field"),
    ]);
    const fieldStyle = kits.kitFieldStyle(kitId, fieldProperties);
    const kit = kits.KIT_BUILDERS[kitId]({
        footprint: field.venueFootprint(fieldProperties, fieldStyle),
        params,
        quality: "low",
        fieldStyle,
    });
    const cameras = kit.cameras.map((camera) => ({ ...camera }));
    kit.dispose();
    return cameras;
}

/**
 * The venue's cameras in menu order, named as the 3D View names them. `enabled` false skips the
 * venue build (the lane is hidden).
 */
export function useVenueCameraNames(enabled: boolean): VenueCameraNames {
    const { t } = useTranslate();
    const { data: venue } = useVenueSettings();
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const { data: showCameras, isError: listFailed } = useShowCameras();
    const kitId =
        venue && fieldProperties ? shownKit(venue.kit, fieldProperties) : null;
    const cacheKey =
        kitId && fieldProperties
            ? JSON.stringify([kitId, fieldProperties, venue?.params])
            : null;
    const [built, setBuilt] = useState<{
        key: string;
        cameras: CameraSeat[];
    } | null>(null);
    const [failedKey, setFailedKey] = useState<string | null>(null);
    useEffect(() => {
        if (!enabled || !cacheKey || !kitId || !fieldProperties || !venue)
            return;
        let live = true;
        let building = kitCamerasCache.get(cacheKey);
        if (!building) {
            building = buildKitCameras(kitId, fieldProperties, venue.params);
            kitCamerasCache.set(cacheKey, building);
            // A failed build is tried again next time
            building.catch(() => kitCamerasCache.delete(cacheKey));
        }
        building
            .then((cameras) => {
                if (!live) return;
                setBuilt({ key: cacheKey, cameras });
                setFailedKey(null);
            })
            .catch((error: unknown) => {
                console.warn("The venue's cameras couldn't load", error);
                if (live) setFailedKey(cacheKey);
            });
        return () => {
            live = false;
        };
    }, [enabled, cacheKey, kitId, fieldProperties, venue]);

    const kitCameras = built && built.key === cacheKey ? built.cameras : null;
    const failed = listFailed || (cacheKey !== null && failedKey === cacheKey);
    return useMemo(() => {
        if (!kitId || !kitCameras || !showCameras)
            return { kitId, cameras: null, failed };
        const list = showCameras.venues[kitId]?.list;
        return {
            kitId,
            failed: false,
            cameras: resolveCameras(kitCameras, list).map((camera) => ({
                id: camera.id,
                name: camera.name ?? t(camera.labelKey),
                position: camera.position,
                target: camera.target,
                ...(camera.fovDeg !== undefined
                    ? { fovDeg: camera.fovDeg }
                    : {}),
                ...(camera.follow ? { follow: camera.follow } : {}),
            })),
        };
    }, [kitId, kitCameras, showCameras, failed, t]);
}
