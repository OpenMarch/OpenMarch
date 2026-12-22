import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useTranslate } from "@tolgee/react";
import { RobotIcon } from "@phosphor-icons/react";
import { useAgentHighlightStore } from "@/agents/agentHighlightStore";
import type { FieldItems } from "./fieldItems";
import type { FieldMarchers } from "./fieldMarchers";
import { fieldToElement, useFieldViewStore } from "./fieldView";
import { ringReach } from "./selectionRing";

/**
 * Temporary agent highlight drawn over the 2D field (`show_on_field` in `"highlight"` mode).
 * Draws an open-top accent-purple arc in screen space around each pointed-at performer so the
 * drill-number label above the dot stays unobstructed and the color matches the agent badge and
 * pill (distinct from the blue selection ring and orange snap guides), without ever touching
 * `SelectedMarchersStore`. Dismissal (next click/tap anywhere or auto-timeout) is managed by
 * `agentHighlightStore`.
 */

/** Accent purple (`--color-accent`), matching the agent badge and title-bar pill (purple = agent). */
export const AGENT_HIGHLIGHT_INK = "var(--color-accent)";

const RING_GAP_PX = 2;
const RING_STROKE_PX = 2.5;
const HALO_STROKE_PX = 5.5;
const OUTLINE_DASH = "6 4";
/**
 * Arc endpoints sit 25° above horizontal on each side, leaving a 130° opening at the top so the
 * drill-number label above the dot is never crossed.
 */
const ARC_TOP_ANGLE_RAD = (25 * Math.PI) / 180;
const BADGE_LABEL_CLEARANCE_PX = 18;
const BADGE_EDGE_PAD_PX = 12;

interface HighlightedPoint {
    readonly id: number;
    readonly x: number;
    readonly y: number;
}

interface HighlightedOutline {
    readonly id: number;
    readonly points: readonly { readonly x: number; readonly y: number }[];
    readonly closed: boolean;
}

interface HighlightDrawData {
    readonly points: readonly HighlightedPoint[];
    readonly outlines: readonly HighlightedOutline[];
}

function openTopArcPath(cx: number, cy: number, r: number): string {
    const dx = r * Math.cos(ARC_TOP_ANGLE_RAD);
    const dy = r * Math.sin(ARC_TOP_ANGLE_RAD);
    return `M ${cx + dx} ${cy - dy} A ${r} ${r} 0 1 1 ${cx - dx} ${cy - dy}`;
}

function collectHighlightData(
    ids: readonly number[],
    marchers: FieldMarchers,
    items: FieldItems,
): HighlightDrawData {
    const wanted = new Set(ids);
    const points: HighlightedPoint[] = [];
    const outlines: HighlightedOutline[] = [];

    for (let i = 0; i < marchers.ids.length; i++) {
        const id = marchers.ids[i]!;
        if (!wanted.has(id) || marchers.hidden[i]) continue;
        if (marchers.isItem[i]) {
            const outline = items.outlineOf(id);
            if (outline && outline.points.length > 0) {
                outlines.push({
                    id,
                    points: outline.points,
                    closed: outline.closed,
                });
            }
            continue;
        }
        points.push({
            id,
            x: marchers.positions[i * 2]!,
            y: marchers.positions[i * 2 + 1]!,
        });
    }

    return { points, outlines };
}

function useFieldVersions(marchers: FieldMarchers, items: FieldItems): string {
    const subscribe = useCallback(
        (listener: () => void) => {
            const offMarchers = marchers.subscribe(listener);
            const offItems = items.subscribe(listener);
            return () => {
                offMarchers();
                offItems();
            };
        },
        [marchers, items],
    );
    return useSyncExternalStore(
        subscribe,
        () =>
            `${marchers.version}:${marchers.appearanceVersion}:${items.version}`,
    );
}

