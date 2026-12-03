/**
 * Performer blocks for the 3D View (P4.2, ADR 0010 D-7, design.md §8,
 * ui.md UI-4).
 *
 * - One `InstancedMesh` of cylinders (0.3 m radius, 1.75 m tall) standing on
 *   the ground, one instance per marcher.
 * - Colors and visibility follow the selected page's appearance cascade
 *   (tags, section, field theme), the same values the 2D
 *   canvas applies to its marchers.
 * - Selected marchers get an accent ring at their feet: a second instanced
 *   mesh, drawn only for the selected ones.
 * - Matrices update in `useFrame` from the sync store's `showMs()`. When the
 *   editor is paused, the store holds the selected page's end, so the blocks
 *   hold that page like the 2D canvas. Nothing is recomputed while the show
 *   time and the inputs stay the same.
 * - Paused, the om-pose marchers stand in the closed position (at attention,
 *   feet together, on their dots) unless the viewer chose the actual step
 *   (`pausedPose.ts`); playing always shows the actual motion.
 * - A performer whose dot is on a pit instrument's playing spot plays it
 *   (docs/3d/instruments.md §6): snapped onto the spot, facing the
 *   instrument, holding still in the playing pose (`pitPlayers.ts`). Only
 *   the drawing moves; the drill keeps their dot.
 * - A performer standing on a podium holds its stance (`PODIUM_CLIP`, second
 *   position: feet apart) instead of their step, at attention until that
 *   clip is baked; off the podium they march their drill again.
 * - Each performer holds what their Equipment cues say at each count (ADR
 *   0015 D-6): their section's piece, another (a rifle, a sabre, a flag) or
 *   nothing, swapped on the cue's count (`equipmentSpans.ts`).
 *
 * - The camera can follow a performer (`camera/followStore.ts`): this
 *   tells it where each one is drawn (`camera/performerTrack.ts`) after
 *   every frame that moves them, and leaves out the body of the one whose
 *   eyes the camera looks through.
 *
 * Meshes and buffers are rebuilt only when the marcher set changes.
 */
// cspell:ignore metalness
import { registerPicker } from "../scenePick";
import { pickMarchers } from "../camera/inputMath";
import { pickPerformerIndex } from "../camera/followMath";
import { useFollowStore } from "../camera/followStore";
import { performersMoved, setPerformerSource } from "../camera/performerTrack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { recheckUniformPack } from "@/hooks/queries/useUniformPack";
import {
    type CueHoldStyle,
    type CueSection,
    type FieldProperties,
    type RgbaColor,
} from "@openmarch/core";
import {
    Color,
    CylinderGeometry,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedMesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    RingGeometry,
    SRGBColorSpace,
} from "three";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { marcherAppearancesQueryOptions } from "@/hooks/queries/useMarcherAppearances";
import { allSectionAppearancesQueryOptions } from "@/hooks/queries/useSectionAppearances";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { brassFinishOf, tubaModelOf } from "@/view3d/core/venueSettings";
import { cueSectionsOf } from "./cueSections";
import {
    guardUniformPresetOf,
    uniformPresetOf,
} from "@/view3d/core/marchers/uniformPresets";
import { GROUND_LAYER, setGroundLayer } from "@/view3d/core/environment";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { workspaceSettingsQueryOptions } from "@/hooks/queries/useWorkspaceSettings";
import { performerDefaults } from "@/view3d/core/performerDefaults";
import { useHoldStyles } from "./useHoldStyles";
import { isPercussionSection } from "@/view3d/core/marchers/crab";
import {
    FRONT_HEADING,
    isEyesFrontSection,
} from "@/view3d/core/marchers/facing";
import {
    buildCountClock,
    countAt,
    msAtCount,
} from "@/view3d/core/marchers/countClock";
import { plannedClips, eventRows } from "@/view3d/core/marchers/planner";
import {
    CLASS_HEIGHT_M,
    defaultPerformerBody,
    bassOptions,
    fillToNumber,
    sectionUniform,
} from "@/view3d/core/marchers/looks";
import { useShowPositions } from "@/view3d/positions";
import { useShowProps } from "@/hooks/useShowProps";
import {
    findPerformerPlayers,
    findPerformersOnPodiums,
    writePerformerLifts,
    writePerformerPodiumStands,
} from "../props/performerLift";
import { PLAYING_CLIP, writePlayers } from "@/view3d/core/pit/pitPlayers";
import { PODIUM_CLIP } from "@/view3d/core/props/platformLift";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import type { View3dSelection } from "@/view3d/sync/protocol";
import { useView3dSceneStore } from "../sceneStore";
import { requestDraw } from "../drawWake";
import {
    PERFORMER_HEIGHT,
    PERFORMER_RADIUS,
    RING_INNER_RADIUS,
    RING_OUTER_RADIUS,
    buildPerformerSlots,
    readAccentColor,
    writePerformerLooks,
    writePerformerMatrices,
    writePerformerPositions,
    writeRingMatrices,
} from "./performerData";
import type { MarcherSlotLook } from "./marchers/marcherBodies";
import {
    bandMovingCounts,
    compileWindowCues,
    MarcherMotion,
    planShow,
    STEP_AHEAD,
    type HornSlot,
    type ShowPlans,
} from "./marchers/marcherMotion";
import {
    clipName,
    useMarcherAssets,
    useMarcherBodies,
} from "./marchers/useMarcherBodies";
import { useMarcherFlats } from "./marchers/useMarcherFlats";
import { useFlatsWear } from "@/view3d/window/uniformPack/useFlatsWear";
import { clipsToLoad, flatsBody } from "./marchers/marcherBodies";
import {
    flatsDpi,
    type UniformPackValue,
} from "@/view3d/core/marchers/uniformArtwork";
import { useSettledFlatsWear } from "@/view3d/window/uniformPack/useSettledFlatsWear";
import { hornRowsOf } from "./marchers/hornRows";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import { DEFAULT_HOLD } from "./windowHorn";
import {
    dressOptions,
    performerLook,
    type Dress,
    type PerformerLook,
} from "./performerChannel";
import { showFlagOf } from "@/view3d/core/marchers/equipmentSpans";
import { useStoredCues } from "./useStoredCues";
import { useShowFlags } from "@/hooks/queries/useShowFlags";
import { flagCueValues } from "@/showAssets/flags";
import { useFlagArtworkAtlas } from "./marchers/flagArtworkAtlas";
import { SilkMotion } from "./marchers/silkMotion";
import {
    installPlaybackProbe,
    probeFrame,
    probeRecording,
} from "./playbackProbe";

