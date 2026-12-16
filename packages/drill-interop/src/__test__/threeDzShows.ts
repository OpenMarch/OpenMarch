/**
 * Test-only: small shows with known geometry, for {@link writeThreeDj} / {@link writeThreeDz}.
 * Every track is in source units (y toward the audience) with one entry per count; every show has
 * a set on count 0 and one on its last count. Positions are computed, never typed by hand, so
 * tests can rely on the radii, counts and step distances each builder names.
 */
import type {
    Synth3dFieldObject,
    Synth3dMarker,
    Synth3dShow,
} from "./threeDzWriter";

type P = { x: number; y: number };

/** One step in source units, at the default 1.6 steps per unit. */
export const STEP = 1 / 1.6;

/** Positions for counts 0..counts, from `at(count)`. */
const track = <T extends P | null>(
    counts: number,
    at: (count: number) => T,
): T[] => Array.from({ length: counts + 1 }, (_, count) => at(count));

const lerp = (a: P, b: P, t: number): P => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
});

/** A point `steps` steps from `p` on each axis. */
const offset = (p: P, xSteps: number, ySteps: number): P => ({
    x: p.x + xSteps * STEP,
    y: p.y + ySteps * STEP,
});

const ORIGIN: P = { x: 0, y: 0 };

/** A show of `markers` with sets on count 0 and its last count. */
function show(markers: Synth3dMarker[]): Synth3dShow {
    const last = Math.max(...markers.map((m) => m.track.length)) - 1;
    return {
        markers,
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: last },
        ],
    };
}

const marcher = (track: (P | null)[], index = 1): Synth3dMarker => ({
    id: String(index),
    kind: "cast",
    label: `T${index}`,
    track,
});

/**
 * An arc of `radiusSteps` about the origin sweeping `sweep` radians over `counts` counts, starting
 * on +x and turning toward +y when `dir` is 1. `fractionAt(count)` is the share of the sweep done.
 */
function arc(
    radiusSteps: number,
    sweep: number,
    dir: 1 | -1,
    counts: number,
    fractionAt: (count: number) => number,
): P[] {
    const r = radiusSteps * STEP;
    return track(counts, (count) => {
        const angle = dir * sweep * fractionAt(count);
        return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
    });
}

/** 1 marcher, 8 counts, (0,0) → (8 steps, 0) at an even pace. */
export function straightShow(): Synth3dShow {
    const end = offset(ORIGIN, 8, 0);
    return show([marcher(track(8, (c) => lerp(ORIGIN, end, c / 8)))]);
}

/** Holds counts 0–4, then 4 steps east in 4 counts. */
export function lateStartShow(): Synth3dShow {
    return show([
        marcher(track(8, (c) => offset(ORIGIN, Math.max(0, c - 4), 0))),
    ]);
}

/** 4 steps east in 3 counts, holds 2, 4 more steps east in 3. */
export function midHoldShow(): Synth3dShow {
    const stepsAt = (c: number) =>
        c <= 3 ? (4 * c) / 3 : c <= 5 ? 4 : 4 + (4 * (c - 5)) / 3;
    return show([marcher(track(8, (c) => offset(ORIGIN, stepsAt(c), 0)))]);
}

/** Holds counts 0–2, a quarter circle of radius 8 steps in 8 counts, then holds to count 12. */
export function holdBothEndsShow(): Synth3dShow {
    const fraction = (c: number) => Math.min(1, Math.max(0, (c - 2) / 8));
    return show([marcher(arc(8, Math.PI / 2, 1, 12, fraction))]);
}

/** A quarter circle of radius 8 steps about the origin in 16 counts at an even pace. */
export function quarterArcShow(dir: 1 | -1): Synth3dShow {
    return show([marcher(arc(8, Math.PI / 2, dir, 16, (c) => c / 16))]);
}

/** A half circle of radius 6 steps about the origin in 24 counts at an even pace. */
export function halfArcShow(dir: 1 | -1): Synth3dShow {
    return show([marcher(arc(6, Math.PI, dir, 24, (c) => c / 24))]);
}

