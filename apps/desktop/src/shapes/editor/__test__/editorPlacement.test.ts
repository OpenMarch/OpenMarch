// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FINGER_REACH } from "@/components/canvas/fieldLayers";
import {
    clearPlacement,
    editorPlacement,
    editorRect,
    GAP_PX,
    hangFits,
    stackedPlacement,
    isInside,
    oneRowRoom,
    type PlacementInput,
} from "../editorPlacement";

/** Where the floating editor goes (#437) */

/** A 100 × 60 box centered at (cx, cy), turned by `degrees` */
const box = (cx: number, cy: number, degrees = 0) => {
    const a = (degrees * Math.PI) / 180;
    return [
        [-50, -30],
        [50, -30],
        [50, 30],
        [-50, 30],
    ].map(([x, y]) => ({
        x: cx + x * Math.cos(a) - y * Math.sin(a),
        y: cy + x * Math.sin(a) + y * Math.cos(a),
    }));
};

const input = (over: Partial<PlacementInput> = {}): PlacementInput => ({
    outline: box(400, 200),
    width: 300,
    height: 40,
    fieldWidth: 1000,
    fieldHeight: 600,
    ...over,
});

describe("the floating editor's place", () => {
    it("sits under the outline, centered", () => {
        const p = editorPlacement(input());
        expect(p.above).toBe(false);
        expect(p.left).toBe(400 - 150);
        expect(p.top).toBeGreaterThan(230 + GAP_PX);
    });

    it("goes above with no room below, and follows the outline as it turns", () => {
        expect(editorPlacement(input({ outline: box(400, 540) })).above).toBe(
            true,
        );
        const still = editorPlacement(input());
        const turned = editorPlacement(input({ outline: box(400, 200, 30) }));
        expect(turned.top).not.toBe(still.top);
    });

    it("stays inside the field side to side", () => {
        expect(editorPlacement(input({ outline: box(60, 200) })).left).toBe(4);
        expect(editorPlacement(input({ outline: box(980, 200) })).left).toBe(
            1000 - 300 - 4,
        );
    });

    it("never covers the rotate knob, the shape turned so it's underneath (#485)", () => {
        // Turned 180°: the back edge, and the knob 24 px beyond it, are at the bottom
        const knob = { x: 400, y: 230 + 24 };
        const p = editorPlacement(input({ outline: box(400, 200, 180), knob }));
        expect(p.above).toBe(false);
        expect(p.top).toBeGreaterThanOrEqual(knob.y + GAP_PX);
        // With no room under the knob, above the shape
        const low = { x: 400, y: 560 + 24 };
        const q = editorPlacement(
            input({ outline: box(400, 530, 180), knob: low }),
        );
        expect(q.above).toBe(true);
        expect(q.top + 40).toBeLessThanOrEqual(530 - 30);
    });

    it("keeps centering on the outline when the knob is off to one side (#485)", () => {
        const p = editorPlacement(
            input({ outline: box(400, 200, 90), knob: { x: 454, y: 200 } }),
        );
        expect(p.left).toBeCloseTo(400 - 150);
    });
});

describe("something hanging off the editor, away from the shape (#1442)", () => {
    // A 40 px editor under an outline ending at y 520 ends at 580 of a 600 px field: what hangs
    // 30 px off it doesn't fit there
    const hang = 30;
    const low = input({ outline: box(400, 490), hang });

    it("goes above the shape when only the editor fits below it", () => {
        expect(editorPlacement({ ...low, hang: 0 }).above).toBe(false);
        expect(editorPlacement(low).above).toBe(true);
    });

    it("goes where the editor alone would when neither side has room for both", () => {
        const tall = [
            { x: 350, y: 70 },
            { x: 450, y: 520 },
        ];
        const p = editorPlacement(input({ outline: tall, hang }));
        expect(p.above).toBe(false);
        expect(hangFits(p, 40, hang, 600)).toBe(false);
    });

    it("has room on the far side only when it ends on the field", () => {
        expect(hangFits({ top: 530, above: false }, 40, hang, 600)).toBe(true);
        expect(hangFits({ top: 531, above: false }, 40, hang, 600)).toBe(false);
        expect(hangFits({ top: 30, above: true }, 40, hang, 600)).toBe(true);
        expect(hangFits({ top: 29, above: true }, 40, hang, 600)).toBe(false);
    });
});

