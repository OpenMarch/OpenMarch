import type { QuarterTurns } from "@/field/three/fieldView";
import { create } from "zustand";
import type { EquipmentIconPlace, EquipmentIcons } from "@/cues/equipmentIcons";
import { parseTimelineHeight } from "@/components/timeline/timelineSplit";
import { isPropViewKey } from "@/items/propViewSettings";
import { syncFromStorage } from "@/stores/syncFromStorage";
import {
    clampStartFlagPositions,
    DEFAULT_START_FLAG_POSITIONS,
    parseStartFlagPositions,
    type StartFlagPositionsSettings,
} from "@/timeline/startFlagLevels";
import {
    parseWaveformStyle,
    type WaveformStyle,
} from "@/timeline/timelineWaveform";

export interface UiSettings {
    lockX: boolean;
    lockY: boolean;
    /**
     * The Snap toggle (modifier roles, version A): off, shape and marcher drags on the field don't
     * snap to half steps, the rounding grid or 15° turns, and nothing pulls them onto lines, guides
     * or other marchers. Never saved: on at every launch and whenever a file opens.
     */
    snap: boolean;
    isPlaying: boolean;
    /** Whether to show the full database path in the title bar */
    showFullDatabasePath: boolean;
    /** Boolean to view next page's paths/dots */
    nextPaths: boolean;
    /** Start flag positions (#331): what the field draws normally, and while N is held */
    startFlagPositions: StartFlagPositionsSettings;
    /** Boolean to force-show over-threshold paths and apply step-size warning styling */
    stepSizeWarnings: boolean;
    /** Boolean to show collision markers on the canvas */
    showCollisions: boolean;
    /** Boolean to view lines for every step on the field */
    gridLines: boolean;
    /** Boolean to view lines for every four steps on the field */
    halfLines: boolean;
    /** Performance mode: the field always draws in its low-quality mode (ADR 0005 D-3) */
    fieldPerformanceMode: boolean;
    /** The number of pixels per second in the timeline */
    timelinePixelsPerSecond: number;
    /** The timeline-mode timeline's zoom, in pixels per beat (UI-12: remembered) */
    timelinePixelsPerBeat: number;
    /** Whether the timeline-mode timeline is drawn as its compact strip (UI-12) */
    timelineCompact: boolean;
    /** The timeline pane's height in pixels, set by the splitter; null fits it to its tracks */
    timelineHeight: number | null;
    /** Whether the timeline was fitted to the show, so the next show opens fitted (UI-12) */
    timelineZoomFitted: boolean;
    /** How the timeline draws the waveform: simplified rounded bars or precise per-beat detail */
    timelineWaveformStyle: WaveformStyle;
    /**
     * The timeline's lanes the user showed (true) or hid (false), by lane; a lane not here takes
     * its default (`timeline/timelineLanes.ts`: Moves shows, the cue lanes are hidden)
     */
    timelineLanes: Record<string, boolean>;
    /** The cue lanes folded into their summary row (fork #991, option E), by cue type */
    timelineFoldedCueLanes: string[];
    /** The Equipment items last chosen, newest first, at most four (the field menu's recent) */
    recentEquipment: string[];
    /** The current audio volume percentage for timeline playback */
    audioVolume: number;
    /** Whether all app audio is muted */
    audioMuted: boolean;
    /** Mouse settings */
    mouseSettings: {
        /** Whether to enable trackpad mode (specific handling for macOS trackpads) */
        trackpadMode: boolean;
        /** Trackpad wheel pan sensitivity (0.1-3.0) */
        trackpadPanSensitivity: number;
        /** Zoom sensitivity multiplier. Default: 1.0 (100%). Range 0.5-4.0. */
        zoomSensitivity: number;
    };
    coordinateRounding?: {
        /** In steps, the closest step to round to on the X-axis, offset on the nearestXSteps */
        nearestXSteps?: number;
        /** In steps, the offset from the center-front point to round to on the X-axis */
        referencePointX?: number;
        /** In steps, the closest step to round to on the Y-axis, offset on the nearestYSteps */
        nearestYSteps?: number;
        /** In steps, the offset from where the drawn step grid starts to round to on the Y-axis */
        referencePointY?: number;
        /**
         * Round X onto the field's lines instead of a step size: the yard lines and the half lines
         * between them (`fieldRoundingLinesOf`). Wins over `nearestXSteps`.
         */
        toLinesX?: boolean;
        /**
         * Round Y onto the field's lines instead of a step size: the sidelines, hashes and the half
         * lines front to back. Wins over `nearestYSteps`.
         */
        toLinesY?: boolean;
    };
    /**
     * Marcher labels on the field (Show on field's Drill numbers): full drill numbers ("T12"),
     * numbers only ("12"), or off. Was also `auto` until fork #1332's redesign, which made Auto
     * a size (`marcherLabelSize`); `parseSettings` carries it over
     */
    marcherLabels?: MarcherLabelForm;
    /**
     * Marcher labels' size on the field (Settings › Field): `auto` draws them at the normal size,
     * shrunk together as far as a smallest readable size where they would touch (the default)
     */
    marcherLabelSize?: MarcherLabelSize;
    /** Marcher labels above their dots, or beside them (to the right) */
    marcherLabelPosition?: "above" | "beside";
    /**
     * When placed shapes (a box after Place) show their outline and label on the field: while
     * any member is selected, always, or never
     */
    shapes?: ShapeOutlines;
    /**
     * When a line's order shows on the field (pathways step 4g, Show order): for the selected
     * marchers, every line whose order holds, or never. Same choices as `shapes`. Off by default:
     * the order still shows while Follow, Set, Reverse or Clear order is pointed at, while Set
     * order is on, and while Alt is held. Was `marcherOrder` (default While selected);
     * `parseSettings` drops it so the new default reaches everyone
     */
    lineOrder?: ShapeOutlines;
    /**
     * Who shows an icon after their drill number on the field for what they hold (fork #992):
     * performers holding something other than their own instrument, everyone, or nobody
     */
    equipmentIcons?: EquipmentIcons;
    /**
     * Show on field's Equipment icons for some sections only (fork #1332: "guard only"), by the
     * sections' stored names. While any is listed, everyone in those sections shows an icon and
     * nobody else does, whatever `equipmentIcons` says (other than off). Empty by default
     */
    equipmentIconSections?: string[];
    /** Where those icons go: after the drill number, in place of the dot, or of the number */
    equipmentIconPlace?: EquipmentIconPlace;
    /**
     * How the field draws performers (fork #1319): dots, figures seen from above, or figures
     * with their dots on top: Show on field's Figures. Dots by default.
     */
    performerFigures?: PerformerFigures;
    /**
     * Whether the field draws a caret in front of every performer's dot the way they face (fork #1316):
     * Show on field's Facing. Off by default. Was `facingMarks` (Not front, Everyone
     * or Off) in early builds; `parseSettings` carries it over
     */
    facingArrows?: boolean;
    /**
     * Whether the field draws marchers and props that are off the field (a Visible cue, fork
     * #1245) faint and clickable: Show on field's Hidden. Off by default, as the 3D View: a hidden
     * one isn't drawn, unless it's selected.
     */
    showHiddenOnField?: boolean;
    /**
     * Whether an open shape shows its walks and start rings (#403): the floating editor's
     * Pathways toggle. Off by default.
     */
    shapeWalks?: boolean;
    /**
     * Record mode's count-in (Record path, fork PR #1331): how many counts or measures play before
     * a take, music included. Read through `pathways/recordCountIn.ts`, which checks it; 1 measure,
     * or 4 counts in a show without measures, when unset
     */
    recordCountIn?: { amount: number; unit: "counts" | "measures" };
    /**
     * Record mode's Smooth / Exact switch (owner, 2026-12-03): a take saved smooth (its line
     * smoothed, walked at one steady speed) or exact (as dragged). Smooth when unset
     */
    recordSmooth?: boolean;
    /**
     * The show's 3D venue under the 2D grid (fork #1207): off (the plain field), or a look. Off by
     * default; `fieldVenueLast` is the look turning it back on picks
     */
    fieldVenue?: FieldVenueLook;
    /**
     * How the editor's field is turned on screen, in quarter turns clockwise (`fieldViewTurns.ts`):
     * 0 seen from the audience (the default), 2 from the performers, 1 and 3 from an end. Exports
     * pick their own side
     */
    fieldViewTurns?: QuarterTurns;
    /** The look last picked, for Show venue on field */
    fieldVenueLast?: Exclude<FieldVenueLook, "off">;
    /** What of the venue shows around the field: none, a turf edge, or its stands from above */
    fieldVenueAround?: FieldVenueAround;
    /** Whether the 2D field shows where the 3D View's camera is while the 3D View is open */
    view3dCameraOnField?: boolean;
    /**
     * The choice each of Show on field's switches turns back on to (fork #1332): what the row
     * showed when it was last switched off. A row not here turns on to its default
     */
    fieldShowLast?: FieldShowLast;
    /** Whether props show their names on the canvas, unless `propNameOverrides` says otherwise */
    showPropNames: boolean;
    /** Per prop: whether its name shows. Key is `propViewKey`. */
    propNameOverrides: Record<string, boolean>;
    /** Per prop: true hides it on the canvas wherever the timeline has it. Key is `propViewKey`. */
    hiddenPropIds: Record<string, boolean>;
    /** Whether to enable Tolgee In-Context Translating */
    tolgeeDevTools?: boolean;
    /** Tolgee API Key for In-Context Translating */
    tolgeeApiKey?: string;
}