/** SVG open-top highlight arcs and prop outlines rendered inside `<svg data-testid="fieldOverlay">`. */
export function AgentHighlightRings({
    marchers,
    items,
}: {
    marchers: FieldMarchers;
    items: FieldItems;
}) {
    const highlight = useAgentHighlightStore((s) => s.highlight);
    const versions = useFieldVersions(marchers, items);
    const view = useFieldViewStore();

    const data = useMemo(() => {
        if (!highlight) return null;
        return collectHighlightData(highlight.marcherIds, marchers, items);
        // `versions` tracks live mutations of `marchers` and `items`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [highlight, marchers, items, versions]);

    if (!highlight || !data) return null;
    if (data.points.length === 0 && data.outlines.length === 0) return null;

    const ringRadiusPx = ringReach(view.zoom) * view.zoom + RING_GAP_PX;

    return (
        <g
            key={highlight.token}
            data-testid="agentFieldHighlightRings"
            pointerEvents="none"
        >
            {data.points.map((pt) => {
                const screen = fieldToElement(view, pt.x, pt.y);
                const d = openTopArcPath(screen.x, screen.y, ringRadiusPx);
                return (
                    <g key={pt.id} data-testid="agentFieldHighlightRing">
                        <path
                            d={d}
                            fill="none"
                            stroke={AGENT_HIGHLIGHT_INK}
                            strokeOpacity={0.18}
                            strokeWidth={HALO_STROKE_PX}
                            strokeLinecap="round"
                        />
                        <path
                            d={d}
                            fill="none"
                            stroke={AGENT_HIGHLIGHT_INK}
                            strokeWidth={RING_STROKE_PX}
                            strokeLinecap="round"
                        />
                    </g>
                );
            })}
            {data.outlines.map((outline) => {
                const pts = outline.points
                    .map((p) => {
                        const screen = fieldToElement(view, p.x, p.y);
                        return `${screen.x},${screen.y}`;
                    })
                    .join(" ");
                const ShapeTag = outline.closed ? "polygon" : "polyline";
                return (
                    <g key={outline.id} data-testid="agentFieldHighlightRing">
                        <ShapeTag
                            points={pts}
                            fill="none"
                            stroke={AGENT_HIGHLIGHT_INK}
                            strokeOpacity={0.18}
                            strokeWidth={HALO_STROKE_PX}
                        />
                        <ShapeTag
                            points={pts}
                            fill="none"
                            stroke={AGENT_HIGHLIGHT_INK}
                            strokeWidth={RING_STROKE_PX}
                            strokeDasharray={OUTLINE_DASH}
                        />
                    </g>
                );
            })}
        </g>
    );
}

/** Compact badge naming the agent that pointed at performers on the field. */
export function AgentHighlightBadge({
    marchers,
    items,
}: {
    marchers: FieldMarchers;
    items: FieldItems;
}) {
    const { t } = useTranslate();
    const highlight = useAgentHighlightStore((s) => s.highlight);
    const versions = useFieldVersions(marchers, items);
    const view = useFieldViewStore();

    const anchor = useMemo(() => {
        if (!highlight) return null;
        const data = collectHighlightData(
            highlight.marcherIds,
            marchers,
            items,
        );
        const screenPoints: { x: number; y: number }[] = [];
        for (const pt of data.points) {
            screenPoints.push(fieldToElement(view, pt.x, pt.y));
        }
        for (const outline of data.outlines) {
            for (const pt of outline.points) {
                screenPoints.push(fieldToElement(view, pt.x, pt.y));
            }
        }
        if (screenPoints.length === 0) return null;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        for (const p of screenPoints) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
        }
        const cx = (minX + maxX) / 2;
        const clampedX =
            view.width > 0
                ? Math.min(
                      Math.max(cx, BADGE_EDGE_PAD_PX),
                      Math.max(
                          BADGE_EDGE_PAD_PX,
                          view.width - BADGE_EDGE_PAD_PX,
                      ),
                  )
                : cx;
        const badgeOffset =
            ringReach(view.zoom) * view.zoom + BADGE_LABEL_CLEARANCE_PX;
        const top = Math.max(BADGE_EDGE_PAD_PX, minY - badgeOffset);
        return { x: clampedX, y: top };
        // `versions` tracks live mutations of `marchers` and `items`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [highlight, marchers, items, view, versions]);

    if (!highlight || !anchor) return null;

    return (
        <div
            key={highlight.token}
            data-testid="agentFieldHighlightBadge"
            className="bg-modal border-stroke shadow-modal text-sub text-text animate-scale-in backdrop-blur-32 pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-6 rounded-full border px-8 py-4 whitespace-nowrap"
            style={{ left: anchor.x, top: anchor.y }}
        >
            <RobotIcon
                size={14}
                weight="fill"
                className="text-accent shrink-0"
                aria-hidden
            />
            <span>
                {t("agents.field.pointedAt", { agent: highlight.agent })}
            </span>
        </div>
    );
}