describe("where the editor says it is, for another bar to stack clear of", () => {
    const size = { width: 300, height: 40 };
    const HANG = 30;
    /** The path bar, stacked under the rect the shape's editor publishes */
    const stackedUnder = (rect: ReturnType<typeof editorRect>) =>
        stackedPlacement(input(), rect);

    it("takes in what hangs under it, so a bar stacked under it starts below that", () => {
        const placed = editorPlacement(input({ hang: HANG }));
        const rect = editorRect(placed, size, HANG, 600);
        expect(rect.top).toBe(placed.top);
        expect(rect.height).toBe(40 + HANG);
        expect(stackedUnder(rect).top).toBeGreaterThanOrEqual(
            placed.top + 40 + HANG + GAP_PX,
        );
    });

    it("takes in what hangs over it when it's above the shape", () => {
        const rect = editorRect(
            { left: 250, top: 100, above: true },
            size,
            HANG,
            600,
        );
        expect(rect).toEqual({
            left: 250,
            top: 70,
            width: 300,
            height: 70,
        });
    });

    it("takes it in on the shape's side when the far side has no room", () => {
        expect(
            editorRect({ left: 250, top: 10, above: true }, size, HANG, 600),
        ).toEqual({ left: 250, top: 10, width: 300, height: 70 });
        expect(
            editorRect({ left: 250, top: 550, above: false }, size, HANG, 600),
        ).toEqual({ left: 250, top: 520, width: 300, height: 70 });
    });

    it("is the editor's own with nothing hanging off it", () => {
        expect(
            editorRect({ left: 250, top: 100, above: false }, size, 0, 600),
        ).toEqual({ left: 250, top: 100, width: 300, height: 40 });
    });
});

describe("a second floating editor stacked clear of the first (pathways interaction round 4)", () => {
    // The shape's bar under the same box: where the path bar would go too
    const first = editorPlacement(input());
    const bar = { left: first.left, top: first.top, width: 300, height: 70 };

    it("stays where it goes when it covers nothing", () => {
        expect(stackedPlacement(input(), null)).toEqual(first);
        const away = { ...bar, left: 800, width: 100 };
        expect(stackedPlacement(input(), away)).toEqual(first);
    });

    it("goes under the first bar when it would cover it, a gap between them", () => {
        const p = stackedPlacement(input(), bar);
        expect(p.above).toBe(false);
        expect(p.top).toBe(bar.top + bar.height + GAP_PX);
        expect(p.left).toBe(first.left);
    });

    it("goes above both without room under the first bar", () => {
        const p = stackedPlacement(input({ fieldHeight: 360 }), bar);
        expect(p.above).toBe(true);
        expect(p.top + 40).toBeLessThan(170);
    });
});

