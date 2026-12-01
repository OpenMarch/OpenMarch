// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    anchorsClearOfFigures,
    FIGURE_LABEL_GAP,
    figureReach,
    labelFiguresOf,
    type FigureFootprint,
} from "../labelsClearOfFigures";

/** A trumpet seen from above: shoulders 13.5 wide, 4 behind the spot, the horn 13 in front. */
const TRUMPET: FigureFootprint = { size: [13.5, 17], anchor: [6.5, 4] };
/** A swing flag: the silk 28.5 to the performer's left. */
const FLAG: FigureFootprint = { size: [33.3, 18.6], anchor: [28.5, 2.8] };
/** A sousaphone: its bell 12.4 behind the spot. */
const TUBA: FigureFootprint = { size: [14, 22], anchor: [5, 12.4] };

const ABOVE = { beside: false, offset: 11, inkAbove: 3.5, inkBelow: 4.9 };
const BESIDE = { beside: true, offset: 8, inkAbove: 3.5, inkBelow: 4.9 };

const pictures = (byId: Record<number, FigureFootprint[]>) => ({
    of: (id: number) => byId[id] ?? [],
});

function place(
    figures: Record<number, FigureFootprint[]>,
    anchors: number[],
    label = ABOVE,
    positions = anchors,
) {
    const ids = Object.keys(figures).map(Number);
    return Array.from(
        anchorsClearOfFigures({
            ids,
            positions: Float64Array.from(positions),
            anchors: Float64Array.from(anchors),
            pictures: pictures(figures),
            label,
            out: new Float64Array(anchors.length),
        }),
    );
}

describe("figure reach (#1369)", () => {
    it("is how far the picture reaches each way from the performer's spot", () => {
        expect(figureReach(TRUMPET, 0, -1)).toBeCloseTo(4);
        expect(figureReach(TRUMPET, 0, 1)).toBeCloseTo(13);
        expect(figureReach(TRUMPET, 1, 0)).toBeCloseTo(7);
        expect(figureReach(TRUMPET, -1, 0)).toBeCloseTo(6.5);
    });

    it("turns with the figure: a performer facing back reaches back with the horn", () => {
        expect(figureReach(TRUMPET, 0, -1, 0, -1)).toBeCloseTo(13);
        expect(figureReach(TRUMPET, 0, 1, 0, -1)).toBeCloseTo(4);
        // Facing -x: the horn points left, and the performer's left shoulder back
        expect(figureReach(TRUMPET, -1, 0, -1, 0)).toBeCloseTo(13);
        expect(figureReach(TRUMPET, 0, -1, -1, 0)).toBeCloseTo(6.5);
    });
});

describe("labels clear of their figures (#1369)", () => {
    it("leaves a label above a figure that doesn't reach it where it was", () => {
        // A trumpet reaches 4 back: ink from 11 - 4.9 = 6.1 up is clear
        expect(place({ 1: [TRUMPET] }, [100, 200])).toEqual([100, 200]);
    });

    it("lifts a label above a tuba's bell, the gap clear of it", () => {
        const [, y] = place({ 1: [TUBA] }, [100, 200]);
        // The label's center above the spot (the layer adds the 11 above itself)
        const center = 200 - y + ABOVE.offset;
        expect(center - ABOVE.inkBelow).toBeCloseTo(12.4 + FIGURE_LABEL_GAP);
    });

    it("pushes a label moved below the spot (off a facing caret) past the horn in front", () => {
        // Moved below: anchor 2 × offset down
        const [, y] = place({ 1: [TRUMPET] }, [100, 222], ABOVE, [100, 200]);
        const center = y - 200 - ABOVE.offset;
        expect(center - ABOVE.inkAbove).toBeCloseTo(13 + FIGURE_LABEL_GAP);
    });

    it("moves a label beside the spot right past the figure, or left when it was moved left", () => {
        const [x] = place({ 1: [TRUMPET] }, [100, 200], BESIDE);
        expect(x - 100 + BESIDE.offset).toBeCloseTo(7 + FIGURE_LABEL_GAP);
        const [left] = place({ 1: [FLAG] }, [80, 200], BESIDE, [100, 200]);
        expect(left - 80).toBeCloseTo(
            -(28.5 + FIGURE_LABEL_GAP - BESIDE.offset),
        );
    });

    it("clears a turned figure as drawn: facing back, the horn reaches over the label", () => {
        const [, y] = Array.from(
            anchorsClearOfFigures({
                ids: [1],
                positions: Float64Array.from([100, 200]),
                anchors: Float64Array.from([100, 200]),
                pictures: pictures({ 1: [TRUMPET] }),
                label: ABOVE,
                turns: Float32Array.from([0, -1]),
                out: new Float64Array(2),
            }),
        );
        const center = 200 - y + ABOVE.offset;
        expect(center - ABOVE.inkBelow).toBeCloseTo(13 + FIGURE_LABEL_GAP);
    });

    it("clears both pictures across a crossfade, and leaves performers with no figure alone", () => {
        const [, y] = place({ 1: [TRUMPET, TUBA] }, [100, 200]);
        expect(y).toBeLessThan(200);
        expect(place({ 1: [] }, [100, 200])).toEqual([100, 200]);
    });
});

describe("the figures the labels keep off", () => {
    it("looks up each performer's pictures, and again only when the figures change", () => {
        let keys = new Map([
            [1, { from: "tuba", to: "tuba" }],
            [2, { from: "trumpet", to: "tuba" }],
        ]);
        const figures = labelFiguresOf({ at: () => keys }, (key) =>
            key === "tuba" ? TUBA : key === "trumpet" ? TRUMPET : undefined,
        );
        const first = figures.at(0);
        expect(first.of(1)).toEqual([TUBA]);
        expect(first.of(2)).toEqual([TRUMPET, TUBA]);
        expect(first.of(3)).toEqual([]);
        expect(figures.at(1)).toBe(first);
        // the same pictures at another mix: nothing looked up again
        keys = new Map([...keys].map(([id, p]) => [id, { ...p, mix: 0.5 }]));
        expect(figures.at(1.5)).toBe(first);
        keys = new Map([[1, { from: "none", to: "none" }]]);
        expect(figures.at(2).of(1)).toEqual([]);
    });

    it("turns them as the figures turn: the facing the figures layer reads", () => {
        const keys = new Map([[1, { from: "trumpet", to: "trumpet" }]]);
        const asked: [readonly number[], number][] = [];
        const facing = {
            directions(ids: readonly number[], beat: number) {
                asked.push([ids, beat]);
                return Float32Array.from([0, -1]);
            },
        };
        const turned = labelFiguresOf(
            { at: () => keys },
            () => TRUMPET,
            facing,
        );
        expect(Array.from(turned.turns!([1], 8))).toEqual([0, -1]);
        expect(asked).toEqual([[[1], 8]]);
        expect(
            labelFiguresOf({ at: () => keys }, () => TRUMPET).turns,
        ).toBeUndefined();
    });
});
