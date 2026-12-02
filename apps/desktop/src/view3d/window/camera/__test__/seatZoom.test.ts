// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    povEyeZooms,
    seatZoomEcho,
    seatZoomSaved,
    seatZoomStarted,
} from "../seatZoom";

describe("povEyeZooms", () => {
    it("narrows the eye only out of a performer's eyes with Human eye drawn", () => {
        expect(povEyeZooms("pov", true)).toBe(true);
        // From behind, scroll moves the camera in and out.
        expect(povEyeZooms("third", true)).toBe(false);
        expect(povEyeZooms("pov", false)).toBe(false);
        expect(povEyeZooms(undefined, true)).toBe(false);
    });
});

describe("seat zoom saves coming back from the list", () => {
    it("ignores the list while the wheel is still going", () => {
        const saves = seatZoomStarted(null, "a");
        expect(seatZoomEcho(saves, "a", 90)).toBe(true);
        // Another camera's width isn't the zoom's.
        expect(seatZoomEcho(saves, "b", 90)).toBe(false);
    });

    it("ignores its own saves, older ones included, after more scrolling", () => {
        // Saved 110, scrolled on and saved 120, scrolled again.
        let saves = seatZoomSaved(seatZoomStarted(null, "a"), "a", 110);
        saves = seatZoomSaved(seatZoomStarted(saves, "a"), "a", 120);
        saves = seatZoomStarted(saves, "a");
        expect(seatZoomEcho(saves, "a", 110)).toBe(true);
        expect(saves.saved).toEqual([120]);
        saves = seatZoomSaved(saves, "a", 130);
        expect(seatZoomEcho(saves, "a", 120)).toBe(true);
        expect(seatZoomEcho(saves, "a", 130)).toBe(true);
        expect(saves.saved).toEqual([]);
        // A width from elsewhere (undo, the settings field) still applies.
        expect(seatZoomEcho(saves, "a", 95)).toBe(false);
    });

    it("matches the venue's width stored as none", () => {
        const saves = seatZoomSaved(null, "a", 105.02);
        expect(seatZoomEcho(saves, "a", 105)).toBe(true);
    });

    it("starts over at another camera", () => {
        const saves = seatZoomSaved(null, "a", 110);
        expect(seatZoomStarted(saves, "b")).toEqual({
            id: "b",
            zooming: true,
            saved: [],
        });
        expect(seatZoomEcho(null, "a", 110)).toBe(false);
    });
});