/** Three quarters of a circle (over a half turn), radius 6 steps, 24 counts, even pace. */
export function threeQuarterArcShow(): Synth3dShow {
    return show([marcher(arc(6, (3 * Math.PI) / 2, 1, 24, (c) => c / 24))]);
}

/** A quarter arc of radius 8 steps: half its angle in 4 counts, the other half in 12. */
export function unevenArcShow(): Synth3dShow {
    const fraction = (c: number) => (c <= 4 ? c / 8 : 0.5 + (c - 4) / 24);
    return show([marcher(arc(8, Math.PI / 2, 1, 16, fraction))]);
}

/** 6 steps east (+x) in 6 counts, then 6 steps north (+y) in 6. */
export function cornersShow(): Synth3dShow {
    return show([
        marcher(
            track(12, (c) =>
                c <= 6 ? offset(ORIGIN, c, 0) : offset(ORIGIN, 6, c - 6),
            ),
        ),
    ]);
}

/**
 * 5 marchers on one L-shaped trail, 2 steps apart, one step per count for 16 counts. The trail
 * runs east (+x) along y = 0 to the corner at the origin, then north (+y). T1 leads, starting 2
 * steps before the corner, so every start is on the first leg; T5 starts 10 steps before it and
 * ends 6 past it.
 */
export function followShow(): Synth3dShow {
    const trail = (s: number): P =>
        s <= 0 ? offset(ORIGIN, s, 0) : offset(ORIGIN, 0, s);
    return show(
        [0, 1, 2, 3, 4].map((i) =>
            marcher(
                track(16, (c) => trail(-2 - 2 * i + c)),
                i + 1,
            ),
        ),
    );
}

/**
 * {@link followShow} with its middle member (id 3) written as a performer the cast does not
 * name: the reader keeps it in `show.supplemental`, and it still walks the shared trail.
 */
export function supplementalFollowShow(): Synth3dShow {
    const base = followShow();
    return {
        ...base,
        markers: base.markers.map((m) =>
            m.id === "3"
                ? { id: m.id, kind: "supplemental" as const, track: m.track }
                : m,
        ),
    };
}

/**
 * {@link followShow} whose tail (T5) holds counts 6–8 on the first leg, then walks on one step
 * per count: it stays on the trail and never goes back, but ends 2 steps short of where
 * {@link followShow} puts it (4 steps past the corner).
 */
export function followTailHoldShow(): Synth3dShow {
    const base = followShow();
    const trail = (s: number): P =>
        s <= 0 ? offset(ORIGIN, s, 0) : offset(ORIGIN, 0, s);
    const walked = (c: number) => (c <= 6 ? c : c <= 8 ? 6 : c - 2);
    return {
        ...base,
        markers: base.markers.map((m) =>
            m.id === "5"
                ? { ...m, track: track(16, (c) => trail(-10 + walked(c))) }
                : m,
        ),
    };
}

/**
 * `marchers` marchers walking one trail one step per count for `counts` counts, `spacing` steps
 * apart along it. `trail(s)` is the point `s` steps along the trail. The leader is
 * T`firstIndex` and starts `leadStart` steps along; each marcher behind it starts `spacing`
 * steps earlier and is numbered one higher.
 */
export function trailFollowShow(options: {
    trail: (s: number) => P;
    marchers: number;
    counts: number;
    leadStart: number;
    spacing?: number;
    firstIndex?: number;
}): Synth3dShow {
    const { trail, marchers, counts, leadStart } = options;
    const spacing = options.spacing ?? 2;
    const firstIndex = options.firstIndex ?? 1;
    return show(
        Array.from({ length: marchers }, (_, i) =>
            marcher(
                track(counts, (c) => trail(leadStart - spacing * i + c)),
                firstIndex + i,
            ),
        ),
    );
}

/**
 * 4 marchers on one circle of radius 8 steps about (0, 8 steps), 2 steps of arc apart, one step
 * of arc per count for 8 counts. The trail leaves the origin heading east (+x) and turns toward
 * +y. T4 starts at the origin; T1 leads, starting 6 steps along and ending 14 steps along.
 */
