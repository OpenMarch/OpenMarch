import { describe, expect, it } from "vitest";
import {
    UNRESOLVED_CAMERA_SHOT,
    basePose,
    cameraAt,
    cinemaPoseSchema,
    cutAt,
    lerpPose,
    parseCinemaShotJson,
    resolveCameraRigs,
    type CameraPose,
    type CameraRig,
    type CinemaContext,
    type CinemaShot,
} from "../../index";

const footprint = { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 };
const ctx: CinemaContext = {
    footprint,
    stepMeters: 0.5715,
    aspect: 16 / 9,
    subjectPoints: () => [
        { x: -10, z: -30 },
        { x: 10, z: -20 },
    ],
};

/** A 3D View camera with everything a saved view can carry. */
const fullPose: CameraPose = {
    position: [12, 8, 30],
    target: [0, 1, -20],
    fovDeg: 32,
    rollDeg: -7.5,
    lens: "eye",
    eyeWidthDeg: 110,
    focus: { fStop: 2.8, on: { kind: "performer", marcherId: 4 } },
};

const shot = (id: string, overrides: Partial<CinemaShot>): CinemaShot => ({
    id,
    startMs: 0,
    rig: { kind: "builtin", id: "pressBox" },
    subject: { kind: "band" },
    tightness: "medium",
    move: "hold",
    transition: "cut",
    ...overrides,
});

describe("cinemaPoseSchema", () => {
    it("keeps a pose's roll, lens, eye width and focus through JSON", () => {
        expect(
            cinemaPoseSchema.parse(JSON.parse(JSON.stringify(fullPose))),
        ).toEqual(fullPose);
    });

    it("refuses a pose with no field of view", () => {
        expect(
            cinemaPoseSchema.safeParse({ ...fullPose, fovDeg: 0 }).success,
        ).toBe(false);
    });
});

describe("parseCinemaShotJson", () => {
    it("reads a cut's empty object", () => {
        expect(parseCinemaShotJson("{}")).toEqual({});
    });

    it("keeps fields a later build adds", () => {
        expect(parseCinemaShotJson('{"subject":{"kind":"band"}}')).toEqual({
            subject: { kind: "band" },
        });
    });

    it("refuses malformed JSON and bad rigs", () => {
        expect(parseCinemaShotJson("{")).toBeUndefined();
        expect(parseCinemaShotJson("[]")).toBeUndefined();
        expect(
            parseCinemaShotJson('{"rig":{"kind":"builtin","id":"blimp"}}'),
        ).toBeUndefined();
    });
});

describe("resolveCameraRigs", () => {
    const cameras = new Map<string, CameraRig>([
        ["view-1", { rig: { kind: "pose", pose: fullPose } }],
        [
            "yard",
            {
                rig: { kind: "builtin", id: "yard25" },
                rigSettings: { side: 2, heightM: 30 },
            },
        ],
    ]);
    const lookup = (id: string) => cameras.get(id);

    it("replaces a camera with its rig before cameraAt runs", () => {
        const shots = [
            shot("a", { rig: { kind: "camera", id: "view-1" } }),
            shot("b", { startMs: 4000, rig: { kind: "camera", id: "yard" } }),
        ];
        const resolved = resolveCameraRigs(shots, lookup);
        expect(resolved[0]!.rig).toEqual({ kind: "pose", pose: fullPose });
        expect(resolved[1]!.rig).toEqual({ kind: "builtin", id: "yard25" });
        expect(resolved[1]!.rigSettings).toEqual({ side: 2, heightM: 30 });
        // Same frames as the same shots built with the rigs in place
        const inPlace = [
            shot("a", { rig: { kind: "pose", pose: fullPose } }),
            shot("b", {
                startMs: 4000,
                rig: { kind: "builtin", id: "yard25" },
                rigSettings: { side: 2, heightM: 30 },
            }),
        ];
        for (const ms of [0, 1000, 4000, 9000])
            expect(cameraAt(ms, resolved, ctx)).toEqual(
                cameraAt(ms, inPlace, ctx),
            );
        // The input is untouched
        expect(shots[0]!.rig).toEqual({ kind: "camera", id: "view-1" });
    });

    it("lets a shot's own rig settings override the camera's", () => {
        const [resolved] = resolveCameraRigs(
            [
                shot("a", {
                    rig: { kind: "camera", id: "yard" },
                    rigSettings: { yardLine: 30 },
                }),
            ],
            lookup,
        );
        expect(resolved!.rigSettings).toEqual({
            side: 2,
            heightM: 30,
            yardLine: 30,
        });
    });

    it("plays the fallback wide shot for a camera it can't find", () => {
        const [resolved] = resolveCameraRigs(
            [
                shot("a", {
                    rig: { kind: "camera", id: "gone" },
                    rigSettings: { side: 2 },
                    tightness: "closeUp",
                }),
            ],
            lookup,
        );
        expect(resolved).toMatchObject(UNRESOLVED_CAMERA_SHOT);
        expect(resolved!.rigSettings).toBeUndefined();
    });

    it("leaves built-in and pose rigs alone", () => {
        const shots = [
            shot("a", {}),
            shot("b", { rig: { kind: "pose", pose: fullPose } }),
        ];
        const resolved = resolveCameraRigs(shots, lookup);
        expect(resolved[0]).toBe(shots[0]);
        expect(resolved[1]).toBe(shots[1]);
    });
});

