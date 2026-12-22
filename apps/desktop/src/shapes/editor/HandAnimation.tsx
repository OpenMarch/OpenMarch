import { useMemo } from "react";
import { rgbaToString } from "@openmarch/core";
import type { XY } from "../types";
import { PictureGround, useFieldTheme } from "./OrderAnimation";
import { ORDER_ANIMATION_SIZE } from "./orderAnimations";

/**
 * By hand's walking picture in its tip (owner, 2026-12-01: show someone clicking and dragging to
 * set the order): a pointer drags through five marchers, numbering them as it passes, then through
 * five spots, numbering those, each pair's walk drawn as it's made; then everyone walks to their
 * spot, and it starts again. Drawn as the field draws picking: pick numbers and walks in the
 * shape's color. SVG animation, every part on one clock so they stay in step. With reduced motion
 * it's a still: the numbers and walks, nobody moving, no pointer.
 */

const { width: W, height: H } = ORDER_ANIMATION_SIZE;
/** One loop, in seconds */
const LOOP_S = 6;
/** A marcher's dot and a spot, as in the option pictures */
const R = 3.5;
const SPOT_R = 2.6;
const GHOST_OPACITY = 0.35;
const WALK_ALPHA = 0.4;

/** Where the five marchers stand, scattered, and the five spots on a line in front */
const MARCHERS: readonly XY[] = [
    { x: 40, y: 24 },
    { x: 74, y: 14 },
    { x: 106, y: 32 },
    { x: 140, y: 16 },
    { x: 174, y: 28 },
];
const SPOTS: readonly XY[] = [36, 72, 108, 144, 180].map((x) => ({
    x,
    y: H - 22,
}));

/** The loop's moments, as fractions of it */
const T = {
    show: 0.03,
    /** The pointer presses before the first marcher, passes one every `pass` */
    pressMarchers: 0.08,
    firstMarcher: 0.12,
    pass: 0.055,
    pressSpots: 0.46,
    firstSpot: 0.5,
    walk: 0.8,
    walked: 0.9,
    fade: 0.96,
} as const;
const marcherAt = (i: number) => T.firstMarcher + i * T.pass;
const spotAt = (i: number) => T.firstSpot + i * T.pass;
const releaseMarchers = marcherAt(MARCHERS.length - 1) + 0.03;
const releaseSpots = spotAt(SPOTS.length - 1) + 0.03;

/** Where a drag starts, just before what it passes through */
const before = (p: XY): XY => ({ x: p.x - 14, y: p.y - 4 });

/** An `<animate>` on the loop's clock, through `values` at the fractions `times` */
function Animate({
    attr,
    values,
    times,
}: {
    attr: string;
    values: readonly (number | string)[];
    times: readonly number[];
}) {
    return (
        <animate
            attributeName={attr}
            values={values.join(";")}
            keyTimes={times.map((t) => t.toFixed(4)).join(";")}
            dur={`${LOOP_S}s`}
            repeatCount="indefinite"
        />
    );
}

/** Shown from `at` until the walk ends (the pick numbers), on the loop's clock */
const appear = (at: number, until: number = T.walk) => (
    <Animate
        attr="opacity"
        values={[0, 0, 1, 1, 0, 0]}
        times={[0, at, at + 0.01, until, until + 0.03, 1]}
    />
);