export function arcFollowShow(): Synth3dShow {
    const r = 8;
    return trailFollowShow({
        trail: (s) =>
            offset(ORIGIN, r * Math.sin(s / r), r - r * Math.cos(s / r)),
        marchers: 4,
        counts: 8,
        leadStart: 6,
    });
}

/** 5 marchers in a column 2 steps apart walking 8 steps east (+x) in 8 counts; T1 leads. */
export function columnShow(): Synth3dShow {
    return show(
        [0, 1, 2, 3, 4].map((i) =>
            marcher(
                track(8, (c) => offset(ORIGIN, -2 * i + c, 0)),
                i + 1,
            ),
        ),
    );
}

/** One period of a sine of amplitude 3 steps over 16 steps east, one step east per count. */
export function freeCurveShow(): Synth3dShow {
    return show([
        marcher(
            track(16, (c) =>
                offset(ORIGIN, c, 3 * Math.sin((2 * Math.PI * c) / 16)),
            ),
        ),
    ]);
}

/**
 * T1 walks 8 steps east in 8 counts. A prop (id 101) walks east one step per count beside it, but
 * is absent (null) for counts 0–3. It stands 24–32 steps from center on the field's center line,
 * clear of every reference band, so the reader keeps it. A reference tick (id 201) stands still
 * on the front sideline at the 50, where the reader drops it.
 */
export function lateMarkerShow(): Synth3dShow {
    const base = straightShow();
    const propStart: P = { x: 15, y: 0 };
    return {
        ...base,
        markers: [
            ...base.markers,
            {
                id: "101",
                kind: "prop",
                groupId: "0000000000a1",
                track: track(8, (c) =>
                    c < 4 ? null : offset(propStart, c, 0),
                ),
            },
            {
                id: "201",
                kind: "reference",
                groupId: "0000000000b1",
                track: track(8, () => ({ x: 0, y: 26.25 })),
            },
        ],
    };
}

/** {@link quarterArcShow}(1) on a grid of 1.6 steps per unit across and 1.5 deep. */
export function unevenGridShow(): Synth3dShow {
    return { ...quarterArcShow(1), stepsPerUnit: { x: 1.6, y: 1.5 } };
}

/** {@link straightShow} with 8 still frames after its last set (count 8): frames 9–16. */
export function trailingHoldShow(): Synth3dShow {
    return { ...straightShow(), trailingFrames: 8 };
}

/**
 * {@link straightShow} plus T2 standing still 4 steps from the origin in +y, with 12 frames after the
 * last set (count 8): in the first 8 (counts 9–16) T1 walks on 8 steps east, one per count, then
 * everyone holds for 4 (counts 17–20).
 */
export function trailingMoveShow(): Synth3dShow {
    const base = straightShow();
    const walker = marcher(track(16, (c) => offset(ORIGIN, c, 0)));
    const stander = marcher(
        track(8, () => offset(ORIGIN, 0, 4)),
        2,
    );
    return { ...base, markers: [walker, stander], trailingFrames: 12 };
}

/**
 * {@link straightShow} whose marcher, after the last set (count 8), creeps on east `stepsPerCount`
 * steps a count for `creepCounts` counts, then stands for `standCounts`.
 */
export function creepShow(
    stepsPerCount: number,
    creepCounts: number,
    standCounts: number,
): Synth3dShow {
    const base = straightShow();
    const walker = marcher(
        track(8 + creepCounts, (c) =>
            offset(ORIGIN, c <= 8 ? c : 8 + stepsPerCount * (c - 8), 0),
        ),
    );
    return {
        ...base,
        markers: [walker],
        trailingFrames: creepCounts + standCounts,
    };
}

/** A text box at the field's center, 4 by 1 units. */
const textBox = (text: string): Synth3dFieldObject => ({
    kind: "text",
    text,
    box: [-2, -0.5, 2, 0.5],
});

/**
 * {@link straightShow} with a third set on count 4 and one `PRP8` chunk after that frame holding, in
 * this order: a rectangle, the text "HOLD", a 5-point polygon, the text "Turn to face the side", a type-4
 * object and the text "Subset". The last set has a note of its own ("Halt"): the reader splits the
 * last set with a note at its first blank line into production notes.
 */