export type MarcherLabelForm = "names" | "numbers" | "off";
export type MarcherLabelSize = "auto" | "small" | "normal" | "large";
export type ShapeOutlines = "selected" | "always" | "off";
/** What a Show on field switch with a choice beside it turns back on to */
export interface FieldShowLast {
    marcherLabels?: Exclude<MarcherLabelForm, "off">;
    equipmentIcons?: Exclude<EquipmentIcons, "off">;
    shapes?: Exclude<ShapeOutlines, "off">;
    lineOrder?: Exclude<ShapeOutlines, "off">;
    performerFigures?: Exclude<PerformerFigures, "off">;
}
export type { EquipmentIconPlace, EquipmentIcons };

/** How the field draws performers (fork #1319): dots, figures, or figures with their dots on top. */
export type PerformerFigures = "off" | "figures" | "withDots";

const PERFORMER_FIGURES: readonly PerformerFigures[] = [
    "off",
    "figures",
    "withDots",
];

export const FIELD_VENUE_LOOKS = [
    "off",
    "faint",
    "soft",
    "markings",
    "full",
] as const;
export type FieldVenueLook = (typeof FIELD_VENUE_LOOKS)[number];
export const FIELD_VENUE_AROUND = ["field", "edge", "stands"] as const;
export type FieldVenueAround = (typeof FIELD_VENUE_AROUND)[number];

