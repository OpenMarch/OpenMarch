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
import { useLooksStore } from "../looksStore";
import { performersMoved, setPerformerSource } from "../camera/performerTrack";
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { recheckUniformPack } from "@/hooks/queries/useUniformPack";
import {
    type CueHoldStyle,
    type CueSection,
    type FieldProperties,
} from "@openmarch/core";
import {
    Color,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedMesh,
    MeshBasicMaterial,
    RingGeometry,
    SRGBColorSpace,
} from "three";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { marcherAppearancesQueryOptions } from "@/hooks/queries/useMarcherAppearances";
import { groupLooksQueryOptions } from "@/hooks/queries/useGroupLooks";
import { peopleQueryOptions } from "@/hooks/queries/usePeople";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { brassFinishOf, tubaModelOf } from "@/view3d/core/venueSettings";
import {
    HAIR_GROUPS,
    hairChoiceOf,
    hairGroupOf,
    type HairChoice,
} from "@/view3d/core/marchers/hair";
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
import { plannedClips, planRows } from "@/view3d/core/marchers/planner";
import { POOL_BYTES } from "@/view3d/render/livePool";
import { LIVE_ROWS } from "./marchers/liveChange";
import {
    EXPORT_AHEAD,
    LiveScheduler,
    LiveSiteIndex,
    silkMemory,
    NO_POOL,
} from "./marchers/liveSites";
import {
    NO_LIVE_PROGRESS,
    publishLiveProgress,
    setLivePrepare,
} from "./liveProgressStore";
import { isWebBuild } from "@/utilities/webBuild";
import {
    CLASS_HEIGHT_M,
    defaultPerformerBody,
    bassOptions,
    sectionUniform,
    type BodyType,
    type HeightClass,
} from "@/view3d/core/marchers/looks";
import { useShowPositions } from "@/view3d/positions";
import { useShowProps } from "@/hooks/useShowProps";
import {
    findPerformerPlayers,
    findPerformersOnPodiums,
    writePerformerLifts,
    writePerformerPodiumStands,
} from "../props/performerLift";
import {
    BODY_WORK_CLIP,
    bodyWorkOf,
    SWAY_CLIP,
} from "@/view3d/core/guard/bodyWork";
import { PLAYING_CLIP, writePlayers } from "@/view3d/core/pit/pitPlayers";
import { PODIUM_CLIP } from "@/view3d/core/props/platformLift";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useView3dSceneStore } from "../sceneStore";
import { requestDraw, requestLitDraw } from "../drawWake";
import {
    PERFORMER_HEIGHT,
    RING_INNER_RADIUS,
    RING_OUTER_RADIUS,
    buildPerformerSlots,
    readAccentColor,
    writePerformerLooks,
    writeShownPerformers,
    writePerformerPositions,
    writeRingMatrices,
} from "./performerData";
import {
    buildStandInGeometry,
    createStandInMaterial,
    writeStandInMatrices,
} from "./performerStandIn";
import { BlobShadows } from "./marchers/blobShadows";
import type { MarcherSlotLook } from "./marchers/marcherBodies";
import {
    bandMovingFromSamples,
    compileWindowCues,
    changesSettled,
    MarcherMotion,
    planShow,
    sampleDrill,
    STEP_AHEAD,
    type HornSlot,
    type ShowPlans,
} from "./marchers/marcherMotion";
import {
    clipName,
    useMarcherAssets,
    bakeOptionsFor,
    livePoolFor,
    useContextRestores,
    useHeld,
    useMarcherBodies,
} from "./marchers/useMarcherBodies";
import MotionWorker from "./marchers/motion.worker.ts?worker";
import { MotionClient } from "./marchers/motionClient";
import { LiveBuilder } from "./marchers/liveBuilder";
import { liveRowClip } from "./marchers/bakeClips";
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
import { SilkMotion, silkFrameFor, silksWait } from "./marchers/silkMotion";
import { SILK_BONES } from "./marchers/silkNets";
import { silkCarriers, type SilkMotionFrame } from "./marchers/silkSet";
import { performersLoading } from "./performersLoading";
import { hairSwingers } from "./marchers/hairSet";
import {
    installPlaybackProbe,
    probeFrame,
    probeRecording,
} from "./playbackProbe";

