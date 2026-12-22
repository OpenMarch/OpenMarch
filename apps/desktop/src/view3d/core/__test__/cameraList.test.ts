// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CameraSeat } from "../types";
import {
    cameraLens,
    cameraListSchema,
    EYE_WIDTH_MAX_DEG,
    EYE_WIDTH_MIN_DEG,
    isAtPersonEye,
    followFields,
    normalizeRoll,
    defaultCameraList,
    EMPTY_SHOW_CAMERAS,
    parseShowCamerasJson,
    showCamerasSchema,
    withVenueCameras,
    editCameraList,
    MAX_CAMERAS,
    newCameraId,
    newCameraName,
    resolveCameras,
    type SavedCamera,
    type ViewPose,
} from "../cameraList";

const seat = (id: string): CameraSeat => ({
    id,
    labelKey: `view3d.camera.${id}`,
    kind: "seat",
    position: [0, 10, 20],
    target: [0, 0, -20],
});
const kitCameras = [seat("pressBox"), seat("frontRow"), seat("topDown")];
const pose: ViewPose = {
    position: [1.23456, 2, 3],
    target: [4, 5, 6.0004],
    fovDeg: 50,
};

describe("resolveCameras", () => {
    it("lists the kit's defaults when the show has no list", () => {
        expect(resolveCameras(kitCameras, undefined)).toEqual(kitCameras);
    });

    it("follows the show's order, names and saved views, and skips missing kit cameras", () => {
        const saved: SavedCamera[] = [
            {
                kind: "view",
                id: "view1",
                name: "Drum major",
                position: [1, 2, 3],
                target: [4, 5, 6],
                fovDeg: 40,
            },
            { kind: "kit", id: "topDown", name: "Overhead" },
            { kind: "kit", id: "gone" },
            { kind: "kit", id: "pressBox" },
        ];
        const cameras = resolveCameras(kitCameras, saved);
        expect(cameras.map((c) => c.id)).toEqual([
            "view1",
            "topDown",
            "pressBox",
        ]);
        expect(cameras[0]).toMatchObject({
            kind: "saved",
            name: "Drum major",
            position: [1, 2, 3],
            fovDeg: 40,
        });
        expect(cameras[1]).toMatchObject({
            name: "Overhead",
            labelKey: "view3d.camera.topDown",
        });
        expect(cameras[2].name).toBeUndefined();
    });

    it("lists nothing for an empty list", () => {
        expect(resolveCameras(kitCameras, [])).toEqual([]);
    });
});