const oneOf = <T extends string>(
    values: readonly T[],
    value: unknown,
    fallback: T,
): T =>
    (values as readonly unknown[]).includes(value) ? (value as T) : fallback;

/** The field view's quarter turns; none unless a whole number 1 to 3 was saved */
const parseViewTurns = (value: unknown): QuarterTurns =>
    value === 1 || value === 2 || value === 3 ? value : 0;

/** How much each label size scales the labels' normal size (Auto shrinks from normal) */
export const LABEL_SIZE_SCALE: Record<MarcherLabelSize, number> = {
    auto: 1,
    small: 0.7,
    normal: 1,
    large: 1.4,
};

// Default settings that will be used if no localStorage data exists
export const defaultSettings: UiSettings = {
    isPlaying: false,
    lockX: false,
    lockY: false,
    snap: true,
    showFullDatabasePath: false,
    nextPaths: false,
    startFlagPositions: DEFAULT_START_FLAG_POSITIONS,
    stepSizeWarnings: false,
    showCollisions: false,
    gridLines: true,
    halfLines: true,
    fieldPerformanceMode: false,
    timelinePixelsPerSecond: 40,
    timelinePixelsPerBeat: 16,
    timelineCompact: false,
    timelineHeight: null,
    timelineZoomFitted: false,
    timelineWaveformStyle: "simplified",
    timelineLanes: {},
    timelineFoldedCueLanes: [],
    recentEquipment: [],
    audioVolume: 100,
    audioMuted: false,
    mouseSettings: {
        trackpadMode: true,
        trackpadPanSensitivity: 0.5,
        zoomSensitivity: 1.0,
    },
    coordinateRounding: {
        nearestXSteps: 0,
        referencePointX: undefined,
        nearestYSteps: 0,
        referencePointY: undefined,
    },
    marcherLabels: "names",
    marcherLabelSize: "auto",
    shapes: "selected",
    lineOrder: "off",
    equipmentIcons: "changed",
    equipmentIconSections: [],
    equipmentIconPlace: "beside",
    performerFigures: "off",
    facingArrows: false,
    showHiddenOnField: false,
    shapeWalks: false,
    fieldVenue: "off",
    fieldViewTurns: 0,
    fieldVenueLast: "faint",
    fieldVenueAround: "edge",
    view3dCameraOnField: false,
    fieldShowLast: {},
    showPropNames: false,
    propNameOverrides: {},
    hiddenPropIds: {},
    tolgeeDevTools: false,
};

