import { beforeEach, describe, expect, it } from "vitest";
import { OrthographicCamera, Vector3 } from "three";
import {
    aimFieldCamera,
    elementToField,
    fieldDirection,
    fieldSvgTransform,
    fieldToElement,
    shownArea,
    shownPoint,
    useFieldViewStore,
    type QuarterTurns,
} from "../fieldView";
import { setView, setViewTurn } from "../fieldNavigation";
import { nudgeOnScreen } from "@/shortcuts/nudge";

/** The editor's field turned on screen, a quarter turn at a time (`fieldViewTurns.ts`) */

const FIELD = { width: 400, height: 200 };
const VIEW = { width: 1000, height: 600, zoom: 2, panX: 100, panY: 50 };
const at = (turn: QuarterTurns) => ({ ...VIEW, turn, field: FIELD });
const TURNS: QuarterTurns[] = [0, 1, 2, 3];
const POINTS = [
    [0, 0],
    [37.5, 120],
    [400, 200],
    [100, 30],
] as const;

/** Applies an SVG transform list of translate/scale/rotate to a point, as a browser would */
function applySvg(transform: string, x: number, y: number) {
    const ops = [...transform.matchAll(/(\w+)\(([^)]*)\)/g)].map(
        ([, op, args]) =>
            [
                op!,
                args!
                    .trim()
                    .split(/[\s,]+/)
                    .map(Number),
            ] as const,
    );
    let p = { x, y };
    for (const [op, a] of ops.reverse()) {
        if (op === "translate") p = { x: p.x + a[0]!, y: p.y + (a[1] ?? 0) };
        else if (op === "scale")
            p = { x: p.x * a[0]!, y: p.y * (a[1] ?? a[0]!) };
        else if (op === "rotate") {
            const r = (a[0]! * Math.PI) / 180;
            const [cx, cy] = [a[1] ?? 0, a[2] ?? 0];
            const dx = p.x - cx;
            const dy = p.y - cy;
            p = {
                x: cx + dx * Math.cos(r) - dy * Math.sin(r),
                y: cy + dx * Math.sin(r) + dy * Math.cos(r),
            };
        }
    }
    return p;
}

describe("turned view", () => {
    it("draws the performers' view with the front sideline at the top and side 1 on the right", () => {
        // Field (0, 200) is the front-left corner: drawn at the top right
        expect(fieldToElement(at(2), 0, 200)).toEqual({
            x: 100 + 400 * 2,
            y: 50,
        });
        // Unturned, the same corner is bottom left
        expect(fieldToElement(at(0), 0, 200)).toEqual({ x: 100, y: 50 + 400 });
    });

    it("turns a quarter turn clockwise: side 1 at the top, the front sideline on the left", () => {
        // Shown 200 across and 400 down. The front-left corner (0, 200) is drawn top left
        expect(shownArea(FIELD, 1)).toEqual({
            width: 200,
            height: 400,
            top: 0,
        });
        expect(shownPoint(at(1), 0, 200)).toEqual({ x: 0, y: 0 });
        // The back-right corner bottom right
        expect(shownPoint(at(1), 400, 0)).toEqual({ x: 200, y: 400 });
        // And the other way, side 2 at the top
        expect(shownPoint(at(3), 400, 0)).toEqual({ x: 0, y: 0 });
    });

    it("reads a press back to the field point drawn there, at every turn", () => {
        for (const turn of TURNS)
            for (const [x, y] of POINTS) {
                const p = fieldToElement(at(turn), x, y);
                const back = elementToField(at(turn), p.x, p.y);
                expect(back.x).toBeCloseTo(x);
                expect(back.y).toBeCloseTo(y);
            }
    });

    it("turns about the middle of the area shown, strips included", () => {
        // A strip 40 deep behind the back sideline: the area runs from y = -40 to 200
        const view = { ...at(2), field: { ...FIELD, height: 240, top: -40 } };
        expect(shownPoint(view, 0, -40)).toEqual({ x: 400, y: 200 });
        expect(shownPoint(view, 200, 80)).toEqual({ x: 200, y: 80 });
    });

    it("turns the field-unit SVG overlays the same way", () => {
        expect(fieldSvgTransform(at(0))).toBe("translate(100 50) scale(2)");
        for (const turn of TURNS)
            for (const [x, y] of POINTS) {
                const svg = applySvg(fieldSvgTransform(at(turn)), x, y);
                const expected = fieldToElement(at(turn), x, y);
                expect(svg.x).toBeCloseTo(expected.x);
                expect(svg.y).toBeCloseTo(expected.y);
            }
    });

    it("aims the camera so each field point lands where fieldToElement puts it, at every turn", () => {
        const camera = new OrthographicCamera();
        camera.position.set(0, 0, 10);
        for (const turn of TURNS) {
            aimFieldCamera(camera, at(turn));
            for (const [x, y] of POINTS) {
                const ndc = new Vector3(x, y, 0).project(camera);
                const px = ((ndc.x + 1) / 2) * VIEW.width;
                // NDC y runs up; the camera's top bound is the element's top edge
                const py = ((1 - ndc.y) / 2) * VIEW.height;
                const expected = fieldToElement(at(turn), x, y);
                expect(px).toBeCloseTo(expected.x);
                expect(py).toBeCloseTo(expected.y);
            }
        }
        aimFieldCamera(camera, at(0));
        expect(camera.rotation.z).toBe(0);
    });
});