const CYLINDER_SEGMENTS = 20;
const RING_SEGMENTS = 32;

interface PerformersProps {
    fieldProperties: FieldProperties;
}

/** Draws every marcher as a block that follows the editor's playback. */
// eslint-disable-next-line max-lines-per-function
export default function Performers({ fieldProperties }: PerformersProps) {
    const queryClient = useQueryClient();
    const quality = useView3dSceneStore((s) => s.quality);
    const selectedPageId = useView3dSyncStore(
        (s) => s.selection.selectedPageId,
    );
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { positions } = useShowPositions();
    const { data: appearances } = useQuery({
        ...marcherAppearancesQueryOptions(selectedPageId, queryClient),
        // Keep the last page's colors while the next page's load.
        placeholderData: (previous) => previous,
    });

    const marcherIdsKey = useMemo(
        // Performers (the marchers query has no items): items get no figure
        () => (marchers ?? []).map((m) => m.id).join(","),
        [marchers],
    );
    const slots = useMemo(
        () =>
            buildPerformerSlots(
                marcherIdsKey ? marcherIdsKey.split(",").map(Number) : [],
                positions,
            ),
        [marcherIdsKey, positions],
    );
    const count = slots.ids.length;

    // the show's band and guard uniform presets, from its venue settings
    // (ADR 0010 D-18)
    const { data: venue } = useVenueSettings();
    const uniformPreset = uniformPresetOf(venue?.uniforms);
    // the band's flats uniform, a preview (docs/3d/uniform-artwork.md): a
    // built-in, or the show's imported pack (fork #1257)
    const wantedArtwork = useFlatsWear(
        venue?.uniformArtwork,
        venue?.uniformMode,
    );
    // the body types wearing flats now, as their atlases are keyed: a new
    // wear (a mode switch, an edit) waits for its atlases on these, so its
    // art and palette arrive together (fork #1257 step 5)
    const [flatsBodies, setFlatsBodies] = useState("");
    const uniformArtwork = useSettledFlatsWear(
        wantedArtwork,
        flatsBodies,
        flatsDpi(quality),
    );
    // a saved pack whose art the worker refused to draw: this window reads it again with every
    // image decoded, and if that's refused twice too, its settings and picker say it can't be
    // read (the editor's Assets view decodes on its own read; nothing here reaches it)
    const onUniformArtDamaged = useCallback(
        (pack: UniformPackValue, error: unknown) => {
            recheckUniformPack(queryClient, pack, error);
        },
        [queryClient],
    );
    const guardUniformPreset = guardUniformPresetOf(venue?.guardUniforms);
    // the brass line's finish and the tubas' horn, from the same settings
    const brassFinish = brassFinishOf(venue?.brassFinish);
    const tuba = tubaModelOf(venue?.tuba);
    // om-pose marchers (ADR 0010 D-7); the cylinders stand in until they load.
    const { data: sectionAppearances } = useQuery(
        allSectionAppearancesQueryOptions(),
    );
    // Keyed on what a look depends on (marcher IDs, sections, section fills),
    // not on the positions: a drill edit must not rebuild every mesh. The
    // uniform ignores the fill (it comes from the show's preset); only what a
    // section carries, its drum shells and flag silks, takes the fill.
    const looksKey = useMemo(() => {
        if (!marchers || !sectionAppearances) return null;
        const sectionById = new Map(marchers.map((m) => [m.id, m.section]));
        const fillBySection = new Map(
            sectionAppearances.map((a) => [a.section, a.fill_color]),
        );
        return JSON.stringify(
            slots.ids.map((id) => {
                const section = sectionById.get(id) ?? "";
                return [id, section, fillBySection.get(section) ?? null];
            }),
        );
    }, [marchers, sectionAppearances, slots.ids]);
    // Each slot's uniform: its own or, given `dress`, in what its cues dress
    // it in (`performerLook`).
    const uniformOf = useMemo(() => {
        if (!looksKey) return null;
        const rows = JSON.parse(looksKey) as [
            number,
            string,
            RgbaColor | null,
        ][];
        const options = bassOptions(
            rows.map((r) => r[0]),
            rows.map((r) => r[1]),
        );
        return (i: number, dress?: Dress) => {
            const [, section, fill] = rows[i];
            return sectionUniform(
                section,
                DEFAULT_HOLD,
                options[i],
                fill ? fillToNumber(fill) : undefined,
                undefined,
                uniformPreset,
                guardUniformPreset,
                {
                    finish: brassFinish,
                    tuba,
                    ...(dress ? dressOptions(dress) : {}),
                },
                uniformArtwork,
            );
        };
    }, [
        looksKey,
        uniformPreset,
        guardUniformPreset,
        brassFinish,
        tuba,
        uniformArtwork,
    ]);
    const marcherLooks = useMemo<MarcherSlotLook[] | null>(() => {
        if (!looksKey || !uniformOf) return null;
        const ids = (JSON.parse(looksKey) as [number][]).map((r) => r[0]);
        return ids.map((id, i) => ({
            // varied heights at high quality; one height (one bake class) at low
            body: defaultPerformerBody(id, { varyHeight: quality === "high" }),
            uniform: uniformOf(i),
            // no Silk cues yet: the silks take the uniform's carry (the
            // section's 2D fill, else the preset's color and pattern)
        }));
    }, [looksKey, quality, uniformOf]);
    const heightClasses = useMemo(
        () => [...new Set((marcherLooks ?? []).map((l) => l.body.heightClass))],
        [marcherLooks],
    );
    // Percussion travels in a crab step unless Show settings say it slides;
    // only then do its clips load.
    const percussionTravel = performerDefaults(
        useQuery(workspaceSettingsQueryOptions()).data?.performerDefaults,
    ).percussionTravel;
    const crabs = useMemo(
        () =>
            looksKey && percussionTravel === "crab"
                ? (JSON.parse(looksKey) as [number, string, unknown][]).map(
                      ([, section]) => isPercussionSection(section),
                  )
                : null,
        [looksKey, percussionTravel],
    );
    // Bass drums look at the front whichever way they face
    const eyesFront = useMemo(
        () =>
            looksKey
                ? (JSON.parse(looksKey) as [number, string, unknown][]).map(
                      ([, section]) => isEyesFrontSection(section),
                  )
                : [],
        [looksKey],
    );
    const marcherAssets = useMarcherAssets(
        heightClasses,
        crabs?.includes(true) ?? false,
    );
    // The count clock and every marcher's clip plan for the whole show.
    const { beats } = useTimingObjects();
    // Performers stand on the platform under their dot (C4.5), as drawn
    const hiddenItemIds = useView3dSyncStore((s) => s.hiddenItemIds);
    const { props: showProps, instruments } = useShowProps(hiddenItemIds);
    const clock = useMemo(() => buildCountClock(beats), [beats]);
    // How marchers move where no cue says otherwise: the show's performer
    // defaults (Show settings), field by field so an unrelated settings
    // change keeps every plan.
    const defaults = performerDefaults(
        useQuery(workspaceSettingsQueryOptions()).data?.performerDefaults,
    );
    const { stepOffFoot, dotMode, directionChange, holdWhileBandMoves } =
        defaults;
    // What each marcher carries, for the Horn/Equipment default: their
    // section's usual equipment, as in the editor. Keyed on the carry alone,
    // so a quality change doesn't recompile.
    const carriesKey = useMemo(
        () =>
            marchers
                ? JSON.stringify(
                      marchers.map((m) => [m.id, sectionCueCarry(m.section)]),
                  )
                : null,
        [marchers],
    );
    // Each flag section's usual flag, for the Carry default; keyed on the
    // sections' flags alone, like the carries.
    const cueSectionsKey = useMemo(() => {
        if (!marchers || !marcherLooks) return null;
        const sectionById = new Map(marchers.map((m) => [m.id, m.section]));
        return JSON.stringify(
            cueSectionsOf(
                slots.ids.map((id, i) => ({
                    section: sectionById.get(id) ?? "",
                    model:
                        marcherLooks[i]?.uniform.options.carry?.model ?? null,
                })),
            ),
        );
    }, [marchers, marcherLooks, slots.ids]);
    // Which counts anyone travels on, for the hold style (with the show set
    // to mark time, marchers mark time while the band moves). Keyed on its content, so a drill edit that
    // keeps the band's moving counts doesn't recompile and replan everyone.
    const bandMovingKey = useMemo(
        () =>
            bandMovingCounts(
                slots.ids,
                slots.positions,
                clock,
                fieldProperties,
            ).join(""),
        [slots, clock, fieldProperties],
    );
    // The styles the Held holds carry (ADR 0015 D-5), by count. Keyed on its
    // content, so only a change of style or of a styled hold's counts
    // compiles again.
    const holdStylesKey = useHoldStyles(clock);
    // The show's stored cues (ADR 0015), compiled for every marcher over the
    // show defaults: a hold stands, unless it carries a style or the Show
    // settings ask for mark time while the band moves; face the front; horns
    // up; the Show settings' step-off foot. `carries` decides each marcher's
    // Position default.
    const storedCues = useStoredCues();
    // The show's flags (fork #985): Equipment values the cues hand out, each the 6 ft flag painted
    // with its own design. A carried flag names its design (its Artwork's hash); `flagTiles` finds
    // that design's tile in the flags' texture
    const flags = useShowFlags();
    const flagTiles = useFlagArtworkAtlas(flags);
    const flagValues = useMemo(() => flagCueValues(flags), [flags]);
    const flagOf = useMemo(() => showFlagOf(flags), [flags]);
    const cues = useMemo(() => {
        if (!marchers || !carriesKey || !cueSectionsKey || !storedCues)
            return null;
        const carries = new Map(
            JSON.parse(carriesKey) as [
                number,
                ReturnType<typeof sectionCueCarry>,
            ][],
        );
        return compileWindowCues(marchers, beats, stepOffFoot, {
            cues: storedCues,
            sections: JSON.parse(cueSectionsKey) as CueSection[],
            bandMoving: Array.from(bandMovingKey, Number),
            holdWhileBandMoves,
            holdStyles: JSON.parse(holdStylesKey) as CueHoldStyle[],
            carries: (id) => carries.get(id) ?? "none",
            values: flagValues,
        });
    }, [
        marchers,
        beats,
        carriesKey,
        cueSectionsKey,
        storedCues,
        flagValues,
        bandMovingKey,
        stepOffFoot,
        holdWhileBandMoves,
        holdStylesKey,
    ]);
    // Each slot's look over the show (`performerLook`, shared with the 2D
    // field's figures): what its cues dress it in, and how they pose it.
    const performerLooks = useMemo<PerformerLook[] | null>(() => {
        if (!marcherLooks || !cues) return null;
        const secondsPerCount = (k: number) =>
            60 / (clock.bpm[Math.min(k, clock.bpm.length - 1)] || 120);
        return slots.ids.map((id, i) =>
            performerLook(
                cues.compiled,
                id,
                marcherLooks[i]?.uniform.options.carry ?? null,
                { secondsPerCount, flagOf },
            ),
        );
    }, [marcherLooks, cues, slots.ids, flagOf, clock]);
    // The dresses alone decide the meshes: moving a cue to another count, or
    // a cue that only poses, keeps them.
    const dressKey = useMemo(
        () =>
            JSON.stringify(
                performerLooks?.map((l) =>
                    l.dresses.length > 1 ? l.dresses : null,
                ) ?? [],
            ),
        [performerLooks],
    );
    // The looks the meshes are built from: each slot's own, and the same
    // uniform carrying every other piece it holds.
    const slotLooks = useMemo<MarcherSlotLook[] | null>(() => {
        if (!marcherLooks || !uniformOf) return marcherLooks;
        const worn = JSON.parse(dressKey) as (Dress[] | null)[];
        if (!worn.some((d) => d)) return marcherLooks;
        return marcherLooks.map((look, i) => {
            const dresses = worn[i];
            if (!dresses) return look;
            return {
                ...look,
                held: dresses.map((d, k) =>
                    k === 0 ? look.uniform : uniformOf(i, d),
                ),
            };
        });
    }, [marcherLooks, uniformOf, dressKey]);
    const previousPlans = useRef<ShowPlans | null>(null);
    const showPlans = useMemo(() => {
        if (!marcherAssets || !marcherLooks || !cues) return null;
        const planned = planShow(
            slots.ids,
            slots.positions,
            marcherLooks.map((l) => l.body.heightClass),
            clock,
            fieldProperties,
            marcherAssets.manifest,
            cues,
            previousPlans.current,
            dotMode,
            crabs,
            directionChange,
        );
        previousPlans.current = planned;
        // eslint-disable-next-line no-console -- planning time is a cost to watch at 2,000 marchers
        console.info(
            `3D View: planned ${planned.replanned} of ` +
                `${planned.plans.length} marchers over ` +
                `${clock.counts} counts in ${planned.planMs.toFixed(0)} ms`,
        );
        return planned;
    }, [
        marcherAssets,
        marcherLooks,
        slots,
        clock,
        fieldProperties,
        cues,
        dotMode,
        directionChange,
        crabs,
    ]);
    const clipNames = useMemo(() => {
        const names = plannedClips(
            (showPlans?.plans ?? []).filter((p) => p !== null),
        );
        for (const h of heightClasses) {
            names.add(clipName("attention", h));
            names.add(clipName(PLAYING_CLIP, h));
            names.add(clipName(PODIUM_CLIP, h));
        }
        // a right-foot move's rows are baked from their mirrored partners
        return clipsToLoad([...names], "left");
    }, [showPlans, heightClasses]);
    // Only the Feet rows some marcher plays: its planned clips, and
    // attention, the pit's playing pose and the podium stance for its height
    // class.
    const bakeRows = useMemo(() => {
        if (!marcherLooks) return undefined;
        const out = new Set<string>();
        marcherLooks.forEach((look, i) => {
            out.add(clipName("attention", look.body.heightClass));
            out.add(clipName(PLAYING_CLIP, look.body.heightClass));
            out.add(clipName(PODIUM_CLIP, look.body.heightClass));
            const plan = showPlans?.plans[i];
            if (!plan) return;
            for (const e of plan.events)
                for (const c of eventRows(e)) if (c) out.add(c);
        });
        return [...out];
    }, [marcherLooks, showPlans]);
    // Each carrier's Horn/Equipment channel: its poses over the show.
    const hornSlots = useMemo<(HornSlot | null)[] | null>(() => {
        if (!marcherLooks || !performerLooks) return null;
        return marcherLooks.map((look, i) => {
            const carry = look.uniform.options.carry;
            const over = performerLooks[i];
            if (!carry && over.dresses.length === 1) return null;
            return { family: carry?.family ?? null, events: over.poses };
        });
    }, [marcherLooks, performerLooks]);
    const hornRows = useMemo(() => {
        const out = new Set<string>();
        for (const h of hornSlots ?? [])
            if (h) for (const r of hornRowsOf(h.events, h.family)) out.add(r);
        return [...out];
    }, [hornSlots]);
    const marcherFlats = useMarcherFlats(
        marcherLooks,
        quality,
        onUniformArtDamaged,
    );
    useEffect(() => {
        const bodies = new Set<string>();
        for (const look of marcherLooks ?? [])
            if (look.uniform.options.artwork)
                bodies.add(flatsBody(look.body.bodyType, quality));
        setFlatsBodies([...bodies].sort().join(","));
    }, [marcherLooks, quality]);
    const marcherBodies = useMarcherBodies(
        marcherAssets,
        clipNames,
        slotLooks,
        quality,
        "left",
        bakeRows,
        hornRows,
        marcherFlats,
        flagTiles,
    );
    // Meshes, bakes and plans land outside React's props: draw them.
    useEffect(() => requestDraw(1000));
    useEffect(() => installPlaybackProbe(), []);
    const motion = useMemo(
        () =>
            marcherBodies && showPlans && marcherAssets && marcherLooks
                ? new MarcherMotion(
                      showPlans.plans,
                      marcherAssets.manifest,
                      marcherBodies,
                      hornSlots ?? [],
                      marcherLooks.map((l) =>
                          clipName("attention", l.body.heightClass),
                      ),
                      marcherLooks.map((l) =>
                          clipName(PLAYING_CLIP, l.body.heightClass),
                      ),
                      marcherLooks.map((l) =>
                          clipName(PODIUM_CLIP, l.body.heightClass),
                      ),
                      eyesFront,
                  )
                : null,
        [
            marcherBodies,
            showPlans,
            marcherAssets,
            hornSlots,
            marcherLooks,
            eyesFront,
        ],
    );
    const silkMotion = useMemo(
        () =>
            marcherBodies && showPlans && marcherBodies.silkSlots.length > 0
                ? new SilkMotion(showPlans, clock, marcherBodies.silkSlots)
                : null,
        [marcherBodies, showPlans, clock],
    );
    const headings = useMemo(
        () => new Float32Array(count).fill(FRONT_HEADING),
        [count],
    );
    const countRef = useRef(0);

    // Shared geometry and materials, for the component's lifetime.
    const assets = useMemo(() => {
        const body = new CylinderGeometry(
            PERFORMER_RADIUS,
            PERFORMER_RADIUS,
            PERFORMER_HEIGHT,
            CYLINDER_SEGMENTS,
        );
        // Base at the origin, so an instance at y = 0 stands on the ground.
        body.translate(0, PERFORMER_HEIGHT / 2, 0);
        const ring = new RingGeometry(
            RING_INNER_RADIUS,
            RING_OUTER_RADIUS,
            RING_SEGMENTS,
        );
        ring.rotateX(-Math.PI / 2);
        return {
            body,
            ring,
            bodyMaterial: new MeshStandardMaterial({
                color: 0xffffff,
                roughness: 0.6,
                metalness: 0,
            }),
            // Over the field and the marchers' shadows, at any distance.
            ringMaterial: setGroundLayer(
                new MeshBasicMaterial({
                    color: new Color(readAccentColor()),
                    side: DoubleSide,
                    transparent: true,
                    opacity: 0.85,
                    depthWrite: false,
                }),
                GROUND_LAYER.selection,
            ),
        };
    }, []);
    useEffect(
        () => () => {
            assets.body.dispose();
            assets.ring.dispose();
            assets.bodyMaterial.dispose();
            assets.ringMaterial.dispose();
        },
        [assets],
    );

    // Meshes and per-instance buffers, rebuilt when the marcher count changes.
    const meshes = useMemo(() => {
        if (count === 0) return null;
        const bodies = new InstancedMesh(
            assets.body,
            assets.bodyMaterial,
            count,
        );
        bodies.name = "view3d-performers";
        bodies.instanceMatrix.setUsage(DynamicDrawUsage);
        bodies.instanceColor = new InstancedBufferAttribute(
            new Float32Array(count * 3).fill(1),
            3,
        );
        // Instances move anywhere on the field; skip the stale bounds test.
        bodies.frustumCulled = false;
        const rings = new InstancedMesh(
            assets.ring,
            assets.ringMaterial,
            count,
        );
        rings.name = "view3d-selection-rings";
        rings.instanceMatrix.setUsage(DynamicDrawUsage);
        rings.frustumCulled = false;
        rings.count = 0;
        rings.renderOrder = 1;
        return {
            bodies,
            rings,
            srgb: new Float32Array(count * 3),
            visible: new Uint8Array(count),
            xz: new Float32Array(count * 2),
            placed: new Uint8Array(count),
            lift: new Float32Array(count),
            // the dots at the show time itself, for who plays the pit and
            // who stands on a podium
            dots: new Float32Array(count * 2),
            dotPlaced: new Uint8Array(count),
            players: new Int32Array(count).fill(-1),
            onPodium: new Uint8Array(count),
        };
    }, [assets, count]);
    useEffect(
        () => () => {
            meshes?.bodies.dispose();
            meshes?.rings.dispose();
        },
        [meshes],
    );

    // The cursor can pick a performer to zoom toward (`scenePick.ts`).
    useEffect(() => {
        if (!meshes) return;
        return registerPicker((origin, dir) =>
            pickMarchers(origin, dir, meshes.xz, meshes.placed, count),
        );
    }, [meshes, count]);

    // The camera can follow a performer (`camera/performerTrack.ts`): where
    // each is drawn, as the last frame left them.
    const indexById = useMemo(
        () => new Map(slots.ids.map((id, i) => [id, i])),
        [slots.ids],
    );
    const heightsRef = useRef<Float32Array | null>(null);
    const bodiesRef = useRef(marcherBodies);
    bodiesRef.current = marcherBodies;
    heightsRef.current = useMemo(() => {
        if (!marcherBodies || !marcherLooks) return null;
        return Float32Array.from(
            marcherLooks,
            (look) => look.body.heightClass * CLASS_HEIGHT_M,
        );
    }, [marcherBodies, marcherLooks]);
    useEffect(() => {
        if (!meshes) return;
        return setPerformerSource({
            pick: (origin, dir) => {
                // never the one whose eyes the camera looks through
                const hidden = indexById.get(
                    useFollowStore.getState().hiddenMarcherId ?? Number.NaN,
                );
                const wasPlaced =
                    hidden === undefined ? 0 : meshes.placed[hidden];
                if (hidden !== undefined) meshes.placed[hidden] = 0;
                const i = pickPerformerIndex(
                    origin,
                    dir,
                    meshes.xz,
                    meshes.placed,
                    meshes.lift,
                    count,
                );
                if (hidden !== undefined) meshes.placed[hidden] = wasPlaced;
                return i === null ? null : slots.ids[i];
            },
            poseInto: (marcherId, out) => {
                const i = indexById.get(marcherId);
                if (i === undefined || !meshes.placed[i]) return false;
                out.x = meshes.xz[i * 2];
                out.z = meshes.xz[i * 2 + 1];
                out.y = meshes.lift[i];
                out.heading = headings[i];
                out.height = heightsRef.current?.[i] ?? PERFORMER_HEIGHT;
                out.headYaw = bodiesRef.current?.headYaw(i) ?? 0;
                out.hasEye =
                    bodiesRef.current?.eyeInto(
                        i,
                        out.x,
                        out.z,
                        out.heading,
                        out.y,
                        out.eye,
                    ) ?? false;
                return true;
            },
        });
    }, [meshes, count, slots.ids, indexById, headings]);

    // Shadows follow the scene's quality.
    useEffect(() => {
        if (!meshes) return;
        meshes.bodies.castShadow = quality === "high";
        meshes.bodies.receiveShadow = false;
        meshes.rings.castShadow = false;
        meshes.rings.receiveShadow = false;
    }, [meshes, quality]);

    // Anything here changing forces the next frame to recompute.
    const dirtyRef = useRef(true);
    useEffect(() => {
        dirtyRef.current = true;
    }, [
        meshes,
        slots,
        fieldProperties,
        appearances,
        marcherBodies,
        motion,
        silkMotion,
        showProps,
        instruments,
    ]);

    // The blob shadows at the feet fall from the scene's light
    const blobLight = useView3dSceneStore((s) => s.blobLight);
    useEffect(() => {
        if (!marcherBodies) return;
        marcherBodies.setBlobLight(blobLight);
        dirtyRef.current = true;
        requestDraw(100);
    }, [marcherBodies, blobLight]);

    // Colors and visibility, only when the looks change.
    useEffect(() => {
        if (!meshes) return;
        const { bodies, srgb, visible } = meshes;
        writePerformerLooks(
            slots,
            appearances,
            fieldProperties.theme,
            srgb,
            visible,
        );
        const color = new Color();
        const target = bodies.instanceColor!.array as Float32Array;
        for (let i = 0; i < count; i++) {
            color.setRGB(
                srgb[i * 3],
                srgb[i * 3 + 1],
                srgb[i * 3 + 2],
                SRGBColorSpace,
            );
            target[i * 3] = color.r;
            target[i * 3 + 1] = color.g;
            target[i * 3 + 2] = color.b;
        }
        bodies.instanceColor!.needsUpdate = true;
    }, [meshes, slots, appearances, fieldProperties, count]);

    const frameRef = useRef({
        lastMs: Number.NaN,
        /** Whether the last frame drew the closed position. */
        closed: false,
        selection: null as View3dSelection | null,
        selected: new Set<number>(),
        /** The slot left out for the camera's point of view, or -1. */
        hidden: -1,
        /** The marcher bodies the last frame posed */
        bodies: null as typeof marcherBodies,
    });
    // The camera for instrument detail, and where it was when last applied.
    const cameraRef = useRef<[number, number, number]>([0, 0, 0]);
    const lodCameraRef = useRef<[number, number, number]>([NaN, NaN, NaN]);
    useFrame((state) => {
        const frameStart = performance.now();
        if (!meshes) return;
        const p = state.camera.position;
        const cam = cameraRef.current;
        cam[0] = p.x;
        cam[1] = p.y;
        cam[2] = p.z;
        const sync = useView3dSyncStore.getState();
        const ms = sync.showMs();
        const frame = frameRef.current;
        const selectionChanged = sync.selection !== frame.selection;
        if (selectionChanged) {
            frame.selection = sync.selection;
            frame.selected = new Set(sync.selection.selectedMarcherIds);
        }
        // the performer whose eyes the camera looks through isn't drawn
        const hidden =
            indexById.get(
                useFollowStore.getState().hiddenMarcherId ?? Number.NaN,
            ) ?? -1;
        const hiddenChanged = hidden !== frame.hidden;
        frame.hidden = hidden;
        // and with their body shown, their head isn't, near their eyes
        const headless = indexById.get(
            useFollowStore.getState().headlessMarcherId ?? Number.NaN,
        );
        marcherBodies?.setHeadless(headless ?? null);
        /** Runs `draw` with the hidden performer unplaced, then puts them back. */
        const withoutHidden = (draw: () => void) => {
            const wasPlaced = hidden >= 0 ? meshes.placed[hidden] : 0;
            if (hidden >= 0) meshes.placed[hidden] = 0;
            draw();
            if (hidden >= 0) meshes.placed[hidden] = wasPlaced;
        };
        // paused, the marchers close unless the viewer asked for the step
        const closed =
            !sync.clock?.playing &&
            useView3dSceneStore.getState().pausedPose === "closed";
        // new bodies (a look changed) have no poses yet: write them before their first draw,
        // or the marchers vanish until an effect marks the frame dirty (fork #1287)
        const freshBodies = marcherBodies !== frame.bodies;
        frame.bodies = marcherBodies;
        const moved =
            freshBodies ||
            dirtyRef.current ||
            hiddenChanged ||
            ms !== frame.lastMs ||
            closed !== frame.closed;
        const lod = lodCameraRef.current;
        const cameraMoved = !(
            Math.hypot(cam[0] - lod[0], cam[1] - lod[1], cam[2] - lod[2]) < 0.5
        );
        if (!moved && !selectionChanged) {
            // a still show: only the instruments' detail follows the camera
            if (cameraMoved && marcherBodies) {
                withoutHidden(() =>
                    marcherBodies.writeFrame(
                        meshes.xz,
                        headings,
                        meshes.placed,
                        countRef.current,
                        cam,
                        null,
                        meshes.lift,
                    ),
                );
                marcherBodies.compose(state.gl);
                lod[0] = cam[0];
                lod[1] = cam[1];
                lod[2] = cam[2];
            }
            return;
        }

        const { bodies, rings, visible, xz, placed, lift } = meshes;
        const recordProbe = (c: number) => {
            const dot = new Float32Array(xz.length);
            const dotPlaced = new Uint8Array(placed.length);
            writePerformerPositions(
                slots,
                ms,
                fieldProperties,
                visible,
                dot,
                dotPlaced,
            );
            probeFrame(
                slots.ids,
                ms,
                c,
                !!sync.clock?.playing,
                xz,
                dot,
                performance.now() - frameStart,
            );
        };
        if (moved) {
            // the marchers run a count ahead of the clock (`STEP_AHEAD`), so
            // they're placed from the drill a count later; closed, they stand
            // on the dot at the show time itself
            const c = countAt(clock, ms, countRef.current);
            const ahead = !!(marcherBodies && motion && !closed);
            writePerformerPositions(
                slots,
                ahead ? msAtCount(clock, c + STEP_AHEAD) : ms,
                fieldProperties,
                visible,
                xz,
                placed,
            );
            // performers stand on the platforms as drawn, at the clock
            const propsNow = {
                props: showProps,
                positions: slots.positions,
                ms,
                fieldProperties,
            };
            // who plays the pit: whoever's dot is on a playing spot now; and
            // who stands on a podium: whoever's dot puts them on one now
            const { dots, dotPlaced, players, onPodium } = meshes;
            if (
                ahead &&
                (instruments.length > 0 || showProps.some((p) => p.facesAcross))
            )
                writePerformerPositions(
                    slots,
                    ms,
                    fieldProperties,
                    visible,
                    dots,
                    dotPlaced,
                );
            const spots = findPerformerPlayers(
                instruments,
                propsNow,
                ahead ? dots : xz,
                ahead ? dotPlaced : placed,
                players,
            );
            findPerformersOnPodiums(
                propsNow,
                ahead ? dots : xz,
                ahead ? dotPlaced : placed,
                onPodium,
            );
            if (marcherBodies) {
                countRef.current = c;
                if (closed)
                    motion?.updateClosed(c, headings, players, onPodium);
                else motion?.update(c, xz, placed, headings, players, onPodium);
                // players snap onto their instrument, facing it
                writePlayers(spots, players, xz, headings);
                // where the bodies are now
                writePerformerLifts(propsNow, xz, placed, lift);
                // a drum major at a podium stands on its deck facing the band,
                // whatever the drill says: before anything is drawn at the feet
                writePerformerPodiumStands(
                    propsNow,
                    xz,
                    placed,
                    lift,
                    headings,
                );
                // bass drums look to the front from where they finally face
                motion?.writeHeads(headings, players);
                const silks = silkMotion?.update(c, closed) ?? null;
                withoutHidden(() =>
                    marcherBodies.writeFrame(
                        xz,
                        headings,
                        placed,
                        c,
                        cam,
                        silks,
                        lift,
                    ),
                );
                marcherBodies.compose(state.gl);
                if (probeRecording()) recordProbe(c);
                lod[0] = cam[0];
                lod[1] = cam[1];
                lod[2] = cam[2];
            } else {
                writePlayers(spots, players, xz);
                writePerformerLifts(propsNow, xz, placed, lift);
                writePerformerPodiumStands(
                    propsNow,
                    xz,
                    placed,
                    lift,
                    headings,
                );
                withoutHidden(() =>
                    writePerformerMatrices(
                        count,
                        xz,
                        placed,
                        bodies.instanceMatrix.array as Float32Array,
                        lift,
                    ),
                );
                bodies.instanceMatrix.needsUpdate = true;
            }
        }
        let ringCount = 0;
        withoutHidden(() => {
            ringCount = writeRingMatrices(
                slots,
                frame.selected,
                xz,
                placed,
                rings.instanceMatrix.array as Float32Array,
                lift,
            );
        });
        // With no selection there is nothing to upload (P5.1).
        if (ringCount > 0 || rings.count > 0)
            rings.instanceMatrix.needsUpdate = true;
        rings.count = ringCount;
        frame.lastMs = ms;
        frame.closed = closed;
        dirtyRef.current = false;
        // a followed performer's camera keeps up in this same frame
        if (moved) performersMoved();
    });

    if (!meshes) return null;
    return (
        <>
            {marcherBodies ? (
                <primitive object={marcherBodies.group} />
            ) : (
                <primitive object={meshes.bodies} />
            )}
            <primitive object={meshes.rings} />
        </>
    );
}