export const UI_SETTINGS_STORAGE_KEY = "openmarch:uiSettings";

const clampZoomSensitivity = (value: number): number =>
    Math.min(4.0, Math.max(0.5, value));

// Helper function to parse settings from a JSON string
/** A saved map of booleans, keeping only its boolean entries. */
const booleanMap = (value: unknown): Record<string, boolean> =>
    value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
              Object.entries(value).filter(([, v]) => typeof v === "boolean"),
          )
        : {};

/** A saved map by prop. A bare row id, from before `propViewKey`, could be any show's: dropped. */
const propViewMap = (value: unknown): Record<string, boolean> =>
    Object.fromEntries(
        Object.entries(booleanMap(value)).filter(([key]) => isPropViewKey(key)),
    );

/** A saved list of strings, or an empty one for anything else. */
const stringList = (value: unknown): string[] =>
    Array.isArray(value)
        ? value.filter((v): v is string => typeof v === "string")
        : [];

/** Settings older builds saved that `parseSettings` drops, or carries over to a new one */
type DroppedSetting =
    | "previousPaths"
    | "focussedComponent"
    | "followTheLeader"
    | "marcherOrder"
    | "facingMarks";

// Throws on bad JSON or invalid structure. Exported for tests
export const parseSettings = (raw: string): UiSettings => {
    // Dropped: `previousPaths` gave way to start flag positions (#331), `focussedComponent` went
    // with the old timeline focus, and `followTheLeader` with its switch (#1095). `marcherOrder`
    // became `lineOrder` with Off for its default (an Always picked before carries over).
    // `facingMarks` (fork #1316's first Not front / Everyone / Off) became the `facingArrows`
    // toggle: only Everyone turns it on. Not front was that build's default, so it says nothing
    // about whether someone wanted facing marks, and it carries over as off like Off
    const {
        previousPaths: _previousPaths,
        focussedComponent: _focussedComponent,
        followTheLeader: _followTheLeader,
        marcherOrder,
        facingMarks,
        ...parsed
    } = JSON.parse(raw) as UiSettings &
        Partial<Record<DroppedSetting, unknown>>;
    if (marcherOrder === "always" && parsed.lineOrder === undefined)
        parsed.lineOrder = "always";
    if (parsed.facingArrows === undefined && facingMarks !== undefined)
        parsed.facingArrows = facingMarks === "everyone";
    const labels = parseMarcherLabels(parsed.marcherLabels as unknown);
    const mergedMouseSettings = {
        ...defaultSettings.mouseSettings,
        ...parsed.mouseSettings,
    };
    if (mergedMouseSettings.zoomSensitivity !== undefined) {
        mergedMouseSettings.zoomSensitivity = clampZoomSensitivity(
            mergedMouseSettings.zoomSensitivity,
        );
    }
    // Merge with default settings to ensure all properties exist
    // Deep merge nested objects to preserve new properties in defaults
    return {
        ...defaultSettings,
        ...parsed,
        // Never kept: a stored value (from before it was dropped on save) is ignored
        snap: defaultSettings.snap,
        timelineHeight: parseTimelineHeight(parsed.timelineHeight),
        timelineWaveformStyle: parseWaveformStyle(parsed.timelineWaveformStyle),
        timelineLanes: booleanMap(parsed.timelineLanes),
        timelineFoldedCueLanes: stringList(parsed.timelineFoldedCueLanes),
        propNameOverrides: propViewMap(parsed.propNameOverrides),
        hiddenPropIds: propViewMap(parsed.hiddenPropIds),
        recentEquipment: stringList(parsed.recentEquipment).slice(0, 4),
        marcherLabels: labels.form,
        // Auto labels drew at the chosen size before Auto was a size: a Small or Large pick
        // keeps that size, a normal one becomes the Auto size
        marcherLabelSize: labels.autoSize
            ? oneOf<MarcherLabelSize>(
                  ["small", "large", "auto"],
                  parsed.marcherLabelSize,
                  "auto",
              )
            : oneOf(
                  LABEL_SIZES,
                  parsed.marcherLabelSize,
                  // Labels picked by hand before Auto was a size kept the normal size
                  parsed.marcherLabels === undefined ? "auto" : "normal",
              ),
        fieldShowLast: parseFieldShowLast(parsed.fieldShowLast),
        equipmentIcons: parseEquipmentIcons(parsed.equipmentIcons),
        equipmentIconSections: stringList(parsed.equipmentIconSections),
        equipmentIconPlace: parseEquipmentIconPlace(parsed.equipmentIconPlace),
        performerFigures: oneOf(
            PERFORMER_FIGURES,
            parsed.performerFigures,
            "off",
        ),
        facingArrows: parsed.facingArrows === true,
        showHiddenOnField: parsed.showHiddenOnField === true,
        startFlagPositions: parseStartFlagPositions(parsed.startFlagPositions),
        fieldVenue: oneOf(FIELD_VENUE_LOOKS, parsed.fieldVenue, "off"),
        fieldViewTurns: parseViewTurns(parsed.fieldViewTurns),
        fieldVenueLast: oneOf(
            FIELD_VENUE_LOOKS.filter((l) => l !== "off"),
            parsed.fieldVenueLast,
            "faint",
        ),
        fieldVenueAround: oneOf(
            FIELD_VENUE_AROUND,
            parsed.fieldVenueAround,
            "edge",
        ),
        mouseSettings: mergedMouseSettings,
        coordinateRounding: parsed.coordinateRounding
            ? {
                  ...defaultSettings.coordinateRounding,
                  ...parsed.coordinateRounding,
              }
            : defaultSettings.coordinateRounding,
    };
};