/** How often the build progress is published while building (ms). */
const LIVE_PROGRESS_MS = 250;
/** How soon to look again for changes to build when there were none (ms). */
const LIVE_IDLE_MS = 100;
/** While playing, the gap between two changes copied in from the motion worker (ms): about one a frame. */
const LIVE_PLACE_GAP_MS = 12;
/** An export frame builds this long at most before letting the page breathe (ms). */
const LIVE_EXPORT_SLICE_MS = 50;
/** Pool sizes are rounded up to these, so a small edit doesn't bake the show again. */
const POOL_CHANGES_STEP = 256;
const POOL_NEED_STEP = 64;
const RING_SEGMENTS = 32;
/** How long a frame that put silks off keeps the window drawing: past the next frame, at the battery's rate too. */
const SILKS_WAKE_MS = 100;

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
    const { positions, isLoading: showLoading } = useShowPositions();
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
    // how each group wears its hair, as text: the looks are read anew on every change
    const { data: groupLooks } = useQuery(groupLooksQueryOptions());
    const hairKey = JSON.stringify(
        HAIR_GROUPS.map((g) => hairChoiceOf(groupLooks?.hair?.[g])),
    );
    // the looks picked for single performers; the same object until one changes
    const { data: people } = useQuery(peopleQueryOptions());
    // om-pose marchers (ADR 0010 D-7); the cylinders stand in until they load.
    // Keyed on what a look depends on (marcher IDs and sections), not on the
    // positions: a drill edit must not rebuild every mesh. A section's 2D fill
    // reaches nothing here: the uniform, its drum shells and its flag silks
    // come from the show's presets (ADR 0015, amendment 2026-12-08).
    const looksKey = useMemo(() => {
        if (!marchers) return null;
        const sectionById = new Map(marchers.map((m) => [m.id, m.section]));
        return JSON.stringify(
            slots.ids.map((id) => [id, sectionById.get(id) ?? ""]),
        );
    }, [marchers, slots.ids]);
    // Each slot's uniform: its own or, given `dress`, in what its cues dress
    // it in (`performerLook`).
    const uniformOf = useMemo(() => {
        if (!looksKey) return null;
        const rows = JSON.parse(looksKey) as [number, string][];
        const options = bassOptions(
            rows.map((r) => r[0]),
            rows.map((r) => r[1]),
        );
        return (i: number, dress?: Dress) => {
            const [, section] = rows[i];
            return sectionUniform(
                section,
                DEFAULT_HOLD,
                options[i],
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
        const rows = JSON.parse(looksKey) as [number, string][];
        const hair = JSON.parse(hairKey) as HairChoice[];
        return rows.map(([id, section], i) => ({
            // varied heights at high quality; one height (one bake class) at low
            body: defaultPerformerBody(id, {
                varyHeight: quality === "high",
                hair: hair[HAIR_GROUPS.indexOf(hairGroupOf(section))],
                picks: people?.[id],
            }),
            uniform: uniformOf(i),
            // no Silk cues yet: the silks take the uniform's carry (a show
            // flag's design, else the preset's color and pattern)
        }));
    }, [looksKey, quality, uniformOf, hairKey, people]);
    const heightClasses = useMemo(
        () => [...new Set((marcherLooks ?? []).map((l) => l.body.heightClass))],
        [marcherLooks],
    );
    // Low quality draws the shared block geometry from a single skeleton, so
    // it only needs one 244 KB body GLB instead of all nine.
    const neededBodies = useMemo<BodyType[]>(() => {
        if (!marcherLooks || marcherLooks.length === 0) return [];
        if (quality === "low") return ["neutral-average"];
        return [...new Set(marcherLooks.map((l) => l.body.bodyType))];
    }, [marcherLooks, quality]);
    // Percussion travels in a crab step unless Show settings say it slides;
    // only then do its clips load.
    const percussionTravel = performerDefaults(
        useQuery(workspaceSettingsQueryOptions()).data?.performerDefaults,
    ).percussionTravel;
    const crabs = useMemo(
        () =>
            looksKey && percussionTravel === "crab"
                ? (JSON.parse(looksKey) as [number, string][]).map(
                      ([, section]) => isPercussionSection(section),
                  )
                : null,
        [looksKey, percussionTravel],
    );
    // Bass drums look at the front whichever way they face
    const eyesFront = useMemo(
        () =>
            looksKey
                ? (JSON.parse(looksKey) as [number, string][]).map(
                      ([, section]) => isEyesFrontSection(section),
                  )
                : [],
        [looksKey],
    );
    // The non-8-to-5 wind direction-change pack (`turns/`) loads lazily only
    // once a plan asks for a clip from it.
    const [wantsTurns, setWantsTurns] = useState(false);
    const wantsCrab = crabs?.includes(true) ?? false;
    const assetRequestKey = `${heightClasses.join(",")}|${wantsCrab ? "1" : "0"}|${neededBodies.join(",")}`;
    const [assetError, setAssetError] = useState<"stage1" | "stage2" | null>(
        null,
    );
    useEffect(() => {
        setAssetError(null);
    }, [assetRequestKey]);
    const marcherAssets = useMarcherAssets(
        heightClasses,
        wantsCrab,
        neededBodies,
        (stage) => setAssetError(stage),
        wantsTurns,
    );
    // Clear prior error once assets resolve.
    useEffect(() => {
        if (marcherAssets?.isFull) setAssetError(null);
    }, [marcherAssets]);
    // During Stage-1 asset load (`isFull === false`) or a low -> high quality
    // switch while the remaining body GLBs download, keep rendering with the
    // already-loaded assets (at low body detail until all needed bodies arrive)
    // so the scene never flashes back to stand-ins.
    const bodiesCoverQuality =
        marcherAssets !== null &&
        neededBodies.every((b) => marcherAssets.bodies.has(b));
    const classesCoverQuality =
        marcherAssets !== null &&
        heightClasses.every((h) => marcherAssets.classes.has(h));
    const renderQuality =
        quality === "high" && bodiesCoverQuality ? "high" : "low";
    const assetsFull =
        marcherAssets !== null &&
        marcherAssets.isFull &&
        bodiesCoverQuality &&
        classesCoverQuality;
    const activeHeightClasses = useMemo<HeightClass[]>(
        () => (assetsFull ? heightClasses : heightClasses.length ? [1] : []),
        [assetsFull, heightClasses],
    );
    const activeCrabs = assetsFull ? crabs : null;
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
    // Sample every marcher's drill once per drill/clock change and share it
    // between `bandMovingKey` and `planShow` (avoids sampling twice on launch).
    const sampledDrill = useMemo(
        () => sampleDrill(slots.ids, slots.positions, clock, fieldProperties),
        [slots, clock, fieldProperties],
    );
    // Which counts anyone travels on, for the hold style (with the show set
    // to mark time, marchers mark time while the band moves). Keyed on its content, so a drill edit that
    // keeps the band's moving counts doesn't recompile and replan everyone.
    const bandMovingKey = useMemo(
        () => bandMovingFromSamples(sampledDrill, clock.counts).join(""),
        [sampledDrill, clock.counts],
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
    const anyVisibleCue = useMemo(
        () => storedCues?.some((c) => c.type === "visible") ?? false,
        [storedCues],
    );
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
    // Planned once (fork #1682): each direction change no shipped clip covers is named, its
    // swap standing in until it's built near the playhead
    const showPlans = useMemo(() => {
        if (!marcherAssets || !marcherLooks || !cues) return null;
        const planHeights: HeightClass[] = assetsFull
            ? marcherLooks.map((l) => l.body.heightClass)
            : marcherLooks.map(() => 1);
        const planned = planShow(
            slots.ids,
            slots.positions,
            planHeights,
            clock,
            fieldProperties,
            marcherAssets.manifest,
            cues,
            previousPlans.current,
            dotMode,
            activeCrabs,
            directionChange,
            marcherAssets.live.request,
            !marcherAssets.hasTurns,
            sampledDrill,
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
        assetsFull,
        slots,
        clock,
        fieldProperties,
        cues,
        dotMode,
        directionChange,
        activeCrabs,
        sampledDrill,
    ]);
    useEffect(() => {
        if (showPlans?.needsTurns && !wantsTurns) setWantsTurns(true);
    }, [showPlans?.needsTurns, wantsTurns]);
    // Who carries a flag: their silks read where their poles were
    const silkKey = useMemo(
        () => silkCarriers(slotLooks ?? []).join(","),
        [slotLooks],
    );
    // and whose hair swings on from what they did, as a silk does
    const swingKey = useMemo(
        () =>
            quality === "high" ? hairSwingers(slotLooks ?? []).join(",") : "",
        [slotLooks, quality],
    );
    // Every performer's direction changes, by where they start and the row they play
    const liveIndex = useMemo(() => {
        if (!showPlans) return null;
        const swings = new Set(
            [silkKey, swingKey]
                .filter((k) => k !== "")
                .flatMap((k) => k.split(",").map(Number)),
        );
        return new LiveSiteIndex(showPlans.plans, silkMemory(clock, swings));
    }, [showPlans, silkKey, swingKey, clock]);
    // Each carrier's Horn/Equipment channel: its poses over the show.
    const hornSlots = useMemo<(HornSlot | null)[] | null>(() => {
        if (!marcherLooks || !performerLooks) return null;
        return marcherLooks.map((look, i) => {
            const carry = look.uniform.options.carry;
            const over = performerLooks[i];
            if (!carry && over.dresses.length === 1) return null;
            const family = carry?.family ?? null;
            // what its legs do about its moves while it stands
            const legs = bodyWorkOf(
                over.poses,
                family,
                (c) => msAtCount(clock, c) / 1000,
            );
            return { family, events: over.poses, legs };
        });
    }, [marcherLooks, performerLooks, clock]);
    // The body work rows someone's legs play, for their height class
    const bodyWorkKey = useMemo(() => {
        const out = new Set<string>();
        hornSlots?.forEach((h, i) => {
            if (!h?.legs || !marcherLooks) return;
            const c = assetsFull ? marcherLooks[i].body.heightClass : 1;
            if (h.legs.gives.length) out.add(clipName(BODY_WORK_CLIP, c));
            if (h.legs.sways.length) out.add(clipName(SWAY_CLIP, c));
        });
        return [...out].sort().join(",");
    }, [hornSlots, marcherLooks, assetsFull]);
    const bodyWorkRows = useMemo(
        () => (bodyWorkKey ? bodyWorkKey.split(",") : []),
        [bodyWorkKey],
    );
    const clipNames = useMemo(() => {
        const names = plannedClips(
            (showPlans?.plans ?? []).filter((p) => p !== null),
        );
        for (const h of activeHeightClasses) {
            names.add(clipName("attention", h));
            names.add(clipName(PLAYING_CLIP, h));
            names.add(clipName(PODIUM_CLIP, h));
        }
        for (const r of bodyWorkRows) names.add(r);
        // a right-foot move's rows are baked from their mirrored partners
        return clipsToLoad([...names], "left");
    }, [showPlans, activeHeightClasses, bodyWorkRows]);
    // Only the Feet rows some marcher plays: its planned clips, and
    // attention, the pit's playing pose and the podium stance for its height
    // class, and the body work rows.
    const bakeRows = useMemo(() => {
        if (!marcherLooks) return undefined;
        const out = new Set<string>();
        marcherLooks.forEach((look, i) => {
            const h: HeightClass = assetsFull ? look.body.heightClass : 1;
            out.add(clipName("attention", h));
            out.add(clipName(PLAYING_CLIP, h));
            out.add(clipName(PODIUM_CLIP, h));
            const plan = showPlans?.plans[i];
            if (!plan) return;
            for (const r of planRows(plan)) out.add(r);
        });
        for (const r of bodyWorkRows) out.add(r);
        return [...out];
    }, [marcherLooks, showPlans, assetsFull, bodyWorkRows]);
    const hornRows = useMemo(() => {
        const out = new Set<string>();
        for (const h of hornSlots ?? [])
            if (h) for (const r of hornRowsOf(h.events, h.family)) out.add(r);
        return [...out];
    }, [hornSlots]);
    const marcherFlats = useMarcherFlats(
        marcherLooks,
        renderQuality,
        onUniformArtDamaged,
    );
    useEffect(() => {
        const bodies = new Set<string>();
        for (const look of marcherLooks ?? [])
            if (look.uniform.options.artwork)
                bodies.add(flatsBody(look.body.bodyType, renderQuality));
        setFlatsBodies([...bodies].sort().join(","));
    }, [marcherLooks, renderQuality]);
    // Columns as tall as the device allows, the platform's memory budget,
    // and a full CPU copy of the bake only where the CPU composes. A
    // restored context is a new device (it may have fallen back to
    // software), so the limits are read again and the bake made again.
    const gl = useThree((s) => s.gl);
    const restores = useContextRestores(gl.domElement, true);
    const deviceBake = useMemo(
        () => bakeOptionsFor(gl),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a restore changes gl's capabilities in place
        [gl, restores],
    );
    // Room at the bake's end for the changes built near the playhead (`livePool.ts`): what
    // the platform allows them, and at least what one export frame plays. Rounded up, so
    // an edit that adds a change or two doesn't bake the show again.
    const roundUp = (n: number, step: number) => Math.ceil(n / step) * step;
    const poolChanges = roundUp(liveIndex?.rows ?? 0, POOL_CHANGES_STEP);
    const poolNeed = useMemo(
        () => roundUp(liveIndex?.peak(EXPORT_AHEAD + 3) ?? 0, POOL_NEED_STEP),
        [liveIndex],
    );
    const hasSilks = silkKey !== "";
    const bakeOptions = useMemo(
        () => ({
            ...deviceBake,
            restores,
            keep: hasSilks ? SILK_BONES : undefined,
            pool:
                poolChanges > 0
                    ? {
                          slotRows: LIVE_ROWS,
                          changes: poolChanges,
                          need: poolNeed,
                          bytes: POOL_BYTES[isWebBuild ? "web" : "desktop"],
                      }
                    : undefined,
        }),
        [deviceBake, restores, hasSilks, poolChanges, poolNeed],
    );
    // The marchers' motion is sampled on a worker of this view's own, ended with it. A video
    // export's scene makes everything on this thread, so no frame can miss any of it.
    const [motionClient] = useState(() =>
        useView3dSceneStore.getState().exporting
            ? null
            : new MotionClient(() => new MotionWorker()),
    );
    useEffect(() => {
        motionClient?.start();
        return () => motionClient?.close();
    }, [motionClient]);
    const { bodies: marcherBodies, waiting: bakeWaiting } = useMarcherBodies(
        marcherAssets,
        clipNames,
        slotLooks,
        renderQuality,
        "left",
        bakeRows,
        hornRows,
        marcherFlats,
        flagTiles,
        bakeOptions,
        motionClient && {
            motion: motionClient,
            keep: `${slots.ids.join(",")}|${restores}|${[...flagTiles.keys()].join(",")}`,
        },
    );
    // What the bodies play: these belong to one bake, so while the next one is sampled the
    // performers go on as they were, on their current dots, and then all of it changes at once
    const played = useHeld(
        useMemo(
            () => ({
                assets: marcherAssets,
                assetsFull,
                looks: marcherLooks,
                plans: showPlans,
                liveIndex,
                hornSlots,
                eyesFront,
                crabs,
            }),
            [
                marcherAssets,
                assetsFull,
                marcherLooks,
                showPlans,
                liveIndex,
                hornSlots,
                eyesFront,
                crabs,
            ],
        ),
        bakeWaiting,
    );
    const playedAssets = played.assets;
    const playedIndex = played.liveIndex;
    // The bake's pool, which the changes near the playhead are built into
    const bake = marcherBodies?.bake ?? null;
    const livePool = useMemo(
        () =>
            playedAssets && bake ? livePoolFor(playedAssets, bake, gl) : null,
        // the assets that made the bake
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [bake, gl],
    );
    useEffect(() => () => livePool?.pool.dispose(), [livePool]);
    // what plays the rows: the scheduler lets go of a row only when it says so
    const motionRef = useRef<MarcherMotion | null>(null);
    // Changes are built on the motion worker, and this thread copies their rows into the pool
    const wakeBuilding = useRef<(() => void) | null>(null);
    const liveBuilder = useMemo(
        () =>
            motionClient && playedAssets && livePool
                ? new LiveBuilder(
                      motionClient,
                      playedAssets,
                      livePool.pool.slotRows,
                      () => wakeBuilding.current?.(),
                  )
                : null,
        [motionClient, playedAssets, livePool],
    );
    useEffect(() => () => liveBuilder?.clear(), [liveBuilder]);
    // A bake with no room left for a pool still gets a scheduler: it refuses every change
    // for room, so its performers swap, the status says so, and an export doesn't wait
    const liveScheduler = useMemo(() => {
        if (!playedAssets || !playedIndex || !bake) return null;
        return new LiveScheduler({
            index: playedIndex,
            pool: livePool?.pool ?? NO_POOL,
            clipFor: livePool
                ? (row) => liveRowClip(playedAssets, row, livePool.rig)
                : () => null,
            release: (row, planC) =>
                motionRef.current?.release(row, planC) ?? true,
            remote: liveBuilder?.remote,
        });
    }, [playedAssets, playedIndex, livePool, bake, liveBuilder]);
    // Builds the changes nearest the playhead between frames, one at a time (about 25 ms)
    useEffect(() => {
        if (!liveScheduler) return;
        let timer = 0;
        let shown = 0;
        let first = true;
        const started = performance.now();
        const work = () => {
            // a video export builds its frames' changes itself (`ensure`, below): left to
            // this loop too, which changes go for room would depend on timing
            if (useView3dSceneStore.getState().exporting) {
                timer = window.setTimeout(work, LIVE_IDLE_MS);
                return;
            }
            const sync = useView3dSyncStore.getState();
            const playing = !!sync.clock?.playing;
            const planC = countAt(clock, sync.showMs(), 0) + STEP_AHEAD;
            let did = false;
            try {
                did = liveScheduler.step(planC, playing);
            } catch (e) {
                // the scheduler marks a change that won't build; anything else, try again later
                // eslint-disable-next-line no-console -- say why building paused
                console.warn("3D View: building direction changes failed", e);
            }
            if (did) {
                // the change shows in the next frame
                requestDraw(100);
                if (first) {
                    first = false;
                    // eslint-disable-next-line no-console -- how soon the first change plays, a cost to watch
                    console.info(
                        `3D View: first direction change built ${(performance.now() - started).toFixed(0)} ms after planning`,
                    );
                }
            }
            if (!did || performance.now() - shown > LIVE_PROGRESS_MS) {
                shown = performance.now();
                try {
                    publishLiveProgress(liveScheduler.progress(planC, playing));
                } catch (error) {
                    // the ring is only a report: building goes on
                    console.warn("3D View: direction change progress", error);
                }
            }
            const gap = liveBuilder && playing ? LIVE_PLACE_GAP_MS : 0;
            timer = window.setTimeout(work, did ? gap : LIVE_IDLE_MS);
        };
        timer = window.setTimeout(work, 0);
        // a change is back from the worker: put it in now, not at the next idle look
        wakeBuilding.current = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(work, 0);
        };
        return () => {
            wakeBuilding.current = null;
            window.clearTimeout(timer);
        };
    }, [liveScheduler, liveBuilder, clock]);
    useEffect(() => {
        if (!playedIndex || playedIndex.rows === 0)
            publishLiveProgress(NO_LIVE_PROGRESS);
    }, [playedIndex]);
    // for scripted measures: the pool, the builds, and how the changes played went
    useEffect(() => {
        if (!liveScheduler || !livePool || !playedIndex || !playedAssets)
            return;
        const { pool } = livePool;
        const planNow = () =>
            countAt(clock, useView3dSyncStore.getState().showMs(), 0) +
            STEP_AHEAD;
        window.view3dLiveChanges = {
            stats: () => ({
                changes: playedIndex.rows,
                sites: playedIndex.refs.length,
                slots: pool.slots,
                inPool: pool.size,
                put: liveScheduler.built,
                dropped: liveScheduler.dropped,
                failed: liveScheduler.failed.size,
                builds: playedAssets.live.builds + (liveBuilder?.built ?? 0),
                bakeBytes: pool.bakeBytes,
                cpuBytes: pool.cpuBytes,
                played: { ...motionRef.current?.stats },
                planC: planNow(),
            }),
            waiting: (lo, hi) => {
                const planC = planNow();
                let n = 0;
                for (const row of playedIndex.rowsTouching(
                    planC + lo,
                    planC + hi,
                ))
                    if (!pool.has(row) && !liveScheduler.failed.has(row)) n++;
                return n;
            },
            resetStats: () => {
                const s = motionRef.current?.stats;
                if (s) s.built = s.snapped = s.failed = 0;
            },
        };
        return () => {
            delete window.view3dLiveChanges;
        };
    }, [
        liveScheduler,
        liveBuilder,
        livePool,
        playedIndex,
        playedAssets,
        clock,
    ]);
    useEffect(() => () => publishLiveProgress(NO_LIVE_PROGRESS), []);
    // A video export draws a frame once the changes it and the next few counts play are
    // built: the same video on every machine (fork #1666)
    useEffect(() => {
        if (!liveScheduler || !playedIndex) return;
        let first = true;
        setLivePrepare(async (showMs) => {
            const planC = countAt(clock, showMs, 0) + STEP_AHEAD;
            if (first) {
                // the first frame plays what's built, wherever performers are: the same start
                // whatever the scene played while it loaded (paused pose included)
                first = false;
                motionRef.current?.unlock();
            }
            for (;;) {
                const { left, noRoom } = liveScheduler.ensure(
                    planC - 2,
                    planC + EXPORT_AHEAD,
                    planC,
                    LIVE_EXPORT_SLICE_MS,
                );
                if (left === 0) return { noRoom, total: playedIndex.rows };
                await new Promise((r) => window.setTimeout(r, 0));
            }
        });
        return () => setLivePrepare(null);
    }, [liveScheduler, playedIndex, clock]);
    // Ready once the plans name every change they play and the turns pack they need is
    // loaded: an export then builds them frame by frame
    useEffect(() => {
        const empty = marchers !== undefined && count === 0;
        useView3dSceneStore.getState()._setLoading({
            directionChangesReady:
                empty ||
                assetError !== null ||
                (changesSettled(
                    played.plans,
                    playedAssets?.hasTurns ?? false,
                ) &&
                    (playedIndex?.rows === 0 || liveScheduler !== null)),
        });
    }, [
        marchers,
        count,
        assetError,
        played.plans,
        playedAssets,
        playedIndex,
        liveScheduler,
    ]);
    // Report performer loading milestones to the overlay's loading indicator.
    // On asset load failure, mark the failed stage settled so the loading pill
    // and auto quality fallback never get stuck indefinitely.
    // Before anything can look at the frame this render draws: an edit's bake may be under way.
    useLayoutEffect(() => {
        const store = useView3dSceneStore.getState();
        store._setLoading(
            performersLoading(
                {
                    empty: marchers !== undefined && count === 0,
                    assetError,
                    bodies: marcherBodies !== null,
                    assetsFull: !!played.assetsFull,
                    planned: played.plans !== null,
                    showLoading,
                    waiting: bakeWaiting,
                },
                store.loading,
            ),
        );
    }, [
        marchers,
        count,
        marcherBodies,
        played.assetsFull,
        played.plans,
        showLoading,
        bakeWaiting,
        assetError,
    ]);

    // Refresh the sun shadow map whenever marcher bodies swap OR drill plans /
    // positions update, so paused edits on large shows (where planning can
    // exceed WAKE.data) never leave stale shadows at the old positions.
    useEffect(() => {
        if (marcherBodies || sampledDrill) requestLitDraw(300);
    }, [marcherBodies, played.plans, sampledDrill]);

    // Meshes, bakes and plans land outside React's props: draw them.
    useEffect(() => requestDraw(300));
    useEffect(() => installPlaybackProbe(), []);
    const motion = useMemo(() => {
        const { plans, assets, looks } = played;
        if (!marcherBodies || !plans || !assets || !looks) return null;
        const rowsOf = (clip: string) =>
            looks.map((l) =>
                clipName(clip, played.assetsFull ? l.body.heightClass : 1),
            );
        return new MarcherMotion(
            plans.plans,
            assets.manifest,
            marcherBodies,
            played.hornSlots ?? [],
            rowsOf("attention"),
            rowsOf(PLAYING_CLIP),
            rowsOf(PODIUM_CLIP),
            played.eyesFront,
            played.crabs ?? [],
            played.liveIndex && liveScheduler
                ? {
                      index: played.liveIndex,
                      has: (row) => livePool?.pool.has(row) ?? false,
                      version: () => livePool?.pool.version ?? 0,
                      failed: (row) => liveScheduler.failed.has(row),
                  }
                : null,
            {
                [BODY_WORK_CLIP]: rowsOf(BODY_WORK_CLIP),
                [SWAY_CLIP]: rowsOf(SWAY_CLIP),
            },
        );
    }, [marcherBodies, played, livePool, liveScheduler]);
    motionRef.current = motion;
    const silkMotion = useMemo(
        () =>
            marcherBodies && played.plans && marcherBodies.swingSlots.length > 0
                ? new SilkMotion(
                      played.plans,
                      clock,
                      marcherBodies.swingSlots,
                      motion,
                  )
                : null,
        [marcherBodies, played.plans, clock, motion],
    );
    const headings = useMemo(
        () => new Float32Array(count).fill(FRONT_HEADING),
        [count],
    );
    const countRef = useRef(0);

    // Shared geometry and materials for the stylized stand-in figures and
    // selection rings, kept for the component's lifetime.
    const assets = useMemo(() => {
        const body = buildStandInGeometry();
        const ring = new RingGeometry(
            RING_INNER_RADIUS,
            RING_OUTER_RADIUS,
            RING_SEGMENTS,
        );
        ring.rotateX(-Math.PI / 2);
        return {
            body,
            ring,
            bodyMaterial: createStandInMaterial(),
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
        const contact = new BlobShadows(count);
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
            contact,
            rings,
            srgb: new Float32Array(count * 3),
            scales: new Float32Array(count).fill(1),
            visible: new Uint8Array(count),
            // `visible`, less those off the field at the clock (Visible cues, fork #1245)
            shown: new Uint8Array(count),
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
            meshes?.contact.dispose();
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
        if (!marcherBodies || !played.looks) return null;
        return Float32Array.from(
            played.looks,
            (look) => look.body.heightClass * CLASS_HEIGHT_M,
        );
    }, [marcherBodies, played.looks]);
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
        // who's off the field (Visible cues) comes from the cues
        cues,
    ]);

    // The blob shadows at the feet fall from the scene's light
    const blobLight = useView3dSceneStore((s) => s.blobLight);
    useEffect(() => {
        if (marcherBodies) marcherBodies.setBlobLight(blobLight);
        if (meshes) meshes.contact.setLight(blobLight);
        dirtyRef.current = true;
        requestDraw(100);
    }, [marcherBodies, meshes, blobLight]);

    // Stand-in figure colors, visibility and height scales. Uses the show's
    // resolved uniform primary color once known (falling back to the 2D
    // appearance fill) so upgrading to full 3D bodies stays color-consistent.
    useEffect(() => {
        if (!meshes) return;
        const { bodies, srgb, visible, scales } = meshes;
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
            const look = marcherLooks?.[i];
            if (look) {
                color.setHex(look.uniform.colors.primary, SRGBColorSpace);
                scales[i] = look.body.heightClass;
            } else {
                color.setRGB(
                    srgb[i * 3],
                    srgb[i * 3 + 1],
                    srgb[i * 3 + 2],
                    SRGBColorSpace,
                );
                scales[i] = 1;
            }
            target[i * 3] = color.r;
            target[i * 3 + 1] = color.g;
            target[i * 3 + 2] = color.b;
        }
        bodies.instanceColor!.needsUpdate = true;
    }, [meshes, slots, appearances, fieldProperties, marcherLooks, count]);

    const frameRef = useRef({
        lastMs: Number.NaN,
        /** Whether the last frame drew the closed position. */
        closed: false,
        selection: null as readonly number[] | null,
        selected: new Set<number>(),
        /** The slot left out for the camera's point of view, or -1. */
        hidden: -1,
        /** The marcher bodies the last frame posed */
        bodies: null as typeof marcherBodies,
        /** The pool's rows the last frame drew from (`LivePool.version`). */
        poolVersion: -1,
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
        // while the looks panel is open, its performers have the rings
        const { open: looksOpen, picked } = useLooksStore.getState();
        const wanted = looksOpen ? picked : sync.selection.selectedMarcherIds;
        const selectionChanged = wanted !== frame.selection;
        if (selectionChanged) {
            frame.selection = wanted;
            frame.selected = new Set(wanted);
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
        // a change built or let go: its performers switch (or must stop reading its rows)
        const poolVersion = livePool?.pool.version ?? -1;
        const poolChanged = poolVersion !== frame.poolVersion;
        frame.poolVersion = poolVersion;
        const moved =
            freshBodies ||
            poolChanged ||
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

        const { bodies, rings, xz, placed, lift } = meshes;
        // Off the field (a Visible cue, fork #1245) isn't placed, as a hidden look isn't
        const visible = meshes.shown;
        writeShownPerformers(
            slots.ids,
            meshes.visible,
            cues?.compiled ?? null,
            anyVisibleCue,
            countAt(clock, ms, countRef.current),
            visible,
        );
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
        // a jump's silks are finished over the next few frames
        let silks: SilkMotionFrame | null = null;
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
                else
                    motion?.update(
                        c,
                        xz,
                        placed,
                        headings,
                        players,
                        onPodium,
                        !sync.clock?.playing,
                    );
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
                // what the players' hands hold: mallets, sticks or nothing
                marcherBodies.setGear(spots, players);
                silks = silkFrameFor(
                    silkMotion,
                    c,
                    useView3dSceneStore.getState().exporting,
                    closed,
                );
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
                headings.fill(FRONT_HEADING);
                writePlayers(spots, players, xz, headings);
                writePerformerLifts(propsNow, xz, placed, lift);
                writePerformerPodiumStands(
                    propsNow,
                    xz,
                    placed,
                    lift,
                    headings,
                );
                withoutHidden(() => {
                    writeStandInMatrices(
                        count,
                        xz,
                        headings,
                        placed,
                        bodies.instanceMatrix.array as Float32Array,
                        lift,
                        meshes.scales,
                    );
                    meshes.contact.writeFrame(xz, placed, meshes.scales, lift);
                });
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
        // silks put off are drawn as they are before the window may rest
        const silksLeft = silksWait(silks, marcherBodies?.silkSet);
        dirtyRef.current = silksLeft;
        if (silksLeft) requestDraw(SILKS_WAKE_MS);
        // a followed performer's camera keeps up in this same frame
        if (moved) performersMoved();
    });

    if (!meshes) return null;
    return (
        <>
            {marcherBodies ? (
                <primitive object={marcherBodies.group} />
            ) : (
                <>
                    <primitive object={meshes.bodies} />
                    <primitive object={meshes.contact.mesh} />
                </>
            )}
            <primitive object={meshes.rings} />
        </>
    );
}