/** #927, touch layout: the editor keeps clear of the controls over the field, off its own shape */
describe("clearPlacement", () => {
    type Box = { left: number; top: number; width: number; height: number };
    const hits = (a: Box, b: Box) =>
        a.left < b.left + b.width &&
        b.left < a.left + a.width &&
        a.top < b.top + b.height &&
        b.top < a.top + a.height;
    // The field at 820 × 1180 portrait with the toolbar panel open
    const FIELD = { fieldWidth: 700, fieldHeight: 900 };
    const PANEL = { left: 0, top: -20, width: 700, height: 110 };
    const ZOOM = { left: 524, top: 795, width: 170, height: 99 };
    const TAB = { left: 656, top: 400, width: 44, height: 113 };
    const rectangle = (
        left: number,
        top: number,
        right: number,
        bottom: number,
    ) => [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
    ];
    const bounds = (outline: { x: number; y: number }[]): Box => {
        const xs = outline.map((p) => p.x);
        const ys = outline.map((p) => p.y);
        return {
            left: Math.min(...xs),
            top: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
        };
    };
    const placed = (
        input: PlacementInput,
        at: { left: number; top: number },
    ): Box => ({ ...at, width: input.width, height: input.height });

    it("is editorPlacement with nothing in the way", () => {
        const input = {
            outline: rectangle(100, 200, 300, 300),
            width: 300,
            height: 80,
            ...FIELD,
        };
        expect(clearPlacement(input, [ZOOM])).toEqual(editorPlacement(input));
    });

    it("slides along under its shape, off the zoom box (portrait, panel open)", () => {
        const outline = rectangle(400, 600, 650, 760);
        const input = { outline, width: 500, height: 110, ...FIELD };
        const at = placed(input, clearPlacement(input, [ZOOM, TAB, PANEL]));
        expect(hits(at, ZOOM)).toBe(false);
        expect(hits(at, TAB)).toBe(false);
        expect(hits(at, bounds(outline))).toBe(false);
        // Still under the shape
        expect(at.top).toBeGreaterThanOrEqual(760 + GAP_PX);
    });

    it("goes to the shape's other side rather than onto it when there's no room beside the control", () => {
        const outline = rectangle(300, 500, 650, 700);
        const input = { outline, width: 650, height: 110, ...FIELD };
        const at = placed(input, clearPlacement(input, [ZOOM, TAB, PANEL]));
        expect(hits(at, ZOOM)).toBe(false);
        expect(hits(at, PANEL)).toBe(false);
        expect(hits(at, bounds(outline))).toBe(false);
        expect(at.top + at.height).toBeLessThanOrEqual(500);
    });

    it("keeps off its own box's handles and slots when it's nearly as wide as the field (06b, #933)", () => {
        // 1180 × 820 landscape with the Inspector open: the field is 747 × 556, the bar 730 wide
        // with its layout row under it
        const field = { fieldWidth: 747, fieldHeight: 556 };
        const panel = { left: 0, top: 0, width: 747, height: 60 };
        const displayBar = { left: 683, top: 10, width: 58, height: 123 };
        const zoom = { left: 571, top: 453, width: 170, height: 103 };
        const tab = { left: 711, top: 323, width: 44, height: 113 };
        const outline = rectangle(374, 200, 553, 368);
        const handles = [
            ...outline,
            { x: 463, y: 200 },
            { x: 553, y: 284 },
            { x: 463, y: 368 },
            { x: 374, y: 284 },
        ];
        // 6 × 3 slots
        const spots = Array.from({ length: 18 }, (_, i) => ({
            x: 374 + (i % 6) * 36,
            y: 200 + Math.floor(i / 6) * 84,
        }));
        const input = {
            outline,
            handles,
            knob: { x: 463, y: 160 },
            spots,
            width: 730,
            height: 85,
            ...field,
        };
        const at = placed(
            input,
            clearPlacement(input, [displayBar, zoom, tab, panel], [panel]),
        );
        const reach = (p: { x: number; y: number }) =>
            p.x > at.left - FINGER_REACH &&
            p.x < at.left + at.width + FINGER_REACH &&
            p.y > at.top - FINGER_REACH &&
            p.y < at.top + at.height + FINGER_REACH;
        expect(handles.filter(reach)).toEqual([]);
        expect(spots.filter(reach)).toEqual([]);
        expect(hits(at, bounds(outline))).toBe(false);
        expect(hits(at, panel)).toBe(false);
        expect(at.top).toBeGreaterThanOrEqual(0);
        expect(at.top + at.height).toBeLessThanOrEqual(field.fieldHeight);
    });

    it("goes onto the shape only when nowhere else keeps its buttons clear", () => {
        // A shape over nearly the whole field
        const outline = rectangle(20, 100, 680, 880);
        const input = { outline, width: 650, height: 110, ...FIELD };
        const at = placed(input, clearPlacement(input, [ZOOM, PANEL]));
        expect(hits(at, ZOOM)).toBe(false);
        expect(hits(at, PANEL)).toBe(false);
    });

    // Picking by hand (09-who-goes-where.md, owner): a line running down past the field, its
    // spots what's clicked and the marchers' starts above. The pick bar, one row, sits between
    // two spots rather than on one, and off the starts
    it("picking by hand, a one-row bar sits between the spots of a shape taller than the field", () => {
        const field = { fieldWidth: 1500, fieldHeight: 950 };
        const spots = Array.from({ length: 10 }, (_, i) => ({
            x: 760,
            y: 47 + 108 * i,
        }));
        const starts = [
            180, 290, 410, 550, 690, 830, 970, 1110, 1230, 1340,
        ].map((x, i) => ({
            left: x - 16,
            top: 200 + Math.abs(i - 4.5) * 50 - 16,
            width: 32,
            height: 32,
        }));
        const input = {
            outline: [
                { x: 760, y: 47 },
                { x: 760, y: 1019 },
            ],
            handles: [
                { x: 760, y: 47 },
                { x: 760, y: 1019 },
            ],
            spots,
            width: 570,
            height: 40,
            ...field,
        };
        const visible = { left: 0, top: 0, width: 1500, height: 950 };
        const at = placed(input, clearPlacement(input, starts, [], visible));
        expect(isInside(at, visible)).toBe(true);
        // The spots in view: the last runs off the field's bottom
        for (const s of spots.filter((p) => p.y <= 950))
            expect(
                hits(at, {
                    left: s.x - FINGER_REACH,
                    top: s.y - FINGER_REACH,
                    width: 2 * FINGER_REACH,
                    height: 2 * FINGER_REACH,
                }),
            ).toBe(false);
        for (const s of starts) expect(hits(at, s)).toBe(false);
    });

    // #936: a 12 × 8 box pinch-zoomed to 200 %, bigger than the field every way
    describe("kept inside the field's visible box (#936)", () => {
        // 1180 × 820 landscape: the field 747 × 556, the toolbar panel over its top 60 px
        const field = { fieldWidth: 747, fieldHeight: 556 };
        const panel = { left: 0, top: -10, width: 747, height: 70 };
        const displayBar = { left: 683, top: 70, width: 58, height: 123 };
        const zoom = { left: 571, top: 453, width: 170, height: 103 };
        const tab = { left: 711, top: 323, width: 30, height: 113 };
        const visible = { left: 0, top: 60, width: 747, height: 496 };
        // 12 columns × 8 rows of slots, 96 px apart, past every edge of the field
        const outline = rectangle(-150, -100, 950, 700);
        const spots = Array.from({ length: 96 }, (_, i) => ({
            x: -150 + (i % 12) * 100,
            y: -100 + Math.floor(i / 12) * 114,
        }));
        const handles = [
            ...outline,
            { x: 400, y: -100 },
            { x: 950, y: 300 },
            { x: 400, y: 700 },
            { x: -150, y: 300 },
        ];
        const big = {
            outline,
            handles,
            knob: { x: 400, y: -140 },
            spots,
            width: 528,
            height: 130,
            ...field,
        };

        it("stays inside the field, clear of the controls and the panel, though it covers the shape", () => {
            // Following the shape alone, it would leave the field
            const free = placed(
                big,
                clearPlacement(big, [displayBar, zoom, tab, panel], [panel]),
            );
            expect(isInside(free, visible)).toBe(false);
            const at = placed(
                big,
                clearPlacement(
                    big,
                    [displayBar, zoom, tab, panel],
                    [panel],
                    visible,
                ),
            );
            expect(isInside(at, visible)).toBe(true);
            for (const control of [displayBar, zoom, tab, panel])
                expect(hits(at, control)).toBe(false);
        });

        it("stays inside after a pan that puts the shape below the field", () => {
            const low = {
                ...big,
                outline: outline.map((p) => ({ x: p.x, y: p.y + 500 })),
                handles: handles.map((p) => ({ x: p.x, y: p.y + 500 })),
                spots: spots.map((p) => ({ x: p.x, y: p.y + 500 })),
                knob: { x: 400, y: 360 },
            };
            const at = placed(
                low,
                clearPlacement(
                    low,
                    [displayBar, zoom, tab, panel],
                    [panel],
                    visible,
                ),
            );
            expect(isInside(at, visible)).toBe(true);
        });

        // Rows of slots 150 px apart, one near the field's bottom where the pulled-in bar lands,
        // with room between rows for the bar
        const rowsShape = (dy = 0) => {
            const rows = [-100, 50, 200, 350, 500, 650, 800].map((y) => y + dy);
            return {
                outline: rectangle(-100, -100 + dy, 850, 800 + dy),
                handles: [
                    ...rectangle(-100, -100 + dy, 850, 800 + dy),
                    { x: 375, y: -100 + dy },
                    { x: 375, y: 800 + dy },
                ],
                spots: rows.flatMap((y) =>
                    Array.from({ length: 10 }, (_, i) => ({
                        x: -100 + i * 105,
                        y,
                    })),
                ),
                width: 300,
                height: 60,
                ...field,
            };
        };
        // Near a point a finger can press: one on the field
        const nearAny = (
            at: Box,
            points: readonly { x: number; y: number }[],
        ) =>
            points
                .filter(
                    (p) =>
                        p.x >= 0 &&
                        p.x <= field.fieldWidth &&
                        p.y >= 0 &&
                        p.y <= field.fieldHeight,
                )
                .some(
                    (p) =>
                        p.x > at.left - FINGER_REACH &&
                        p.x < at.left + at.width + FINGER_REACH &&
                        p.y > at.top - FINGER_REACH &&
                        p.y < at.top + at.height + FINGER_REACH,
                );

        it("takes a spot between the slot rows when there is one, not over a row", () => {
            const input = rowsShape();
            const at = placed(
                input,
                clearPlacement(input, [zoom, tab, panel], [panel], visible),
            );
            expect(isInside(at, visible)).toBe(true);
            expect(nearAny(at, input.spots)).toBe(false);
            expect(nearAny(at, input.handles)).toBe(false);
            expect(hits(at, zoom)).toBe(false);
        });

        it("holds still on screen during a slow pan while its spot stays clear, then is carried along rather than hopping", () => {
            let current: { left: number; top: number } | null = null;
            let fresh: { left: number; top: number } | null = null;
            let moves = 0;
            let freshMoves = 0;
            for (let dy = 0; dy <= 200; dy += 10) {
                const input = rowsShape(-dy);
                const before = current;
                const next = clearPlacement(
                    input,
                    [zoom, tab, panel],
                    [panel],
                    visible,
                    current,
                );
                const at = placed(input, next);
                expect(isInside(at, visible)).toBe(true);
                expect(nearAny(at, input.spots)).toBe(false);
                if (before) {
                    const was = placed(input, before);
                    // Its old spot still clear of every slot: it didn't move
                    if (!nearAny(was, input.spots) && !hits(was, zoom))
                        expect(next.top).toBe(before.top);
                    // A hop: more than the pan moved this frame
                    if (Math.abs(next.top - before.top) > 10) moves++;
                }
                current = { left: next.left, top: next.top };
                // The same pan re-picking the best spot every frame
                const best = clearPlacement(
                    input,
                    [zoom, tab, panel],
                    [panel],
                    visible,
                );
                if (fresh && Math.abs(best.top - fresh.top) > 10) freshMoves++;
                fresh = best;
            }
            // Re-picked every frame it hops between gaps; kept, it doesn't
            expect(freshMoves).toBeGreaterThan(0);
            expect(moves).toBe(0);
        });

        it("doesn't move a bar that's already inside", () => {
            const small = {
                outline: rectangle(200, 150, 400, 250),
                width: 300,
                height: 80,
                ...field,
            };
            expect(
                clearPlacement(
                    small,
                    [displayBar, zoom, tab, panel],
                    [panel],
                    visible,
                ),
            ).toEqual(
                clearPlacement(small, [displayBar, zoom, tab, panel], [panel]),
            );
        });
    });
});