const LABEL_SIZES = ["auto", "small", "normal", "large"] as const;

/**
 * A stored Drill numbers choice. Auto was a fourth form until fork #1332 made it a size: it
 * becomes full drill numbers with the Auto size
 */
const parseMarcherLabels = (
    value: unknown,
): { form: MarcherLabelForm; autoSize: boolean } =>
    value === "auto"
        ? { form: "names", autoSize: true }
        : {
              form: oneOf(["names", "numbers", "off"], value, "names"),
              autoSize: false,
          };

/** The stored choices Show on field's switches turn back on to, keeping only valid ones */
const parseFieldShowLast = (value: unknown): FieldShowLast => {
    if (value === null || typeof value !== "object" || Array.isArray(value))
        return {};
    const v = value as Record<string, unknown>;
    const last: FieldShowLast = {};
    if (v.marcherLabels === "names" || v.marcherLabels === "numbers")
        last.marcherLabels = v.marcherLabels;
    if (v.equipmentIcons === "changed" || v.equipmentIcons === "everyone")
        last.equipmentIcons = v.equipmentIcons;
    if (v.shapes === "selected" || v.shapes === "always")
        last.shapes = v.shapes;
    if (v.lineOrder === "selected" || v.lineOrder === "always")
        last.lineOrder = v.lineOrder;
    if (v.performerFigures === "figures" || v.performerFigures === "withDots")
        last.performerFigures = v.performerFigures;
    return last;
};