describe("editCameraList", () => {
    const list = defaultCameraList(kitCameras);

    it("adds a saved view at the end, rounded to millimeters", () => {
        const next = editCameraList(list, {
            kind: "add",
            id: "view1",
            name: " Camera 1 ",
            pose,
        });
        expect(next).toHaveLength(4);
        expect(next[3]).toEqual({
            kind: "view",
            id: "view1",
            name: "Camera 1",
            position: [1.235, 2, 3],
            target: [4, 5, 6],
            fovDeg: 50,
        });
    });

    it("doesn't add past the limit", () => {
        let full: SavedCamera[] = [];
        for (let i = 0; i < MAX_CAMERAS; i++)
            full = editCameraList(full, {
                kind: "add",
                id: newCameraId(full),
                name: "x",
                pose,
            });
        expect(full).toHaveLength(MAX_CAMERAS);
        expect(
            editCameraList(full, { kind: "add", id: "extra", name: "x", pose }),
        ).toHaveLength(MAX_CAMERAS);
    });

    it("moves a camera to a place in the list", () => {
        const ids = list.map((c) => c.id);
        const moved = (id: string, index: number) =>
            editCameraList(list, { kind: "moveTo", id, index }).map(
                (c) => c.id,
            );
        expect(moved(ids[0], 2)).toEqual([ids[1], ids[2], ids[0]]);
        expect(moved(ids[2], 0)).toEqual([ids[2], ids[0], ids[1]]);
        expect(moved(ids[1], 99)).toEqual([ids[0], ids[2], ids[1]]);
        expect(moved("gone", 0)).toEqual(ids);
    });

    it("adds a duplicate right after its original", () => {
        const next = editCameraList(list, {
            kind: "add",
            id: "view1",
            name: "Front row copy",
            pose,
            after: list[1].id,
        });
        expect(next.map((c) => c.id)).toEqual([
            list[0].id,
            list[1].id,
            "view1",
            list[2].id,
        ]);
        // An unknown original puts it last.
        expect(
            editCameraList(list, {
                kind: "add",
                id: "view1",
                name: "x",
                pose,
                after: "gone",
            })[3].id,
        ).toBe("view1");
    });

    it("renames, and an empty name gives a default camera its label back", () => {
        const named = editCameraList(list, {
            kind: "rename",
            id: "frontRow",
            name: "Judges",
        });
        expect(named[1]).toEqual({
            kind: "kit",
            id: "frontRow",
            name: "Judges",
        });
        expect(
            editCameraList(named, {
                kind: "rename",
                id: "frontRow",
                name: " ",
            })[1],
        ).toEqual({ kind: "kit", id: "frontRow" });
    });

    it("keeps a saved view's name when renamed to nothing", () => {
        const added = editCameraList([], {
            kind: "add",
            id: "view1",
            name: "Mine",
            pose,
        });
        expect(
            editCameraList(added, { kind: "rename", id: "view1", name: "" })[0],
        ).toMatchObject({ name: "Mine" });
    });

    it("turns a default camera into a saved view with its label on setView", () => {
        const next = editCameraList(
            list,
            { kind: "setView", id: "pressBox", pose },
            () => "Press box",
        );
        expect(next[0]).toMatchObject({
            kind: "view",
            id: "pressBox",
            name: "Press box",
            fovDeg: 50,
        });
        expect(next.slice(1)).toEqual(list.slice(1));
    });

    it("stores roll and follow, and setView without follow makes a fixed camera again", () => {
        const following = editCameraList([], {
            kind: "add",
            id: "view1",
            name: "Drum major",
            pose: { ...pose, rollDeg: 370 },
            follow: { marcherId: 7, mode: "pov" },
        });
        expect(following[0]).toMatchObject({
            rollDeg: 10,
            follow: { marcherId: 7, mode: "pov" },
        });
        expect(cameraListSchema.safeParse(following).success).toBe(true);
        const fixed = editCameraList(following, {
            kind: "setView",
            id: "view1",
            pose,
        });
        expect(fixed[0]).not.toHaveProperty("follow");
        // Level is the default, so a zero roll isn't stored.
        expect(fixed[0]).not.toHaveProperty("rollDeg");
        const resolved = resolveCameras([], following)[0];
        expect(resolved).toMatchObject({
            rollDeg: 10,
            follow: { marcherId: 7, mode: "pov" },
        });
    });

    it("stores focus, clamping the f-stop, and drops it when set to none", () => {
        const focused = editCameraList([], {
            kind: "add",
            id: "view1",
            name: "Soloist",
            pose,
            focus: { fStop: 0.5, on: { kind: "performer", marcherId: 4 } },
        });
        expect(focused[0]).toMatchObject({
            focus: { fStop: 0.95, on: { kind: "performer", marcherId: 4 } },
        });
        expect(cameraListSchema.safeParse(focused).success).toBe(true);
        expect(resolveCameras([], focused)[0].focus).toEqual({
            fStop: 0.95,
            on: { kind: "performer", marcherId: 4 },
        });
        const sharp = editCameraList(focused, {
            kind: "setView",
            id: "view1",
            pose,
            focus: null,
        });
        expect(sharp[0]).not.toHaveProperty("focus");
    });

    it("moves within bounds and removes", () => {
        expect(
            editCameraList(list, { kind: "move", id: "topDown", by: -1 }).map(
                (c) => c.id,
            ),
        ).toEqual(["pressBox", "topDown", "frontRow"]);
        expect(
            editCameraList(list, { kind: "move", id: "pressBox", by: -1 }),
        ).toEqual(list);
        expect(
            editCameraList(list, { kind: "remove", id: "frontRow" }).map(
                (c) => c.id,
            ),
        ).toEqual(["pressBox", "topDown"]);
    });
});

describe("new camera ids and names", () => {
    it("picks the first free number", () => {
        expect(
            newCameraId([
                { kind: "kit", id: "view1" },
                { kind: "kit", id: "view3" },
            ]),
        ).toBe("view2");
        // An id a cut still names is skipped, so the cut keeps reading Missing camera
        expect(
            newCameraId([{ kind: "kit", id: "view1" }], ["view2", null]),
        ).toBe("view3");
        expect(
            newCameraName(["Camera 1", "Press box"], (n) => `Camera ${n}`),
        ).toBe("Camera 2");
    });
});

