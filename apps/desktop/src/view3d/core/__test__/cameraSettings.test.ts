// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Vector3Tuple } from "three";
import {
    resolveCameras,
    type SavedCamera,
    type ViewCamera,
} from "../cameraList";
import type { CameraSeat } from "../types";
import {
    aimOf,
    blurScalePx,
    depthOfField,
    camerasFile,
    camerasFileName,
    focalLengthFromFov,
    fovFromFocalLength,
    parseCamerasFile,
    restoreVenueCameras,
    targetFromAim,
} from "../cameraSettings";

describe("lens", () => {
    it("reads a field of view as a full-frame focal length and back", () => {
        // A 50 mm lens on full frame takes in about 27° top to bottom.
        expect(fovFromFocalLength(50)).toBeCloseTo(26.99, 2);
        expect(focalLengthFromFov(fovFromFocalLength(85))).toBeCloseTo(85, 9);
    });
});

describe("aim", () => {
    const eye: Vector3Tuple = [10, 20, 30];

    it("pans toward side 2 from looking at the back of the field", () => {
        expect(aimOf(eye, [10, 20, 0]).panDeg).toBeCloseTo(0);
        expect(aimOf(eye, [40, 20, 30]).panDeg).toBeCloseTo(90);
        expect(aimOf(eye, [-20, 20, 30]).panDeg).toBeCloseTo(-90);
        expect(aimOf(eye, [10, 0, 10]).tiltDeg).toBeCloseTo(-45);
    });

    it("turns the look-at point about the camera and keeps the distance", () => {
        const target: Vector3Tuple = [0, 0, -20];
        const aim = aimOf(eye, target);
        const back = targetFromAim(eye, aim);
        back.forEach((v, i) => expect(v).toBeCloseTo(target[i], 9));
        const turned = targetFromAim(eye, { ...aim, panDeg: aim.panDeg + 30 });
        expect(aimOf(eye, turned).distance).toBeCloseTo(aim.distance, 9);
        expect(aimOf(eye, turned).tiltDeg).toBeCloseTo(aim.tiltDeg, 9);
    });
});

describe("focus", () => {
    it("blurs nothing at the focus and more at a wider aperture", () => {
        const wide = blurScalePx(85, 1.8, 10, 1000);
        const narrow = blurScalePx(85, 11, 10, 1000);
        expect(wide).toBeGreaterThan(narrow * 5);
        // 85 mm at f/1.8 on 10 m: about 0.4 mm on the sensor, ~17 px of 1000.
        expect(wide).toBeCloseTo(16.9, 0);
    });

    it("gives the range that looks sharp, which widens as the lens stops down", () => {
        const portrait = depthOfField(85, 1.8, 10);
        expect(portrait.near).toBeLessThan(10);
        expect(portrait.far).toBeGreaterThan(10);
        expect(portrait.far - portrait.near).toBeLessThan(1.5);
        const stopped = depthOfField(85, 11, 10);
        expect(stopped.far - stopped.near).toBeGreaterThan(
            portrait.far - portrait.near,
        );
        // A wide lens focused far is sharp to the horizon.
        expect(depthOfField(24, 8, 50).far).toBe(Infinity);
    });
});

/** The window's field of view and the venue's eye width, for cameras without their own. */
const DEFAULTS = { fovDeg: 45, eyeWidthDeg: 105 };