/** A stored Equipment icons choice, or the default for anything else. */
const parseEquipmentIcons = (value: unknown): EquipmentIcons =>
    value === "off" || value === "everyone" ? value : "changed";

/** A stored Equipment icons place, or the default for anything else. */
const parseEquipmentIconPlace = (value: unknown): EquipmentIconPlace =>
    value === "dot" || value === "label" ? value : "beside";

// Helper function to load settings from localStorage
const loadSettings = (): UiSettings => {
    try {
        const stored = localStorage.getItem(UI_SETTINGS_STORAGE_KEY);
        return stored ? parseSettings(stored) : defaultSettings;
    } catch (error) {
        console.error("Failed to load UI settings from localStorage:", error);
        return defaultSettings;
    }
};

// Helper function to save settings to localStorage
const saveSettings = (settings: UiSettings): void => {
    // The Snap toggle is never kept
    const { snap: _snap, ...kept } = settings;
    try {
        localStorage.setItem(UI_SETTINGS_STORAGE_KEY, JSON.stringify(kept));
    } catch (error) {
        console.error("Failed to save UI settings to localStorage:", error);
    }
};

interface UiSettingsStoreState {
    uiSettings: UiSettings;
}
interface UiSettingsStoreActions {
    fetchUiSettings: () => void;
    setUiSettings: (uiSettings: UiSettings, type?: keyof UiSettings) => void;
    setPixelsPerSecond: (pixelsPerSecond: number) => void;
    setTimelinePixelsPerBeat: (pixelsPerBeat: number) => void;
    setTimelineZoomFitted: (fitted: boolean) => void;
    /** Turns the compact timeline on or off (`!timelineCompact` without an argument) */
    setTimelineCompact: (compact?: boolean) => void;
    setTimelineHeight: (height: number | null) => void;
    /** Saves both start flag positions states, narrowing paths to the dots level */
    setStartFlagPositions: (settings: StartFlagPositionsSettings) => void;
    toggleAudioMute: () => void;
    setAudioVolume: (volume: number) => void;
    /** Turns the Snap toggle on or off (`!snap` without an argument); never saved */
    setSnap: (on?: boolean) => void;
}
interface UiSettingsStoreInterface
    extends UiSettingsStoreState, UiSettingsStoreActions {}