describe("the show's cameras", () => {
    it("rejects duplicate ids", () => {
        expect(
            cameraListSchema.safeParse([
                { kind: "kit", id: "pressBox" },
                { kind: "kit", id: "pressBox" },
            ]).success,
        ).toBe(false);
    });

    it("keeps a list per venue, and goes back to defaults by removing it", () => {
        const list: SavedCamera[] = [{ kind: "kit", id: "pressBox" }];
        const hs = withVenueCameras(EMPTY_SHOW_CAMERAS, "hs", { list });
        const both = withVenueCameras(hs, "gym", { list: [] });
        expect(Object.keys(both.venues)).toEqual(["hs", "gym"]);
        expect(showCamerasSchema.parse(both)).toEqual(both);
        expect(
            withVenueCameras(
                withVenueCameras(both, "gym", undefined),
                "hs",
                undefined,
            ),
        ).toEqual(EMPTY_SHOW_CAMERAS);
    });

    it("reads stored JSON, and ignores what doesn't match", () => {
        const hs = withVenueCameras(EMPTY_SHOW_CAMERAS, "hs", { list: [] });
        expect(parseShowCamerasJson(JSON.stringify(hs))).toEqual(hs);
        expect(parseShowCamerasJson("not json")).toBeUndefined();
        expect(
            parseShowCamerasJson(
                JSON.stringify({
                    version: 1,
                    venues: { hs: { list: [{ kind: "view", id: "v" }] } },
                }),
            ),
        ).toBeUndefined();
    });

    it("keeps a venue a newer build added, through this build's saves", () => {
        const list: SavedCamera[] = [{ kind: "kit", id: "pressBox" }];
        const stored = parseShowCamerasJson(
            JSON.stringify({
                version: 1,
                venues: { hs: { list }, futureDome: { list } },
            }),
        );
        expect(stored?.venues.hs).toEqual({ list });
        const saved = withVenueCameras(stored!, "gym", { list: [] });
        expect(Object.keys(saved.venues).sort()).toEqual(
            ["futureDome", "gym", "hs"].sort(),
        );
    });

    it("drops the camera profile a fork build stored with a list", () => {
        const list: SavedCamera[] = [{ kind: "kit", id: "pressBox" }];
        const profile = {
            id: "p1",
            name: "Home stadium",
            updatedAt: "2026-10-16T00:00:00.000Z",
            cameras: list,
        };
        expect(
            parseShowCamerasJson(
                JSON.stringify({
                    version: 1,
                    venues: { hs: { list, profile } },
                }),
            ),
        ).toEqual({ version: 1, venues: { hs: { list } } });
    });
});

describe("normalizeRoll", () => {
    it("wraps into -180..180 and drops non-numbers", () => {
        expect(normalizeRoll(190)).toBe(-170);
        expect(normalizeRoll(-190)).toBe(170);
        expect(normalizeRoll(45.678)).toBe(45.68);
        expect(normalizeRoll(Number.NaN)).toBe(0);
        expect(Object.is(normalizeRoll(-0), 0)).toBe(true);
    });
});

describe("followFields", () => {
    it("wraps, clamps and rounds a follow camera's aim, dropping defaults", () => {
        expect(
            followFields({
                marcherId: 3,
                mode: "third",
                angleDeg: 450,
                tiltDeg: 99,
                distanceM: 12.34567,
            }),
        ).toEqual({
            marcherId: 3,
            mode: "third",
            angleDeg: 90,
            tiltDeg: 85,
            distanceM: 12.346,
        });
        expect(
            followFields({
                marcherId: 3,
                mode: "pov",
                angleDeg: 0,
                distanceM: 5,
            }),
        ).toEqual({ marcherId: 3, mode: "pov" });
        expect(
            followFields({ marcherId: 3, mode: "third", angleDeg: -180 })
                .angleDeg,
        ).toBe(180);
    });
});

