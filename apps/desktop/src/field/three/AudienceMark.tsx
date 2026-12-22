import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import clsx from "clsx";
import { T } from "@tolgee/react";
import type { FieldProperties } from "@openmarch/core";
import {
    fieldLayersIn,
    slideClear,
    subscribeFieldLayers,
    useFieldLayerRef,
    type FieldLayerKind,
    type Rect,
} from "@/components/canvas/fieldLayers";
import { fieldToElement, shownDirection, useFieldViewStore } from "./fieldView";

/** The room the checkpoint labels take past the front sideline, in field units (`fieldPlan.ts`) */
const LABEL_ROOM = 28;
/** The gap past the labels, and the least room kept from the pane's edges, in CSS pixels */
const GAP = 8;
const EDGE = 8;
/** The line's gap round the word, its end ticks' half length and its width, in CSS pixels */
const WORD_GAP = 6;
const TICK = 4;
const LINE_WIDTH = 1;
/** Keeps the word readable over a venue, or over the field's lines once it waits at the edge */
const HALO = [1, 1, 2, 2, 3, 3]
    .map((blur) => `0 0 ${blur}px var(--color-bg-1)`)
    .join(", ");
/** Every other layer over the field: the word only says something, so it gives way to them all */
const AVOIDS: readonly FieldLayerKind[] = [
    "task",
    "mover",
    "info",
    "control",
    "cover",
    "pill",
];

type Point = { x: number; y: number };
const plus = (a: Point, b: Point, k = 1): Point => ({
    x: a.x + b.x * k,
    y: a.y + b.y * k,
});
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/**
 * The pieces of the line from `start` along `along` for `length` px that are left once every one
 * of `cuts` (with `gap` round it) is taken out, as [from, to] distances along it
 */
export function lineOutside(
    start: Point,
    along: Point,
    length: number,
    cuts: readonly Rect[],
    gap: number,
): [number, number][] {
    let pieces: [number, number][] = [[0, length]];
    for (const r of cuts) {
        let enter = -Infinity;
        let exit = Infinity;
        for (const [p, d, lo, hi] of [
            [start.x, along.x, r.left - gap, r.left + r.width + gap],
            [start.y, along.y, r.top - gap, r.top + r.height + gap],
        ] as const) {
            if (Math.abs(d) < 1e-9) {
                if (p < lo || p > hi) enter = Infinity;
                continue;
            }
            const a = (lo - p) / d;
            const b = (hi - p) / d;
            enter = Math.max(enter, Math.min(a, b));
            exit = Math.min(exit, Math.max(a, b));
        }
        if (!(enter < exit)) continue;
        pieces = pieces.flatMap(([from, to]): [number, number][] =>
            exit <= from || enter >= to
                ? [[from, to]]
                : [
                      ...(enter > from
                          ? [[from, enter] as [number, number]]
                          : []),
                      ...(exit < to ? [[exit, to] as [number, number]] : []),
                  ],
        );
    }
    return pieces.filter(([from, to]) => to - from > 1);
}

/** The other layers over the field (`fieldLayers.ts`), in the word's parent's pixels, kept current */
function useOtherLayers(word: HTMLDivElement | null): Rect[] {
    const [layers, setLayers] = useState<Rect[]>([]);
    const measure = useCallback(() => {
        const parent = word?.parentElement;
        const next = word && parent ? fieldLayersIn(parent, AVOIDS, word) : [];
        setLayers((last) =>
            JSON.stringify(last) === JSON.stringify(next) ? last : next,
        );
    }, [word]);
    // After each move of the view too: a bar that follows its path moves with it
    useLayoutEffect(measure);
    useEffect(() => {
        const off = subscribeFieldLayers(measure);
        window.addEventListener("resize", measure);
        return () => {
            off();
            window.removeEventListener("resize", measure);
        };
    }, [measure]);
    return layers;
}

/**
 * Where the audience is, while the field is turned (`fieldViewTurns.ts`): a hairline the length of
 * the front sideline, past its labels, with AUDIENCE in a gap at the middle, as a theater ground
 * plan marks its audience edge. It keeps inside the pane, so with the front sideline scrolled away
 * it waits along the pane's edge on the audience's side. The word gives way to every other layer
 * over the field (the editing bars, the display bar, the zoom box), sliding along the line; with
 * nowhere clear it hides. The audience's own view has no mark: the audience is where it always is.
 */