export function shapesBesideTextShow(): Synth3dShow {
    return {
        ...straightShow(),
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: 4 },
            { name: "3", count: 8, notes: "Halt" },
        ],
        fieldObjects: [
            {
                afterFrame: 4,
                objects: [
                    { kind: "rectangle", corners: [4, 2, -4, -2] },
                    textBox("HOLD"),
                    {
                        kind: "polygon",
                        points: [
                            [0, 0],
                            [2, 0],
                            [3, 1.5],
                            [1, 3],
                            [-1, 1.5],
                        ],
                    },
                    textBox("Turn to face the side"),
                    { kind: "type4" },
                    textBox("Subset"),
                ],
            },
        ],
    };
}

/** {@link straightShow} with text boxes only: "HOLD" after count 0, "Move 8 east" after count 8. */
export function textOnlyShow(): Synth3dShow {
    return {
        ...straightShow(),
        fieldObjects: [
            { afterFrame: 0, objects: [textBox("HOLD")] },
            { afterFrame: 8, objects: [textBox("Move 8 east")] },
        ],
    };
}

/** Where the prop shows stand: on the field's center line, clear of every reference band. */
const PROP_CENTER: P = { x: 15, y: 0 };

/**
 * A prop marker sharing tuple 1 id `createGroupId` (and its tuple 0 id, as markers placed in one
 * action do) with the others built from the same call.
 */
const propMarker = (
    id: number,
    createGroupId: string,
    track: (P | null)[],
): Synth3dMarker => ({
    id: String(id),
    kind: "prop",
    groupId: createGroupId,
    createGroupId,
    track,
});

/** A marker `distance` units from `center` at `degrees` from +x, turning toward +y. */
const polar = (center: P, distance: number, degrees: number): P => ({
    x: center.x + distance * Math.cos((degrees * Math.PI) / 180),
    y: center.y + distance * Math.sin((degrees * Math.PI) / 180),
});

/** A still marcher at the origin, so each prop show has a cast. */
const stillMarcher = (counts: number) => marcher(track(counts, () => ORIGIN));

/**
 * Three prop markers (ids 101–103) in a line along +x, 4 units apart, sharing a `createGroupId`.
 * Over 16 counts the line's middle walks 8 units east at an even pace while the line turns 90°
 * toward +y, so 101 ends 4 units on -y of the middle and 103 4 units on +y.
 */
export function rigidPropShow(): Synth3dShow {
    const centerAt = (c: number) => ({
        x: PROP_CENTER.x + (8 * c) / 16,
        y: PROP_CENTER.y,
    });
    const member = (id: number, distance: number) =>
        propMarker(
            id,
            "c1",
            track(16, (c) => polar(centerAt(c), distance, (90 * c) / 16)),
        );
    return show([
        stillMarcher(16),
        member(101, -4),
        member(102, 0),
        member(103, 4),
    ]);
}

/**
 * Three prop markers (ids 101–103) 4 units apart in a line at `degrees` from +x (turning toward +y),
 * sharing a `createGroupId`. Over 16 counts the line walks 8 units east at an even pace without
 * turning.
 */
export function walkingPropLineShow(degrees: number): Synth3dShow {
    const member = (id: number, distance: number) =>
        propMarker(
            id,
            "c5",
            track(16, (c) =>
                polar(
                    { x: PROP_CENTER.x + (8 * c) / 16, y: PROP_CENTER.y },
                    distance,
                    degrees,
                ),
            ),
        );
    return show([
        stillMarcher(16),
        member(101, -4),
        member(102, 0),
        member(103, 4),
    ]);
}

/** {@link walkingPropLineShow} with the line along +y: a prop standing vertical that walks east. */
export function verticalPropShow(): Synth3dShow {
    return walkingPropLineShow(90);
}

/**
 * Four prop markers (ids 101–104) sharing a `createGroupId`, in a line along +x 2 units apart at
 * set 1, spread to 4 units apart at set 2 (count 8): placed together, but not one rigid object.
 */
export function platformLineShow(): Synth3dShow {
    const member = (id: number, index: number) =>
        propMarker(
            id,
            "c2",
            track(8, (c) => ({
                x: PROP_CENTER.x + index * (2 + (2 * c) / 8),
                y: PROP_CENTER.y,
            })),
        );
    return show([
        stillMarcher(8),
        member(101, 0),
        member(102, 1),
        member(103, 2),
        member(104, 3),
    ]);
}

