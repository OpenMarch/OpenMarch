/**
 * Small rules for the Human eye lens's zoom (`CameraRig.tsx`), kept apart
 * so they can be tested without a canvas:
 *
 * - when a scroll or pinch narrows or widens the eye instead of moving the
 *   camera (`povEyeZooms`);
 * - which camera-list updates are a seat zoom's own saves coming back
 *   (`seatZoomEcho`). A seat zoom saves the camera's eye width once the
 *   wheel rests; the show's copy arrives a moment later, maybe after more
 *   scrolling, and must not pull the eye back to the older width.
 */
import type { CameraFollow } from "@/view3d/core/cameraList";

/**
 * True when a scroll or pinch while following narrows or widens the eye:
 * out of the performer's eyes with the Human eye lens drawn. From behind
 * them it moves the camera in and out, as with Camera.
 */
export function povEyeZooms(
    mode: CameraFollow["mode"] | undefined,
    eyeLensShown: boolean,
): boolean {
    return mode === "pov" && eyeLensShown;
}

/** Seat zooms at one listed camera whose saves haven't come back yet. */
export interface SeatZoomSaves {
    id: string;
    /** True while the wheel or pinch is still going: its save is still to come. */
    zooming: boolean;
    /** Widths saved and not yet back, oldest first, degrees. */
    saved: number[];
}

/** Saved widths match within this (degrees): the list stores the venue's width as none. */
const SAME_WIDTH_DEG = 0.06;

/** A seat zoom step at camera `id`. */
export function seatZoomStarted(
    saves: SeatZoomSaves | null,
    id: string,
): SeatZoomSaves {
    return saves?.id === id
        ? { ...saves, zooming: true }
        : { id, zooming: true, saved: [] };
}

/** The wheel rested and camera `id`'s width `widthDeg` was saved. */
export function seatZoomSaved(
    saves: SeatZoomSaves | null,
    id: string,
    widthDeg: number,
): SeatZoomSaves {
    const earlier = saves?.id === id ? saves.saved : [];
    return { id, zooming: false, saved: [...earlier, widthDeg] };
}

/**
 * True when camera `id`'s width coming back from the list as `widthDeg`
 * should be ignored: a seat zoom there is still going (its own save will
 * follow), or it is one of the zoom's saves. Such a save is taken off
 * `saves`, with any older ones, which the list has passed.
 */
export function seatZoomEcho(
    saves: SeatZoomSaves | null,
    id: string,
    widthDeg: number,
): boolean {
    if (!saves || saves.id !== id) return false;
    const at = saves.saved.findIndex(
        (w) => Math.abs(w - widthDeg) <= SAME_WIDTH_DEG,
    );
    if (at >= 0) saves.saved.splice(0, at + 1);
    return at >= 0 || saves.zooming;
}
