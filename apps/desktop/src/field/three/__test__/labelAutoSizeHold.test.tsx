import { cleanup, render } from "@testing-library/react";
import { DEFAULT_FIELD_THEME } from "@openmarch/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldDimming } from "../fieldDimming";
import { FieldMarchers } from "../fieldMarchers";
import { FieldNotDefined } from "../fieldNotDefined";
import LabelsLayer, { type LabelStyle } from "../layers/LabelsLayer";
import type { GlyphAtlas } from "../sdfText";

const three = vi.hoisted(() => ({
    frame: () => {},
    invalidate: vi.fn(),
    sizes: [] as number[],
}));
vi.mock("@react-three/fiber", () => ({
    useThree: (pick: (state: unknown) => unknown) =>
        pick({ invalidate: three.invalidate }),
    useFrame: (frame: () => void) => (three.frame = frame),
}));
vi.mock("../fieldDrawContext", () => ({
    useFieldDraw: () => ({
        view: { getState: () => ({ zoom: 1, turn: 0, angle: 0 }) },
        quality: () => ({ labelFadeFrom: 0, labelFadeTo: 1 }),
    }),
}));
vi.mock("../sdfText", () => ({
    TextBatch: class {
        mesh = {};
        setOffset() {}
        setAnchors() {}
        setWeights() {}
        dispose() {}
        setLabels(labels: { size: number }[]) {
            three.sizes.push(labels[0]!.size);
        }
    },
}));

afterEach(cleanup);

const AUTO: LabelStyle = { form: "auto", scale: 1, beside: false };
const LABELS = new Map([
    [1, "T11"],
    [2, "T12"],
]);
const dimming = new FieldDimming();
const look = new FieldNotDefined();
const atlas = { measure: (text: string) => text.length * 0.6 } as GlyphAtlas;

/** Two marchers far apart on beat 0, and close enough on beat 1 for full-size labels to touch */
const setup = () => {
    const marchers = new FieldMarchers({
        marcherIds: () => [1, 2],
        positionsAt: (beat, out) => {
            out.set([100, 100, beat === 0 ? 300 : 112, 100]);
            return true;
        },
    });
    marchers.fill(0);
    const drawnSize = { current: null as number | null };
    const layer = (hold: boolean, style = AUTO) => (
        <LabelsLayer
            marchers={marchers}
            dimming={dimming}
            look={look}
            labels={LABELS}
            theme={DEFAULT_FIELD_THEME}
            atlas={atlas}
            style={style}
            holdAutoSize={hold}
            drawnSize={drawnSize}
        />
    );
    three.sizes = [];
    const { rerender } = render(layer(false));
    three.frame();
    const show = (hold: boolean, style?: LabelStyle) =>
        rerender(layer(hold, style));
    return { marchers, show, drawnSize, size: () => three.sizes.at(-1)! };
};

describe("Auto label size", () => {
    it("is kept while held, and worked out once it's let go of", () => {
        const { marchers, show, size } = setup();
        const apart = size();
        show(true);
        marchers.fill(1);
        three.frame();
        three.frame();
        expect(size()).toBe(apart);

        // Nothing moves on release: the size alone changes, and a frame is asked for
        three.invalidate.mockClear();
        show(false);
        expect(three.invalidate).toHaveBeenCalled();
        three.frame();
        expect(size()).toBeLessThan(apart);
    });

    it("changes at once when its style does, held or not", () => {
        const { marchers, show, size } = setup();
        const apart = size();
        show(true);
        marchers.fill(1);
        show(true, { ...AUTO, scale: 2 });
        three.frame();
        const restyled = size();
        expect(restyled).not.toBe(apart);
        show(false, { ...AUTO, scale: 2 });
        three.frame();
        expect(size()).toBe(restyled);
    });

    it("tells the order line the size drawn", () => {
        const { marchers, show, size, drawnSize } = setup();
        show(true);
        marchers.fill(1);
        three.frame();
        expect(drawnSize.current).toBe(size());
        show(false);
        three.frame();
        expect(drawnSize.current).toBe(size());
    });

    it("follows the marchers when it isn't held", () => {
        const { marchers, size } = setup();
        const apart = size();
        marchers.fill(1);
        three.frame();
        expect(size()).toBeLessThan(apart);
    });
});