describe("part of the way round", () => {
    const ANGLES = [0.3, Math.PI / 4, 1.2, -0.7, 2.5, Math.PI * 1.75];
    const mid = (angle: number) => ({ ...at(0), angle });

    it("reads a press back to the field point drawn there", () => {
        for (const angle of ANGLES)
            for (const [x, y] of POINTS) {
                const p = fieldToElement(mid(angle), x, y);
                const back = elementToField(mid(angle), p.x, p.y);
                expect(back.x).toBeCloseTo(x);
                expect(back.y).toBeCloseTo(y);
            }
    });

    it("draws the SVG overlays and the camera where fieldToElement puts each point", () => {
        const camera = new OrthographicCamera();
        camera.position.set(0, 0, 10);
        for (const angle of ANGLES) {
            aimFieldCamera(camera, mid(angle));
            for (const [x, y] of POINTS) {
                const expected = fieldToElement(mid(angle), x, y);
                const svg = applySvg(fieldSvgTransform(mid(angle)), x, y);
                expect(svg.x).toBeCloseTo(expected.x);
                expect(svg.y).toBeCloseTo(expected.y);
                const ndc = new Vector3(x, y, 0).project(camera);
                expect(((ndc.x + 1) / 2) * VIEW.width).toBeCloseTo(expected.x);
                expect(((1 - ndc.y) / 2) * VIEW.height).toBeCloseTo(expected.y);
            }
        }
    });

    it("meets each whole turn exactly", () => {
        for (const turn of TURNS)
            for (const [x, y] of POINTS) {
                const whole = shownPoint(at(turn), x, y);
                const near = shownPoint(
                    { ...at(0), angle: (turn * Math.PI) / 2 + 1e-7 },
                    x,
                    y,
                );
                expect(near.x).toBeCloseTo(whole.x, 3);
                expect(near.y).toBeCloseTo(whole.y, 3);
            }
    });
});

describe("setViewTurn", () => {
    beforeEach(() => {
        useFieldViewStore.setState({
            ...VIEW,
            baseZoom: 2,
            field: FIELD,
            turn: 0,
            angle: 0,
        });
        // The user has moved the view: turning keeps the zoom and the middle
        setView(VIEW);
    });

    it("keeps the zoom and the field point in the middle of the pane", () => {
        const before = useFieldViewStore.getState();
        const middle = elementToField(before, 500, 300);
        for (const turn of [2, 1, 3] as const) {
            setViewTurn(turn);
            const after = useFieldViewStore.getState();
            expect(after.turn).toBe(turn);
            expect(after.zoom).toBe(2);
            const now = elementToField(after, 500, 300);
            expect(now.x).toBeCloseTo(middle.x);
            expect(now.y).toBeCloseTo(middle.y);
        }
    });

    it("lands a turn under way at once when the view moves", () => {
        setViewTurn(1, { animate: true });
        // The view moved before the turn finished: it lands, and that move is dropped
        setView({ ...useFieldViewStore.getState(), panX: 999 });
        const { turn, angle, zoom, panX } = useFieldViewStore.getState();
        expect(turn).toBe(1);
        expect(angle).toBe(Math.PI / 2);
        expect(zoom).toBe(2);
        expect(panX).not.toBe(999);
    });

    it("turns back to where it was", () => {
        setViewTurn(2);
        setViewTurn(0);
        const { panX, panY, turn } = useFieldViewStore.getState();
        expect(turn).toBe(0);
        expect(panX).toBeCloseTo(VIEW.panX);
        expect(panY).toBeCloseTo(VIEW.panY);
    });
});

describe("nudgeOnScreen", () => {
    const up = { direction: "up", step: "grid", snap: true } as const;
    const dir = (direction: "up" | "down" | "left" | "right") =>
        nudgeOnScreen({ ...up, direction }).direction;

    it("moves the way the arrow points on screen, however the field is turned", () => {
        useFieldViewStore.setState({ turn: 0, angle: 0, field: FIELD });
        expect(dir("up")).toBe("up");
        useFieldViewStore.setState({ turn: 2, angle: (2 * Math.PI) / 2 });
        expect(dir("up")).toBe("down");
        expect(dir("left")).toBe("right");
        // A quarter turn clockwise: up on screen is toward side 1 (left on the field)
        useFieldViewStore.setState({ turn: 1, angle: (1 * Math.PI) / 2 });
        expect(dir("up")).toBe("left");
        expect(dir("right")).toBe("up");
        useFieldViewStore.setState({ turn: 3, angle: (3 * Math.PI) / 2 });
        expect(dir("up")).toBe("right");
    });

    it("agrees with fieldDirection", () => {
        const d = fieldDirection(at(1), 0, -1);
        expect(d.x).toBe(-1);
        expect(Math.abs(d.y)).toBe(0);
    });
});
