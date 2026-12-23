import { useEffect, useMemo, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import type { FieldProperties, Resolver } from "@openmarch/core";
import type Page from "@/global/classes/Page";
import { db } from "@/global/database/db";
import type { MarkerShape } from "@/field/markerShape";
import { useCollisionStore } from "@/stores/CollisionStore";
import {
    fieldBeat,
    isolatedTimeline,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    resolverSpans,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    marksByMarcher,
    notDefinedAt,
    offKeyframeAt,
    readMarcherState,
    type MarcherStateRead,
} from "@/timeline/marcherState";
import { useHeldMarksStore } from "@/timeline/useHeldMarks";
import { useTimelineFocusScene } from "@/timeline/useTimelineFocusScene";
import { ghostColorFor } from "@/timeline/useTimelineFocusScene";
import { useTimelinePathSamples } from "@/timeline/useTimelinePathSamples";
import {
    planCollisionOverlay,
    planFocusOverlay,
    planPathOverlay,
    type OverlayPlan,
} from "@/field/timelineOverlays";
import { FieldDimming } from "./fieldDimming";
import { FieldNotDefined } from "./fieldNotDefined";

/**
 * Everything the timeline draws on the field (fork #201): the selected page's
 * next pathways, midpoints, endpoints and step-size warnings
 * (`useTimelinePathSamples`), an isolated move's focus scene
 * (`useTimelineFocusScene`, which also publishes the isolation plan the
 * playhead driver draws members at), collision markers (`useCollisionStore`),
 * who's dimmed, and who's Not defined and off a keyframe (#478). `hiddenIds`, the edited shape's
 * marchers while it's seen on its own (#558), drop out of all of it: no dot,
 * label, path or collision mark. Plans change on page changes,
 * edits and setting changes, never per frame; dimming and the decided look
 * go to the layers through {@link FieldDimming} and {@link FieldNotDefined},
 * outside React.
 */
// eslint-disable-next-line max-lines-per-function
export function useTimelineVisuals({
    isPlaying,
    selectedPage,
    pages,
    marcherIds,
    fieldProperties,
    hiddenIds = null,
    shapeOf,
}: {
    isPlaying: boolean;
    selectedPage: Page | null;
    pages: readonly Page[];
    marcherIds: readonly number[] | undefined;
    fieldProperties: FieldProperties | undefined;
    hiddenIds?: ReadonlySet<number> | null;
    /** Each marcher's shape, for isolation's marks of where marchers are */
    shapeOf?: (marcherId: number) => MarkerShape;
}): {
    paths: OverlayPlan | null;
    focus: OverlayPlan | null;
    collisions: OverlayPlan | null;
    dimming: FieldDimming;
    look: FieldNotDefined;
    /** Whether the resolver is ready: the timeline draws nothing before. */
    ready: boolean;
} {
    // Drawn from the resolver only once it's ready
    const ready = useTimelineResolverStore((s) => s.status === "ready");
    const settings = useUiSettingsStore(
        useShallow((s) => ({
            nextPaths: s.uiSettings.nextPaths,
            stepSizeWarnings: s.uiSettings.stepSizeWarnings,
            showCollisions: s.uiSettings.showCollisions,
        })),
    );
    // Isolation's own paths and ghosts replace the page's paths
    const isolating = useTimelineSelectionStore((s) => s.isolation !== null);
    const nextPathsEnabled = settings.nextPaths && !isolating;
    const stepSizeWarningsEnabled = settings.stepSizeWarnings && !isolating;

    const { nextPaths } = useTimelinePathSamples({
        enabled: ready,
        isPlaying,
        selectedPage,
        pages,
        marcherIds,
        nextPathsEnabled,
        stepSizeWarningsEnabled,
    });
    const paths = useMemo(
        () =>
            ready && marcherIds && fieldProperties
                ? planPathOverlay({
                      marcherIds: hiddenIds
                          ? marcherIds.filter((id) => !hiddenIds.has(id))
                          : marcherIds,
                      nextPaths,
                      nextPathsEnabled,
                      stepSizeWarningsEnabled,
                      fieldProperties,
                  })
                : null,
        [
            ready,
            marcherIds,
            nextPaths,
            nextPathsEnabled,
            stepSizeWarningsEnabled,
            fieldProperties,
            hiddenIds,
        ],
    );

    const { scene, emphasis } = useTimelineFocusScene({
        database: db,
        enabled: ready,
    });
    const theme = fieldProperties?.theme;
    const focus = useMemo(
        () =>
            scene && theme
                ? planFocusOverlay(
                      scene,
                      ghostColorFor(theme),
                      emphasis,
                      shapeOf,
                  )
                : null,
        [scene, theme, emphasis, shapeOf],
    );

    // The selected page's collisions
    const { currentCollisions, setCurrentCollision } = useCollisionStore();
    useEffect(() => {
        setCurrentCollision(selectedPage);
    }, [selectedPage, setCurrentCollision]);
    const collisions = useMemo(() => {
        const shown = hiddenIds
            ? currentCollisions.filter(
                  (c) =>
                      !hiddenIds.has(c.marcher1Id) &&
                      !hiddenIds.has(c.marcher2Id),
              )
            : currentCollisions;
        return !isPlaying && settings.showCollisions && shown.length
            ? planCollisionOverlay(shown)
            : null;
    }, [isPlaying, settings.showCollisions, currentCollisions, hiddenIds]);

    const dimming = useFieldDimming(ready);
    useEffect(() => dimming.setHidden(hiddenIds), [dimming, hiddenIds]);
    const look = useFieldStateLook(ready, isPlaying);
    return { paths, focus, collisions, dimming, look, ready };
}

/**
 * UI-9: while a move is isolated, the marchers outside it are dimmed, once the
 * resolver is ready. Follows the store outside React; `FieldDimming` ignores updates that keep the same members, such as
 * the window moving inside the move.
 */
function useFieldDimming(enabled: boolean): FieldDimming {
    const dimming = useMemo(() => new FieldDimming(), []);
    useEffect(() => {
        const update = () => {
            const isolated = enabled
                ? isolatedTimeline(useTimelineSelectionStore.getState())
                : null;
            dimming.set(isolated?.marcherIds ?? null);
        };
        update();
        const unsubscribes = [
            useTimelineSelectionStore.subscribe((state, previous) => {
                if (
                    state.isolation !== previous.isolation ||
                    state.storedTimelines !== previous.storedTimelines
                )
                    update();
            }),
        ];
        return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    }, [dimming, enabled]);
    return dimming;
}

/**
 * #478 (holds decisions 8 and 9): while paused or scrubbing, the marchers that are Not defined on
 * the count shown are drawn with a dashed edge; Defined, Moving and Held marchers are solid. Labels
 * are bold only on a keyframe (Defined). Playing, everyone is solid and bold. The states are the
 * one calculation's (`marcherState.ts`, ADR 0012 §8.3).
 *
 * Each marcher's state read is worked out once per set of spans (`spansVersion`) and of Held marks, so a
 * playhead move only looks it up. `FieldNotDefined` redraws only when the look
 * changes. Stopping eases the look in (#302), unless the system asks for reduced motion. The
 * count is the one the field draws (`fieldBeat`), so a dragged start flag (UI-26) shows its own.
 */
function useFieldStateLook(
    ready: boolean,
    isPlaying: boolean,
): FieldNotDefined {
    const look = useMemo(() => new FieldNotDefined(), []);
    const played = useRef(false);
    const enabled = ready && !isPlaying;
    useEffect(() => {
        if (!enabled) {
            if (isPlaying) played.current = true;
            look.set(null);
            return;
        }
        // Only the first look after playback eases in; later ones are instant
        let ease = played.current && !prefersReducedMotion();
        played.current = false;
        let reads: ReadonlyMap<number, MarcherStateRead> | null = null;
        const update = () => {
            const { resolver, version } = useTimelineResolverStore.getState();
            if (!resolver) {
                look.set(null);
                return;
            }
            // The Held marks are read after each resolver version (`useHeldMarksHost`): until
            // they arrive, keep the look as it is, so a Held marcher doesn't flash Not defined
            // (after Hold from last keyframe, undo, redo or opening a file)
            if (useHeldMarksStore.getState().version !== version) return;
            reads ??= readStates(resolver);
            const beat = fieldBeat(useTimelineSelectionStore.getState());
            look.set(
                {
                    notDefined: notDefinedAt(reads, beat),
                    offKeyframe: offKeyframeAt(reads, beat),
                },
                { ease },
            );
            ease = false;
        };
        // Called inside the stores' writes: a failed update mustn't stop their other listeners
        const safely = (fresh: boolean) => {
            if (fresh) reads = null;
            try {
                update();
            } catch (error) {
                console.error("Error finding the Not defined marchers", error);
            }
        };
        safely(true);
        const unsubscribes = [
            useTimelineResolverStore.subscribe((state, previous) => {
                // Only new spans mean new reads; an edit of where people go keeps them
                const fresh =
                    state.spansVersion !== previous.spansVersion ||
                    state.resolver !== previous.resolver;
                if (fresh || state.version !== previous.version) safely(fresh);
            }),
            useHeldMarksStore.subscribe((state, previous) => {
                const fresh = state.marks !== previous.marks;
                if (fresh || state.version !== previous.version) safely(fresh);
            }),
            useTimelineSelectionStore.subscribe((state, previous) => {
                if (fieldBeat(state) !== fieldBeat(previous)) safely(false);
            }),
        ];
        return () => {
            for (const unsubscribe of unsubscribes) unsubscribe();
        };
    }, [look, enabled, isPlaying]);
    return look;
}

/** Each marcher's state read, worked out once per set of spans and marks. */
function readStates(resolver: Resolver): Map<number, MarcherStateRead> {
    const marks = marksByMarcher(useHeldMarksStore.getState().marks);
    const reads = new Map<number, MarcherStateRead>();
    for (const id of resolver.marcherIds())
        reads.set(
            id,
            readMarcherState(resolverSpans(resolver, id), marks.get(id) ?? []),
        );
    return reads;
}

const prefersReducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