describe("cameras file", () => {
    const cameras: ViewCamera[] = [
        {
            id: "pressBox",
            labelKey: "view3d.camera.pressBox",
            kind: "seat",
            position: [0, 15, 40],
            target: [0, 0, -25],
        },
        {
            id: "view1",
            labelKey: "",
            name: "Drum major",
            kind: "saved",
            position: [1, 2, 3],
            target: [4, 5, 6],
            fovDeg: 30,
            rollDeg: 5,
            follow: { marcherId: 3, mode: "third" },
        },
    ];

    it("writes every camera as a full view and reads it back", () => {
        const file = camerasFile(
            cameras,
            "hs",
            (c) => c.name ?? "Press box",
            DEFAULTS,
        );
        // Each says what it shows through: a seat is Camera unless picked.
        expect(file.cameras[0]).toEqual({
            kind: "view",
            id: "pressBox",
            name: "Press box",
            position: [0, 15, 40],
            target: [0, 0, -25],
            fovDeg: 45,
            lens: "camera",
        });
        expect(file.cameras[1]).toMatchObject({ lens: "camera" });
        expect(file.cameras[1]).not.toHaveProperty("eyeWidthDeg");
        const read = parseCamerasFile(JSON.stringify(file));
        expect(read).toEqual({ ok: true, cameras: file.cameras, venue: "hs" });
    });

    describe("lenses and the venue's own cameras", () => {
        const venue: CameraSeat[] = [
            {
                id: "pressBox",
                labelKey: "view3d.camera.pressBox",
                kind: "seat",
                position: [0, 15, 40],
                target: [0, 0, -25],
            },
            {
                id: "floor",
                labelKey: "view3d.camera.floor",
                kind: "floor",
                position: [10, 1.7, 5],
                target: [0, 1, -20],
            },
            {
                id: "topDown",
                labelKey: "view3d.camera.topDown",
                kind: "topDown",
                position: [0, 80, -25],
                target: [0, 0, -25],
            },
        ];
        const own: Record<string, string> = {
            pressBox: "Press box",
            floor: "Floor",
            topDown: "Top down",
        };
        const label = (c: ViewCamera) => c.name ?? own[c.id] ?? c.id;
        const roundTrip = (saved: SavedCamera[]) => {
            const file = camerasFile(
                resolveCameras(venue, saved),
                "hs",
                label,
                DEFAULTS,
            );
            const read = parseCamerasFile(JSON.stringify(file));
            if (!read.ok) throw new Error(read.reason);
            return {
                file,
                restored: restoreVenueCameras(
                    read.cameras,
                    venue,
                    label,
                    DEFAULTS,
                ),
            };
        };

        it("exports each lens type and eye width and imports them back onto the same cameras", () => {
            const saved: SavedCamera[] = [
                { kind: "kit", id: "pressBox" },
                {
                    kind: "kit",
                    id: "floor",
                    name: "Drum major",
                    lens: "eye",
                    eyeWidthDeg: 120,
                },
                { kind: "kit", id: "topDown", lens: "eye", eyeWidthDeg: 80 },
                {
                    kind: "view",
                    id: "view1",
                    name: "Corner",
                    position: [1, 2, 3],
                    target: [4, 5, 6],
                    fovDeg: 30,
                    lens: "eye",
                    eyeWidthDeg: 60,
                },
            ];
            const { file, restored } = roundTrip(saved);
            expect(file.cameras.map((c) => c.kind)).toEqual([
                "view",
                "view",
                "view",
                "view",
            ]);
            expect(file.cameras.map((c) => c.lens)).toEqual([
                "camera",
                "eye",
                "eye",
                "eye",
            ]);
            expect(file.cameras.map((c) => c.eyeWidthDeg)).toEqual([
                undefined,
                120,
                80,
                60,
            ]);
            expect(restored).toEqual(saved);
        });

        it("brings an automatic type and the venue's width back as automatic", () => {
            const saved: SavedCamera[] = [
                { kind: "kit", id: "pressBox" },
                { kind: "kit", id: "topDown" },
            ];
            const { file, restored } = roundTrip(saved);
            expect(file.cameras[0]).toMatchObject({ lens: "camera" });
            expect(file.cameras[0]).not.toHaveProperty("eyeWidthDeg");
            expect(file.cameras[1]).toMatchObject({ lens: "camera" });
            expect(restored).toEqual(saved);
        });

        it("keeps a venue camera moved in the file as a view, with its type", () => {
            const { file } = roundTrip([
                { kind: "kit", id: "pressBox", lens: "camera" },
            ]);
            const moved = {
                ...file,
                cameras: [{ ...file.cameras[0], position: [0, 16, 40] }],
            };
            const read = parseCamerasFile(JSON.stringify(moved));
            if (!read.ok) throw new Error(read.reason);
            expect(
                restoreVenueCameras(read.cameras, venue, label, DEFAULTS),
            ).toEqual([
                {
                    kind: "view",
                    id: "pressBox",
                    name: "Press box",
                    position: [0, 16, 40],
                    target: [0, 0, -25],
                    fovDeg: 45,
                    // Camera, which a view has anyway, isn't stored.
                },
            ]);
        });

        it("keeps a picked Human eye on a seat moved in the file, as a view", () => {
            const { file } = roundTrip([
                { kind: "kit", id: "pressBox", lens: "eye" },
            ]);
            const read = parseCamerasFile(
                JSON.stringify({
                    ...file,
                    cameras: [{ ...file.cameras[0], position: [0, 16, 40] }],
                }),
            );
            if (!read.ok) throw new Error(read.reason);
            const [moved] = restoreVenueCameras(
                read.cameras,
                venue,
                label,
                DEFAULTS,
            );
            expect(moved).toMatchObject({ kind: "view", lens: "eye" });
            // The venue's width isn't stored as the camera's own.
            expect(moved).not.toHaveProperty("eyeWidthDeg");
        });

        it("reads a file from before lenses", () => {
            // As an export wrote it before cameras had a lens.
            const old = {
                format: "openmarch.cameras",
                version: 1,
                venue: "hs",
                axes: "Meters.",
                cameras: [
                    {
                        kind: "view",
                        id: "pressBox",
                        name: "Press box",
                        position: [0, 15, 40],
                        target: [0, 0, -25],
                        fovDeg: 45,
                    },
                    {
                        kind: "view",
                        id: "view1",
                        name: "Corner",
                        position: [1, 2, 3],
                        target: [4, 5, 6],
                        fovDeg: 30,
                    },
                ],
            };
            const read = parseCamerasFile(JSON.stringify(old));
            if (!read.ok) throw new Error(read.reason);
            expect(read.cameras.every((c) => !("lens" in c))).toBe(true);
            expect(
                restoreVenueCameras(read.cameras, venue, label, DEFAULTS),
            ).toEqual([{ kind: "kit", id: "pressBox" }, old.cameras[1]]);
        });

        it("rejects a width past the limits", () => {
            const { file } = roundTrip([{ kind: "kit", id: "pressBox" }]);
            const bad = {
                ...file,
                cameras: [{ ...file.cameras[0], eyeWidthDeg: 200 }],
            };
            expect(parseCamerasFile(JSON.stringify(bad))).toEqual({
                ok: false,
                reason: "invalid",
            });
        });

        it("rejects a lens it doesn't know", () => {
            const { file } = roundTrip([{ kind: "kit", id: "pressBox" }]);
            const bad = {
                ...file,
                cameras: [{ ...file.cameras[0], lens: "fisheye" }],
            };
            expect(parseCamerasFile(JSON.stringify(bad))).toEqual({
                ok: false,
                reason: "invalid",
            });
        });
    });

    it("says why a file can't be imported", () => {
        expect(parseCamerasFile("{")).toEqual({ ok: false, reason: "notJson" });
        expect(parseCamerasFile('{"a":1}')).toEqual({
            ok: false,
            reason: "notCameras",
        });
        expect(
            parseCamerasFile(
                JSON.stringify({
                    format: "openmarch.cameras",
                    version: 1,
                    cameras: [{ kind: "view", id: "a", name: "A" }],
                }),
            ),
        ).toEqual({ ok: false, reason: "invalid" });
    });

    it("names the file after the show", () => {
        expect(camerasFileName("Fall show.dots")).toBe(
            "Fall show cameras.json",
        );
        expect(camerasFileName(undefined)).toBe("OpenMarch cameras.json");
    });
});