/** #936: the editor's one row never reaches under an edge tab, so Place shows whole (06b) */
describe("oneRowRoom", () => {
    it("is the field's width with no edge tabs (the desktop)", () => {
        expect(oneRowRoom(747, [])).toBe(747);
    });

    it("takes off the widest edge tab on each side, with a gap", () => {
        // 06b: the Inspector's tab and the field display rail on the right, the zoom box in the
        // bottom-right corner (too wide to be a tab)
        const tab = { left: 723, top: 323, width: 24, height: 90 };
        const rail = { left: 685, top: 10, width: 54, height: 123 };
        const zoom = { left: 571, top: 453, width: 170, height: 103 };
        expect(oneRowRoom(747, [tab, zoom])).toBe(747 - 24 - 8);
        expect(oneRowRoom(747, [tab, rail, zoom])).toBe(747 - 62 - 8);
        const leftTab = { left: 0, top: 200, width: 30, height: 90 };
        expect(oneRowRoom(747, [leftTab, tab])).toBe(747 - 38 - 32);
    });

    it("so the 730 px bar of 06b goes on two rows", () => {
        const tab = { left: 723, top: 323, width: 24, height: 90 };
        expect(730 > oneRowRoom(747, [tab]) - 2 * 4).toBe(true);
    });
});