describe("camera lens", () => {
    const at = (kind: CameraSeat["kind"]): CameraSeat => ({
        ...seat(kind),
        kind,
    });

    it("is Camera on every camera by default; Human eye is opt-in", () => {
        expect(isAtPersonEye(at("seat"))).toBe(true);
        expect(isAtPersonEye(at("topDown"))).toBe(false);
        expect(cameraLens(at("seat"))).toBe("camera");
        expect(cameraLens(at("floor"))).toBe("camera");
        expect(cameraLens(at("topDown"))).toBe("camera");
        expect(cameraLens(at("aerial"))).toBe("camera");
        expect(cameraLens(at("saved"))).toBe("camera");
    });

    it("uses a picked type on every camera, top-down and saved views included", () => {
        expect(cameraLens({ kind: "seat", lens: "camera" })).toBe("camera");
        expect(cameraLens({ kind: "floor", lens: "eye" })).toBe("eye");
        expect(cameraLens({ kind: "topDown", lens: "eye" })).toBe("eye");
        expect(cameraLens({ kind: "aerial", lens: "eye" })).toBe("eye");
        expect(cameraLens({ kind: "saved", lens: "eye" })).toBe("eye");
    });

    it("lets a top-down camera store Human eye and keep it a venue camera", () => {
        const picked = editCameraList(defaultCameraList(kitCameras), {
            kind: "setLens",
            id: "topDown",
            lens: "eye",
        });
        expect(picked[2]).toEqual({ kind: "kit", id: "topDown", lens: "eye" });
        const overhead = { ...seat("topDown"), kind: "topDown" as const };
        const [shown] = resolveCameras([overhead], picked.slice(2));
        expect(shown.kind).toBe("topDown");
        expect(cameraLens(shown)).toBe("eye");
    });

    it("stores a picked lens, and picking automatic again removes it", () => {
        const list = defaultCameraList(kitCameras);
        const picked = editCameraList(list, {
            kind: "setLens",
            id: "frontRow",
            lens: "camera",
        });
        expect(picked[1]).toEqual({
            kind: "kit",
            id: "frontRow",
            lens: "camera",
        });
        expect(picked[0]).toEqual({ kind: "kit", id: "pressBox" });
        const cleared = editCameraList(picked, {
            kind: "setLens",
            id: "frontRow",
            lens: null,
        });
        expect(cleared[1]).toEqual({ kind: "kit", id: "frontRow" });
        expect("lens" in cleared[1]).toBe(false);
    });

    it("keeps the lens through a rename back to the default name", () => {
        const list: SavedCamera[] = [
            { kind: "kit", id: "frontRow", name: "Judges", lens: "camera" },
        ];
        expect(
            editCameraList(list, { kind: "rename", id: "frontRow", name: "" }),
        ).toEqual([{ kind: "kit", id: "frontRow", lens: "camera" }]);
    });

    it("round-trips a stored lens through the show's JSON, on kit and view entries", () => {
        const show = withVenueCameras(EMPTY_SHOW_CAMERAS, "hs", {
            list: [
                { kind: "kit", id: "frontRow", lens: "camera" },
                {
                    kind: "view",
                    id: "view1",
                    name: "Up high",
                    position: [1, 2, 3],
                    target: [4, 5, 6],
                    fovDeg: 40,
                    lens: "eye",
                },
            ],
        });
        const back = parseShowCamerasJson(JSON.stringify(show));
        expect(back).toEqual(show);
        const cameras = resolveCameras(kitCameras, back!.venues.hs!.list);
        expect(cameras[0].lens).toBe("camera");
        expect(cameraLens(cameras[0])).toBe("camera");
        expect(cameras[1].lens).toBe("eye");
        expect(cameraLens(cameras[1])).toBe("eye");
    });

    it("reads older lists without the field, and they stay automatic", () => {
        const older = JSON.stringify({
            version: 1,
            venues: {
                hs: {
                    list: [
                        { kind: "kit", id: "frontRow", name: "Judges" },
                        { kind: "kit", id: "topDown" },
                    ],
                },
            },
        });
        const show = parseShowCamerasJson(older);
        expect(show).toBeDefined();
        const cameras = resolveCameras(kitCameras, show!.venues.hs!.list);
        expect(cameras.map((c) => c.lens)).toEqual([undefined, undefined]);
        expect(cameras.map(cameraLens)).toEqual(["camera", "camera"]);
        // No lens is written for cameras the user didn't touch.
        expect(JSON.stringify(show)).not.toContain("lens");
    });

    it("rejects a lens it doesn't know", () => {
        expect(
            cameraListSchema.safeParse([
                { kind: "kit", id: "frontRow", lens: "fisheye" },
            ]).success,
        ).toBe(false);
    });
});