/** A drag's trail through `points`, drawn as the pointer goes, gone once let go */
function Trail({
    points,
    from,
    times,
    release,
    stroke,
}: {
    points: readonly XY[];
    from: number;
    times: readonly number[];
    release: number;
    stroke: string;
}) {
    // How far along the trail each point is, so it keeps up with the pointer
    const lengths = points.slice(1).map((p, i) => {
        const q = points[i]!;
        return Math.hypot(p.x - q.x, p.y - q.y);
    });
    const total = lengths.reduce((a, b) => a + b, 0);
    let run = 0;
    const along = [0, ...lengths.map((l) => (run += l) / total)];
    return (
        <polyline
            points={points.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke={stroke}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 1"
            opacity={0}
        >
            <Animate
                attr="stroke-dashoffset"
                values={[1, 1, ...along.map((a) => 1 - a), 0]}
                times={[0, from, ...times, 1]}
            />
            <Animate
                attr="opacity"
                values={[0, 0, 0.5, 0.5, 0, 0]}
                times={[0, from, from + 0.005, release, release + 0.03, 1]}
            />
        </polyline>
    );
}

export function HandAnimation({ testId }: { testId?: string }) {
    const theme = useFieldTheme();
    const still = useMemo(
        () =>
            typeof window !== "undefined" &&
            (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
                false),
        [],
    );
    const shape = rgbaToString(theme.shape);
    const walk = rgbaToString({ ...theme.shape, a: WALK_ALPHA });
    const fill = rgbaToString(theme.defaultMarcher.fill);
    const outline = rgbaToString(theme.defaultMarcher.outline);
    // The pointer: in, a drag through the marchers, over to the spots, a drag through them, out
    const marcherPath = [before(MARCHERS[0]!), ...MARCHERS];
    const spotPath = [before(SPOTS[0]!), ...SPOTS];
    const marcherTimes = [
        T.pressMarchers,
        ...MARCHERS.map((_, i) => marcherAt(i)),
    ];
    const spotTimes = [T.pressSpots, ...SPOTS.map((_, i) => spotAt(i))];
    const pointer: { at: XY; t: number }[] = [
        { at: { x: 16, y: 6 }, t: 0 },
        { at: { x: 16, y: 6 }, t: T.show },
        ...marcherPath.map((at, i) => ({ at, t: marcherTimes[i]! })),
        ...spotPath.map((at, i) => ({ at, t: spotTimes[i]! })),
        { at: { x: W - 12, y: H - 8 }, t: T.walk },
        { at: { x: W - 12, y: H - 8 }, t: 1 },
    ];
    const pressed = (from: number, to: number) => [
        from,
        from + 0.005,
        to,
        to + 0.005,
    ];
    return (
        <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            aria-hidden
            focusable={false}
            className="rounded-4 shrink-0"
            data-testid={testId}
            data-still={still || undefined}
        >
            <PictureGround theme={theme} origin={SPOTS[0]!} />
            {MARCHERS.map((m, i) => (
                <circle
                    key={`ghost-${i}`}
                    cx={m.x}
                    cy={m.y}
                    r={R}
                    fill={fill}
                    opacity={GHOST_OPACITY}
                />
            ))}
            {/* Each pair's walk, drawn once its spot is picked */}
            {MARCHERS.map((m, i) => (
                <line
                    key={`walk-${i}`}
                    x1={m.x}
                    y1={m.y}
                    x2={SPOTS[i]!.x}
                    y2={SPOTS[i]!.y}
                    stroke={walk}
                    strokeWidth={1}
                >
                    {!still && appear(spotAt(i), T.fade)}
                </line>
            ))}
            {SPOTS.map((p, i) => (
                <circle
                    key={`spot-${i}`}
                    cx={p.x}
                    cy={p.y}
                    r={SPOT_R}
                    fill={shape}
                    stroke="white"
                    strokeWidth={1}
                />
            ))}
            {!still && (
                <>
                    <Trail
                        points={marcherPath}
                        from={T.pressMarchers}
                        times={marcherTimes}
                        release={releaseMarchers}
                        stroke={shape}
                    />
                    <Trail
                        points={spotPath}
                        from={T.pressSpots}
                        times={spotTimes}
                        release={releaseSpots}
                        stroke={shape}
                    />
                </>
            )}
            {/* The pick numbers, at both ends, as the field numbers a pair */}
            {[
                ...MARCHERS.map((p, i) => ({
                    p,
                    i,
                    at: marcherAt(i),
                    key: "m",
                })),
                ...SPOTS.map((p, i) => ({ p, i, at: spotAt(i), key: "s" })),
            ].map(({ p, i, at, key }) => (
                <text
                    key={`${key}${i}`}
                    x={p.x - 6}
                    y={p.y - 5}
                    textAnchor="end"
                    fontSize={9}
                    fontWeight={700}
                    fill={shape}
                    data-testid={testId ? `${testId}-number` : undefined}
                >
                    {i + 1}
                    {!still && appear(at)}
                </text>
            ))}
            {MARCHERS.map((m, i) => {
                const dx = SPOTS[i]!.x - m.x;
                const dy = SPOTS[i]!.y - m.y;
                return (
                    <g
                        key={`walker-${i}`}
                        data-testid={testId ? `${testId}-marcher` : undefined}
                    >
                        {!still && (
                            <animateTransform
                                attributeName="transform"
                                type="translate"
                                values={`0 0;0 0;${dx} ${dy};${dx} ${dy}`}
                                keyTimes={`0;${T.walk};${T.walked};1`}
                                dur={`${LOOP_S}s`}
                                repeatCount="indefinite"
                            />
                        )}
                        <circle
                            cx={m.x}
                            cy={m.y}
                            r={R}
                            fill={fill}
                            stroke={outline}
                            strokeWidth={0.5}
                        />
                        {/* Ringed as the pointer passes over it */}
                        {!still && (
                            <circle
                                cx={m.x}
                                cy={m.y}
                                r={R + 2}
                                fill="none"
                                stroke={shape}
                                strokeWidth={1}
                                opacity={0}
                            >
                                <Animate
                                    attr="opacity"
                                    values={[0, 0, 1, 1, 0, 0]}
                                    times={[
                                        0,
                                        marcherAt(i),
                                        marcherAt(i) + 0.01,
                                        T.walk,
                                        T.walk + 0.03,
                                        1,
                                    ]}
                                />
                            </circle>
                        )}
                    </g>
                );
            })}
            {!still && (
                <g data-testid={testId ? `${testId}-pointer` : undefined}>
                    <animateTransform
                        attributeName="transform"
                        type="translate"
                        values={pointer
                            .map(({ at }) => `${at.x} ${at.y}`)
                            .join(";")}
                        keyTimes={pointer
                            .map(({ t }) => t.toFixed(4))
                            .join(";")}
                        dur={`${LOOP_S}s`}
                        repeatCount="indefinite"
                    />
                    {/* Pressed: a ring at the pointer's tip while it drags */}
                    <circle r={4} fill={shape} opacity={0}>
                        <Animate
                            attr="opacity"
                            values={[0, 0, 0.35, 0.35, 0, 0, 0.35, 0.35, 0, 0]}
                            times={[
                                0,
                                ...pressed(T.pressMarchers, releaseMarchers),
                                ...pressed(T.pressSpots, releaseSpots),
                                1,
                            ]}
                        />
                    </circle>
                    {/* An arrow pointer, its tip at the point */}
                    <path
                        d="M0 0 L0 11 L3 8.2 L5.2 12.6 L7 11.8 L4.9 7.5 L8.6 7.3 Z"
                        fill="black"
                        stroke="white"
                        strokeWidth={0.9}
                        strokeLinejoin="round"
                    >
                        <Animate
                            attr="opacity"
                            values={[0, 0, 1, 1, 0, 0]}
                            times={[0, 0.005, T.show, T.walk, T.walk + 0.03, 1]}
                        />
                    </path>
                </g>
            )}
        </svg>
    );
}