export function AudienceMark({
    fieldProperties,
}: {
    fieldProperties: FieldProperties;
}) {
    const view = useFieldViewStore();
    const [word, setWord] = useState<HTMLDivElement | null>(null);
    const noteLayer = useFieldLayerRef<HTMLDivElement>({ watchSize: false });
    const ref = useCallback(
        (el: HTMLDivElement | null) => {
            setWord(el);
            noteLayer(el);
        },
        [noteLayer],
    );
    const [size, setSize] = useState({ width: 0, height: 0 });
    const shown = view.turn !== 0 && view.width > 0;
    const layers = useOtherLayers(word);
    useLayoutEffect(() => {
        if (!word) return;
        const measure = () =>
            setSize({ width: word.offsetWidth, height: word.offsetHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(word);
        return () => observer.disconnect();
    }, [word]);
    if (!shown) return null;

    const { centerFrontPoint, bottomLabelsVisible, width } = fieldProperties;
    const frontY = centerFrontPoint.yPixels;
    // Toward the audience on screen (the field's front), and along the sideline
    const out = shownDirection(view, 0, 1);
    const along = { x: -out.y, y: out.x };
    const reach =
        (Math.abs(out.x) * size.width + Math.abs(out.y) * size.height) / 2;
    const away =
        (bottomLabelsVisible ? LABEL_ROOM * view.zoom : 0) + GAP + reach;
    const wanted = plus(
        fieldToElement(view, centerFrontPoint.xPixels, frontY),
        out,
        away,
    );
    // Kept inside the pane: the whole line moves in with the word, toward the field
    const keepIn = (at: number, half: number, room: number) =>
        Math.min(Math.max(at, EDGE + half), room - EDGE - half);
    const held = {
        x: keepIn(wanted.x, size.width / 2, view.width),
        y: keepIn(wanted.y, size.height / 2, view.height),
    };
    const inward = dot({ x: held.x - wanted.x, y: held.y - wanted.y }, out);
    const middle = plus(wanted, out, inward);
    // Waiting at the pane's edge, over the field: a plain backing keeps the field's lines off the word
    const pinned = inward < -0.5;
    const ends = [
        plus(plus(fieldToElement(view, 0, frontY), out, away), out, inward),
        plus(plus(fieldToElement(view, width, frontY), out, away), out, inward),
    ];
    const from = dot(ends[0]!, along) < dot(ends[1]!, along) ? 0 : 1;
    const start = ends[from]!;
    const end = ends[1 - from]!;
    const length = dot({ x: end.x - start.x, y: end.y - start.y }, along);

    // The word slides along the line, off whatever else is there
    const spot = slideClear(
        {
            left: middle.x - size.width / 2,
            top: middle.y - size.height / 2,
            width: size.width,
            height: size.height,
        },
        along,
        layers,
        {
            left: EDGE,
            top: EDGE,
            width: view.width - 2 * EDGE,
            height: view.height - 2 * EDGE,
        },
    );
    // The line, broken round the word and round every other layer it passes under
    const pieces = lineOutside(
        start,
        along,
        length,
        spot ? [...layers, spot] : layers,
        WORD_GAP,
    );
    const at = (t: number) => plus(start, along, t);

    return (
        <>
            <svg
                className="text-text-subtitle pointer-events-none absolute inset-0 z-10 overflow-hidden"
                width={view.width}
                height={view.height}
                data-testid="fieldAudienceLine"
            >
                <g stroke="currentColor" strokeWidth={LINE_WIDTH}>
                    {pieces.map(([a, b]) => {
                        const p = at(a);
                        const q = at(b);
                        return (
                            <line key={a} x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
                        );
                    })}
                    {/* An end's tick only where the line reaches that end */}
                    {[
                        ...(pieces[0]?.[0] === 0 ? [start] : []),
                        ...(pieces.at(-1)?.[1] === length ? [end] : []),
                    ].map((p, i) => (
                        <line
                            key={`tick${i}`}
                            x1={p.x - out.x * TICK}
                            y1={p.y - out.y * TICK}
                            x2={p.x + out.x * TICK}
                            y2={p.y + out.y * TICK}
                        />
                    ))}
                </g>
            </svg>
            <div
                ref={ref}
                className={clsx(
                    "text-sub text-text-subtitle pointer-events-none absolute z-10 font-semibold tracking-wide whitespace-nowrap uppercase",
                    pinned && "bg-bg-1 rounded-6 px-6",
                )}
                style={{
                    left: spot?.left ?? middle.x - size.width / 2,
                    top: spot?.top ?? middle.y - size.height / 2,
                    visibility: size.width && spot ? "visible" : "hidden",
                    // Readable over a venue under the field
                    textShadow: HALO,
                    letterSpacing: "0.2em",
                }}
                data-testid="fieldAudienceMark"
                data-field-layer="info"
            >
                <T keyName="field.audienceMark" />
            </div>
        </>
    );
}
