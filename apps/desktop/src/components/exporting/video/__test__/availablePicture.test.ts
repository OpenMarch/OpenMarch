import { beforeEach, describe, expect, it } from "vitest";
import { useExportOptionsStore } from "../../exportOptionsStore";
import { availablePicture } from "../PictureChoice";

const PRESS_BOX = { kind: "camera", cameraId: "pressBox" } as const;

describe("the picture a video was last made of", () => {
    beforeEach(() =>
        useExportOptionsStore.getState().setVideoPicture({ kind: "field" }),
    );

    it("stays when Export closes and its other options reset", () => {
        const store = useExportOptionsStore.getState();
        store.setVideoPicture(PRESS_BOX);
        store.setVideoOptions({ frameRate: 30, showTempo: true });
        store.resetTab("video");
        store.reset();
        expect(useExportOptionsStore.getState().videoPicture).toEqual(
            PRESS_BOX,
        );
        expect(useExportOptionsStore.getState().video.showTempo).toBe(false);
    });

    it("is the 2D field once its camera is gone, not while cameras load", () => {
        expect(availablePicture(PRESS_BOX, [{ id: "pressBox" }], null)).toEqual(
            PRESS_BOX,
        );
        expect(availablePicture(PRESS_BOX, null, null)).toEqual(PRESS_BOX);
        expect(availablePicture(PRESS_BOX, [{ id: "endZone" }], [])).toEqual({
            kind: "field",
        });
    });

    it("is the 2D field when the show has no cuts, not while they load", () => {
        const director = { kind: "director" } as const;
        expect(availablePicture(director, [], [{ id: 1 }])).toEqual(director);
        expect(availablePicture(director, [], null)).toEqual(director);
        expect(availablePicture(director, [], [])).toEqual({ kind: "field" });
    });
});