describe("a camera rig cameraAt never sees", () => {
    it("frames the band wide from the press box when left unresolved", () => {
        const unresolved = shot("a", { rig: { kind: "camera", id: "gone" } });
        expect(basePose(unresolved, 0, ctx)).toEqual(
            basePose(shot("a", { ...UNRESOLVED_CAMERA_SHOT }), 0, ctx),
        );
    });
});

describe("cutAt", () => {
    const cuts = [
        { startMs: 1000, camera: "a" },
        { startMs: 4000, camera: "b" },
        { startMs: 4000.5, camera: "c" },
        { startMs: 9000, camera: "d" },
    ];

    it("plays the last cut at or before the time", () => {
        expect(cutAt(1000, cuts)?.camera).toBe("a");
        expect(cutAt(3999, cuts)?.camera).toBe("a");
        expect(cutAt(4000, cuts)?.camera).toBe("b");
        expect(cutAt(5000, cuts)?.camera).toBe("c");
        expect(cutAt(99999, cuts)?.camera).toBe("d");
    });

    it("opens on the first cut before it starts", () => {
        expect(cutAt(0, cuts)?.camera).toBe("a");
    });

    it("gives the same cut in any scrub order", () => {
        const times = [8000, 100, 4000, 9500, 3000];
        const forward = times.map((t) => cutAt(t, cuts)?.camera);
        const backward = [...times].reverse().map((t) => cutAt(t, cuts));
        expect(backward.reverse().map((c) => c?.camera)).toEqual(forward);
    });

    it("is null with no cuts", () => {
        expect(cutAt(0, [])).toBeNull();
    });
});

describe("lerpPose with roll, lens and focus", () => {
    const level: CameraPose = {
        position: [0, 10, 0],
        target: [0, 0, -10],
        fovDeg: 40,
    };

    it("turns the roll the short way round", () => {
        const a = { ...level, rollDeg: 170 };
        const b = { ...level, rollDeg: -170 };
        expect(lerpPose(a, b, 0.5).rollDeg).toBeCloseTo(180);
        expect(lerpPose(level, { ...level, rollDeg: 20 }, 0.5).rollDeg).toBe(
            10,
        );
    });

    it("leaves roll out between two level poses", () => {
        expect(lerpPose(level, level, 0.5)).not.toHaveProperty("rollDeg");
    });

    it("takes the lens and focus of the nearer pose", () => {
        expect(lerpPose(level, fullPose, 0.25).lens).toBeUndefined();
        expect(lerpPose(level, fullPose, 0.75)).toMatchObject({
            lens: "eye",
            eyeWidthDeg: 110,
            focus: fullPose.focus,
        });
    });
});