export const useUiSettingsStore = create<UiSettingsStoreInterface>(
    (set, get) => ({
        uiSettings: loadSettings(),

        fetchUiSettings: () => {
            const currentSettings = get().uiSettings;
            const newSettings = {
                ...currentSettings,
            };
            set({ uiSettings: newSettings });
            saveSettings(newSettings);
        },

        setUiSettings: (newUiSettings, type) => {
            const uiSettings = { ...newUiSettings };

            if (uiSettings.mouseSettings?.zoomSensitivity !== undefined) {
                uiSettings.mouseSettings.zoomSensitivity = clampZoomSensitivity(
                    uiSettings.mouseSettings.zoomSensitivity,
                );
            }

            if (uiSettings.lockX && type === "lockX") {
                uiSettings.lockY = false;
            }

            if (uiSettings.lockY && type === "lockY") {
                uiSettings.lockX = false;
            }

            // Disable collisions for now
            uiSettings.showCollisions = false;

            set({ uiSettings: uiSettings });
            saveSettings(uiSettings);
        },

        setPixelsPerSecond: (pixelsPerSecond: number) =>
            setSetting("timelinePixelsPerSecond", pixelsPerSecond),
        setTimelinePixelsPerBeat: (pixelsPerBeat: number) =>
            setSetting("timelinePixelsPerBeat", pixelsPerBeat),
        setTimelineZoomFitted: (fitted: boolean) =>
            setSetting("timelineZoomFitted", fitted),
        setTimelineHeight: (height: number | null) =>
            setSetting("timelineHeight", parseTimelineHeight(height)),
        setStartFlagPositions: (settings: StartFlagPositionsSettings) =>
            setSetting("startFlagPositions", clampStartFlagPositions(settings)),
        setTimelineCompact: (compact?: boolean) =>
            setSetting(
                "timelineCompact",
                compact ?? !get().uiSettings.timelineCompact,
            ),
        toggleAudioMute: () => {
            const current = get().uiSettings;
            const newSettings = {
                ...current,
                audioMuted: !current.audioMuted,
            };
            set({ uiSettings: newSettings });
            saveSettings(newSettings);
        },
        setAudioVolume: (volume: number) => {
            const clampedVolume = Math.min(100, Math.max(0, volume));
            const current = get().uiSettings;
            const newSettings = {
                ...current,
                audioVolume: clampedVolume,
                audioMuted: clampedVolume === 0 ? true : current.audioMuted,
            };
            if (clampedVolume > 0 && current.audioMuted) {
                newSettings.audioMuted = false;
            }
            set({ uiSettings: newSettings });
            saveSettings(newSettings);
        },
        setSnap: (on?: boolean) => {
            const current = get().uiSettings;
            const snap = on ?? !current.snap;
            if (current.snap === snap) return;
            set({ uiSettings: { ...current, snap } });
        },
    }),
);

// Another window's save carries no Snap toggle: this window keeps its own
syncFromStorage(UI_SETTINGS_STORAGE_KEY, parseSettings, (uiSettings) =>
    useUiSettingsStore.setState((state) => ({
        uiSettings: { ...uiSettings, snap: state.uiSettings.snap },
    })),
);

/**
 * Sets the step size Coordinate Rounding rounds `axis` to, in steps (0 is None), and saves it. A
 * step size turns the axis's rounding onto the field's lines off. What the popover's step buttons
 * and the rounding step commands (#1500) both run.
 */
export function setCoordinateRoundingStep(axis: "X" | "Y", steps: number) {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        coordinateRounding: {
            ...uiSettings.coordinateRounding,
            [`nearest${axis}Steps`]: steps,
            // Left out rather than false: a step size is the stored default
            [`toLines${axis}`]: undefined,
        },
    });
}

/** The Snap toggle as it is now (`UiSettings.snap`), for code that reads it at event time */
export const isSnapOn = (): boolean =>
    useUiSettingsStore.getState().uiSettings.snap;
/**
 * Sets one setting and saves it. An unchanged value keeps the settings object, so nothing
 * re-renders and nothing is written (the timeline saves its zoom and fit after every gesture).
 */
function setSetting<K extends keyof UiSettings>(key: K, value: UiSettings[K]) {
    const current = useUiSettingsStore.getState().uiSettings;
    if (current[key] === value) return;
    const newSettings = { ...current, [key]: value };
    useUiSettingsStore.setState({ uiSettings: newSettings });
    saveSettings(newSettings);
}