/**
 * Two prop markers (ids 101, 102) sharing a `createGroupId`, 4 units apart along +x. Set 1 (count 0)
 * to set 2 (count 8) they walk 8 units east together; set 2 to set 3 (count 16) 101 holds while 102
 * walks 8 units on east.
 */
export function splitPropShow(): Synth3dShow {
    const eastAt = (c: number) => (8 * Math.min(c, 8)) / 8;
    const first = track(16, (c) => ({
        x: PROP_CENTER.x + eastAt(c),
        y: PROP_CENTER.y,
    }));
    const second = track(16, (c) => ({
        x: PROP_CENTER.x + 4 + eastAt(c) + (c > 8 ? c - 8 : 0),
        y: PROP_CENTER.y,
    }));
    return {
        markers: [
            stillMarcher(16),
            propMarker(101, "c3", first),
            propMarker(102, "c3", second),
        ],
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: 8 },
            { name: "3", count: 16 },
        ],
    };
}

/**
 * Two prop markers (ids 101, 102) sharing a `createGroupId`, 2 units either side of a fixed middle,
 * turning 450° toward +y over 40 counts at an even rate.
 */
export function spinPropShow(): Synth3dShow {
    const member = (id: number, distance: number) =>
        propMarker(
            id,
            "c4",
            track(40, (c) => polar(PROP_CENTER, distance, (450 * c) / 40)),
        );
    return show([stillMarcher(40), member(101, -2), member(102, 2)]);
}

/** Made-up picture bytes: the reader carries pictures, it never decodes them. */
const picture = (seed: number) =>
    Uint8Array.from({ length: 16 }, (_, i) => seed + i);

/**
 * Sets on counts 0, 8 and 16 with a palette of 3: T1 and T2 (section "Trumpet", color 1) walk
 * 8 steps east, S1 (section "Snare", color 2) holds, and one prop (id 101, color 0) walks 8 units
 * east. The package holds three pictures in zip order: `banner.png` (`[Files] props`),
 * `field.jpg` (`[Files] surface`) and `turf.jpg` (`[Files] ground`). Three continuity phrases:
 * counts 1–8 for T1 and T2 (the move into set 2), counts 5–16 for S1, the prop and an id the show
 * does not have (two moves), and one for that unknown id only. `FAB1`, `PRP1` and `CVR1` are
 * written empty, as most real files carry them.
 */
export function dressedShow(): Synth3dShow {
    const walker = (index: number, label: string): Synth3dMarker => ({
        id: String(index),
        kind: "cast",
        label,
        sectionName: "Trumpet",
        colorIndex: 1,
        track: track(16, (c) =>
            offset({ x: 0, y: index * 2 * STEP }, c / 2, 0),
        ),
    });
    return {
        markers: [
            walker(1, "T1"),
            walker(2, "T2"),
            {
                id: "3",
                kind: "cast",
                label: "S1",
                sectionName: "Snare",
                colorIndex: 2,
                track: track(16, () => offset(ORIGIN, 0, -4)),
            },
            {
                ...propMarker(
                    101,
                    "d1",
                    track(16, (c) => ({
                        x: PROP_CENTER.x + c / 2,
                        y: PROP_CENTER.y,
                    })),
                ),
                colorIndex: 0,
            },
        ],
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: 8 },
            { name: "3", count: 16 },
        ],
        palette: [
            [255, 0, 0],
            [0, 128, 255],
            [20, 200, 40],
        ],
        images: [
            { name: "banner.png", filesKey: "props", bytes: picture(1) },
            { name: "field.jpg", filesKey: "surface", bytes: picture(2) },
            { name: "turf.jpg", filesKey: "ground", bytes: picture(3) },
        ],
        continuity: [
            {
                firstCount: 1,
                lastCount: 8,
                text: "Forward march",
                markerIds: ["1", "2"],
            },
            {
                firstCount: 5,
                lastCount: 16,
                text: "Slide right",
                markerIds: ["3", "101", "999"],
            },
            { firstCount: 9, lastCount: 16, text: "Hold", markerIds: ["999"] },
        ],
        extraChunks: [
            { tag: "FAB1", payload: new Uint8Array(0) },
            { tag: "PRP1", payload: new Uint8Array(10) },
            { tag: "CVR1", payload: new Uint8Array(4) },
        ],
    };
}