describe("Human eye width", () => {
    it("is stored only once set, kept within the limits, and cleared by null", () => {
        const list = defaultCameraList(kitCameras);
        const set = editCameraList(list, {
            kind: "setEyeWidth",
            id: "frontRow",
            widthDeg: 88.04,
        });
        // A seat stays a venue camera.
        expect(set[1]).toEqual({
            kind: "kit",
            id: "frontRow",
            eyeWidthDeg: 88,
        });
        expect(set[0]).toEqual({ kind: "kit", id: "pressBox" });
        expect(
            editCameraList(list, {
                kind: "setEyeWidth",
                id: "frontRow",
                widthDeg: 400,
            })[1],
        ).toEqual({
            kind: "kit",
            id: "frontRow",
            eyeWidthDeg: EYE_WIDTH_MAX_DEG,
        });
        expect(
            editCameraList(list, {
                kind: "setEyeWidth",
                id: "frontRow",
                widthDeg: 1,
            })[1],
        ).toEqual({
            kind: "kit",
            id: "frontRow",
            eyeWidthDeg: EYE_WIDTH_MIN_DEG,
        });
        const cleared = editCameraList(set, {
            kind: "setEyeWidth",
            id: "frontRow",
            widthDeg: null,
        });
        expect(cleared[1]).toEqual({ kind: "kit", id: "frontRow" });
    });

    it("round-trips through the show's JSON and reaches the shown camera", () => {
        const show = withVenueCameras(EMPTY_SHOW_CAMERAS, "hs", {
            list: [
                { kind: "kit", id: "frontRow", eyeWidthDeg: 120 },
                {
                    kind: "view",
                    id: "view1",
                    name: "Up high",
                    position: [1, 2, 3],
                    target: [4, 5, 6],
                    fovDeg: 40,
                    lens: "eye",
                    eyeWidthDeg: 70.5,
                },
            ],
        });
        const back = parseShowCamerasJson(JSON.stringify(show));
        expect(back).toEqual(show);
        const cameras = resolveCameras(kitCameras, back!.venues.hs!.list);
        expect(cameras.map((c) => c.eyeWidthDeg)).toEqual([120, 70.5]);
    });

    it("rejects a width past the limits", () => {
        expect(
            cameraListSchema.safeParse([
                { kind: "kit", id: "frontRow", eyeWidthDeg: 179 },
            ]).success,
        ).toBe(false);
    });
});

describe("a seat camera that becomes a view", () => {
    const kindOf = (camera: SavedCamera) =>
        camera.id === "topDown" ? ("topDown" as const) : ("seat" as const);

    it("keeps a picked Human eye, with its width", () => {
        const list: SavedCamera[] = [
            { kind: "kit", id: "frontRow", lens: "eye", eyeWidthDeg: 90 },
        ];
        const [moved] = editCameraList(
            list,
            { kind: "setView", id: "frontRow", pose },
            () => "Front row",
            kindOf,
        );
        expect(moved).toMatchObject({
            kind: "view",
            name: "Front row",
            lens: "eye",
            eyeWidthDeg: 90,
        });
        expect(cameraLens(resolveCameras(kitCameras, [moved])[0])).toBe("eye");
    });

    it("keeps a picked Camera type, which a view has anyway", () => {
        const [moved] = editCameraList(
            [{ kind: "kit", id: "frontRow", lens: "camera" }],
            { kind: "setView", id: "frontRow", pose },
            () => "Front row",
            kindOf,
        );
        expect(moved.lens).toBeUndefined();
        expect(cameraLens(resolveCameras(kitCameras, [moved])[0])).toBe(
            "camera",
        );
    });

    it("stays Camera from a camera whose automatic type is Camera", () => {
        const [moved] = editCameraList(
            [{ kind: "kit", id: "topDown" }],
            { kind: "setView", id: "topDown", pose },
            () => "Top",
            kindOf,
        );
        expect(moved.lens).toBeUndefined();
    });

    it("keeps a view's picked type when it moves again", () => {
        const view: SavedCamera = {
            kind: "view",
            id: "view1",
            name: "Mine",
            ...pose,
            lens: "eye",
        };
        const [moved] = editCameraList([view], {
            kind: "setView",
            id: "view1",
            pose: { ...pose, fovDeg: 30 },
        });
        expect(moved).toMatchObject({ lens: "eye", fovDeg: 30 });
    });
});

describe("adding a camera", () => {
    it("keeps the Human eye the view shows through, and drops Camera as the default", () => {
        const added = editCameraList([], {
            kind: "add",
            id: "view1",
            name: "Seat",
            pose,
            lens: "eye",
            eyeWidthDeg: 101.23,
        });
        expect(added[0]).toMatchObject({ lens: "eye", eyeWidthDeg: 101.2 });
        const plain = editCameraList([], {
            kind: "add",
            id: "view1",
            name: "Plain",
            pose,
            lens: "camera",
        });
        expect("lens" in plain[0]).toBe(false);
    });
});