/**
 * Props the file sizes itself (`VIS2`, `FORMAT.md` §2.10). Sets on counts 0 and 8; four cast
 * marchers T1–T4 (ids 1–4, model 1000, section "Trumpet") stand still at the origin. Cast member
 * id 5 (label "P1", section "Scenery", palette color 1) has shape model 12003, size 2.667 × 4 × 0
 * yards and picture slot 1 (`tree.png`, in the package under `props`; `field.jpg` is the surface),
 * and stands still at
 * (15, 5). Two non-cast `X` markers carry a shape model and a size, both still: id 201 (model
 * 12006) on the center reference dots, where position alone drops it, and id 202 (model 12000)
 * one step past the front sideline, where reference ticks stand. Continuity: counts 1–8 for T1
 * and P1, and counts 1–8 for P1 alone.
 */
export function fileSizedPropsShow(): Synth3dShow {
    const still = (at: P) => track(8, () => at);
    const marchers = [1, 2, 3, 4].map((index) => ({
        ...marcher(still(ORIGIN), index),
        sectionName: "Trumpet",
    }));
    return {
        markers: [
            ...marchers,
            {
                id: "5",
                kind: "cast",
                label: "P1",
                sectionName: "Scenery",
                colorIndex: 1,
                track: still({ x: 15, y: 5 }),
            },
            { id: "201", kind: "reference", track: still({ x: 0, y: 1.25 }) },
            {
                id: "202",
                kind: "reference",
                track: still({ x: 10, y: 26.25 + STEP }),
            },
        ],
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: 8 },
        ],
        palette: [
            [255, 0, 0],
            [0, 128, 255],
        ],
        settings: [
            {
                count: 0,
                records: [
                    ...marchers.map((m) => ({ markerId: m.id, model: 1000 })),
                    {
                        markerId: "5",
                        model: 12003,
                        size: { a: 2.667, b: 4, c: 0 },
                        pictureSlot: 1,
                    },
                    {
                        markerId: "201",
                        model: 12006,
                        size: { a: 2, b: 1.667, c: 2 },
                    },
                    {
                        markerId: "202",
                        model: 12000,
                        size: { a: 1, b: 1, c: 0 },
                    },
                ],
            },
        ],
        pictureSlots: [{ slot: 1, name: "tree.png", kind: 1 }],
        images: [
            { name: "tree.png", filesKey: "props", bytes: picture(4) },
            { name: "field.jpg", filesKey: "surface", bytes: picture(5) },
        ],
        continuity: [
            {
                firstCount: 1,
                lastCount: 8,
                text: "Forward march",
                markerIds: ["1", "5"],
            },
            { firstCount: 1, lastCount: 8, text: "Hold", markerIds: ["5"] },
        ],
    };
}

/** Every generated show, by name: `[name, builder]`. */
export const ALL_SHOWS: [string, () => Synth3dShow][] = [
    ["straightShow", straightShow],
    ["lateStartShow", lateStartShow],
    ["midHoldShow", midHoldShow],
    ["holdBothEndsShow", holdBothEndsShow],
    ["quarterArcShow(1)", () => quarterArcShow(1)],
    ["quarterArcShow(-1)", () => quarterArcShow(-1)],
    ["halfArcShow(1)", () => halfArcShow(1)],
    ["halfArcShow(-1)", () => halfArcShow(-1)],
    ["threeQuarterArcShow", threeQuarterArcShow],
    ["unevenArcShow", unevenArcShow],
    ["cornersShow", cornersShow],
    ["followShow", followShow],
    ["arcFollowShow", arcFollowShow],
    ["columnShow", columnShow],
    ["freeCurveShow", freeCurveShow],
    ["lateMarkerShow", lateMarkerShow],
    ["unevenGridShow", unevenGridShow],
];
