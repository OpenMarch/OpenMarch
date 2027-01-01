import { z } from "zod";
import { BEAT_STYLE_IDS, type BeatStyleId } from "@openmarch/metronome";
import type { QuarterTurns } from "@/field/three/fieldView";
import tolgee from "@/global/singletons/Tolgee";
import {
    FIELD_VENUE_AROUND,
    FIELD_VENUE_LOOKS,
    useUiSettingsStore,
    type EquipmentIconPlace,
    type EquipmentIcons,
    type FieldVenueAround,
    type FieldVenueLook,
    type MarcherLabelForm,
    type MarcherLabelSize,
    type PerformerFigures,
    type ShapeOutlines,
    type UiSettings,
} from "@/stores/UiSettingsStore";
import {
    useInputModeStore,
    type InputModePreference,
} from "@/stores/InputModeStore";
import {
    MAX_PLAYBACK_SPEED,
    MIN_PLAYBACK_SPEED,
    usePlaybackSpeedStore,
} from "@/stores/PlaybackSpeedStore";
import { useMetronomeStore } from "@/stores/MetronomeStore";
import {
    COUNT_IN_MAX,
    setRecordCountIn,
    storedCountIn,
    type CountInUnit,
} from "@/pathways/recordCountIn";
import {
    START_FLAG_LEVEL_ORDER,
    setStartFlagDots,
    setStartFlagPaths,
    type StartFlagLevel,
} from "@/timeline/startFlagLevels";
import { setLaneShown, type TimelineLaneId } from "@/timeline/timelineLanes";
import {
    WAVEFORM_STYLES,
    type WaveformStyle,
} from "@/timeline/timelineWaveform";
import { APP_LANGUAGES } from "@/utilities/languages";
import { VIEW3D_AUTO_OPEN_SETTING } from "@/view3d/sync/protocol";
import {
    SETTINGS_SET_FROM_AGENT_CHANNEL,
    type SettingsSetFromAgentResult,
} from "./settingsChannels";

/**
 * Closed registry of app and view settings AI agents may read (`list_settings`) and write
 * (`set_settings`). Every off-limits setting (AI agents config, privacy/analytics, Discord
 * status, mobile production link, Tolgee developer keys, automatic updates, Basic/Expert mode,
 * working-copy saves, keyboard shortcut overrides) is intentionally absent.
 */

export const AGENT_SETTING_SECTIONS = [
    "field_display",
    "alignment",
    "timeline",
    "playback",
    "input",
    "app",
] as const;

export type AgentSettingSection = (typeof AGENT_SETTING_SECTIONS)[number];

export type AgentSettingStorage =
    | "ui_settings"
    | "main"
    | "input_mode"
    | "playback_speed"
    | "metronome";

export type AgentSettingValue = string | number | boolean | null;

export type AllowedValuesDescriptor =
    | { readonly kind: "boolean" }
    | { readonly kind: "enum"; readonly values: readonly (string | number)[] }
    | {
          readonly kind: "number";
          readonly min: number;
          readonly max: number;
          readonly integer?: boolean;
          readonly nullable?: boolean;
      }
    | {
          readonly kind: "number_or_enum";
          readonly min: number;
          readonly max: number;
          readonly values: readonly string[];
      };

export interface AgentSettingDefinition<
    T extends AgentSettingValue = AgentSettingValue,
> {
    readonly id: string;
    readonly section: AgentSettingSection;
    readonly storage: AgentSettingStorage;
    /** Main-process `electron-store` key, set only when `storage === "main"`. */
    readonly mainKey?: string;
    /** Refused while playback is running when true. */
    readonly affectsPlayback: boolean;
    /** English description returned by `list_settings`. */
    readonly description: string;
    /** Tolgee key used in the Revert drawer. */
    readonly labelKey: string;
    readonly allowedValues: AllowedValuesDescriptor;
    readonly schema: z.ZodType<T>;
    readonly read: () => Promise<T> | T;
    readonly write: (value: T) => Promise<void> | void;
}

/** Known off-limits setting names (camelCase and snake_case) for clear refusal messages. */
export const PROTECTED_SETTING_NAMES: ReadonlySet<string> = new Set([
    "agentsEnabled",
    "agents_enabled",
    "agentsUrlEnabled",
    "agents_url_enabled",
    "agentsPort",
    "agents_port",
    "agentsAllowedFolders",
    "agents_allowed_folders",
    "optOutAnalytics",
    "opt_out_analytics",
    "analytics",
    "discordPresence",
    "discord_presence",
    "discordPresenceShowName",
    "discord_presence_show_name",
    "discordShowName",
    "discord_show_name",
    "tolgeeDevTools",
    "tolgee_dev_tools",
    "tolgeeApiKey",
    "tolgee_api_key",
    "otmProductionId",
    "otm_production_id",
    "mobileProductionId",
    "mobile_production_id",
    "editorMode",
    "editor_mode",
    "workingCopySaves",
    "working_copy_saves",
    "automaticUpdates",
    "automatic_updates",
    "shortcutOverrides",
    "shortcut_overrides",
]);

const THEME_CACHE_KEY = "openmarch:theme";

const MARCHER_LABEL_FORMS: readonly MarcherLabelForm[] = [
    "names",
    "numbers",
    "off",
];
const MARCHER_LABEL_SIZES: readonly MarcherLabelSize[] = [
    "auto",
    "small",
    "normal",
    "large",
];
const MARCHER_LABEL_POSITIONS = ["above", "beside"] as const;
const PERFORMER_FIGURES: readonly PerformerFigures[] = [
    "off",
    "figures",
    "withDots",
];
const EQUIPMENT_ICONS: readonly EquipmentIcons[] = [
    "off",
    "changed",
    "everyone",
];
const EQUIPMENT_ICON_PLACES: readonly EquipmentIconPlace[] = [
    "beside",
    "dot",
    "label",
];
const SHAPE_OUTLINES: readonly ShapeOutlines[] = ["selected", "always", "off"];
const QUARTER_TURNS: readonly QuarterTurns[] = [0, 1, 2, 3];
const CUE_LANE_MODES = ["auto", "show", "hide"] as const;
type CueLaneMode = (typeof CUE_LANE_MODES)[number];
const COUNT_IN_UNITS: readonly CountInUnit[] = ["counts", "measures"];
const INPUT_MODES: readonly InputModePreference[] = ["auto", "touch", "mouse"];
const THEMES = ["light", "dark"] as const;
type AppTheme = (typeof THEMES)[number];
const LANGUAGE_CODES = APP_LANGUAGES.map((l) => l.code) as [
    string,
    ...string[],
];

/** Merges a partial patch into the latest `UiSettingsStore` state in the same tick. */
function patchUiSettings(
    patch: Partial<UiSettings>,
    type?: keyof UiSettings,
): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, ...patch }, type);
}

/** Reads a cue lane's stored visibility preference (`auto` when unset). */
function readCueLaneMode(lane: TimelineLaneId): CueLaneMode {
    const value = useUiSettingsStore.getState().uiSettings.timelineLanes[lane];
    if (value === true) return "show";
    if (value === false) return "hide";
    return "auto";
}

/** Writes a cue lane's visibility preference (`auto` removes the explicit override). */
function writeCueLaneMode(lane: TimelineLaneId, mode: CueLaneMode): void {
    if (mode === "show") {
        setLaneShown(lane, true);
        return;
    }
    if (mode === "hide") {
        setLaneShown(lane, false);
        return;
    }
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    const { [lane]: _removed, ...rest } = uiSettings.timelineLanes;
    setUiSettings({ ...uiSettings, timelineLanes: rest });
}

/** Reads coordinate rounding for X or Y as `"lines"` or a step size (`0` = off). */
function readRoundingSteps(axis: "X" | "Y"): number | "lines" {
    const rounding =
        useUiSettingsStore.getState().uiSettings.coordinateRounding;
    if (rounding?.[`toLines${axis}`]) return "lines";
    return rounding?.[`nearest${axis}Steps`] ?? 0;
}

/** Writes coordinate rounding for X or Y cleanly without contradictory flags. */
function writeRoundingSteps(axis: "X" | "Y", value: number | "lines"): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    const nextRounding =
        value === "lines"
            ? {
                  ...uiSettings.coordinateRounding,
                  [`nearest${axis}Steps`]: 0,
                  [`toLines${axis}`]: true,
              }
            : {
                  ...uiSettings.coordinateRounding,
                  [`nearest${axis}Steps`]: value,
                  [`toLines${axis}`]: undefined,
              };
    setUiSettings({ ...uiSettings, coordinateRounding: nextRounding });
}

function readRoundingOffset(axis: "X" | "Y"): number | null {
    const value =
        useUiSettingsStore.getState().uiSettings.coordinateRounding?.[
            `referencePoint${axis}`
        ];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function writeRoundingOffset(axis: "X" | "Y", value: number | null): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        coordinateRounding: {
            ...uiSettings.coordinateRounding,
            [`referencePoint${axis}`]: value === null ? undefined : value,
        },
    });
}

/** Applies local renderer state for main-stored settings so reads and UI update immediately. */
export async function applyLocalMainSettings(
    patch: Readonly<Record<string, unknown>>,
): Promise<void> {
    if (patch.theme === "light" || patch.theme === "dark") {
        if (typeof document !== "undefined") {
            document.documentElement.classList.toggle(
                "dark",
                patch.theme === "dark",
            );
        }
        try {
            localStorage.setItem(THEME_CACHE_KEY, patch.theme);
        } catch {
            // Storage unavailable
        }
    }
    if (typeof patch.language === "string") {
        try {
            await tolgee.changeLanguage(patch.language);
        } catch {
            // Ignore if Tolgee isn't initialized in a unit test
        }
    }
}

/**
 * Writes one or more allowlisted main-process settings through the awaited
 * `settings:setFromAgent` channel, then applies local renderer state.
 */
export async function writeMainSettingsFromAgent(
    patch: Readonly<Record<string, unknown>>,
): Promise<SettingsSetFromAgentResult> {
    if (window.electron?.invoke) {
        const result = (await window.electron.invoke(
            SETTINGS_SET_FROM_AGENT_CHANNEL,
            patch,
        )) as SettingsSetFromAgentResult | undefined;
        if (!result || !result.ok) {
            return (
                result ?? {
                    ok: false,
                    code: "invalid_params",
                    rejectedKeys: Object.keys(patch),
                }
            );
        }
    }
    await applyLocalMainSettings(patch);
    return { ok: true };
}

async function writeSingleMainSetting(
    key: string,
    value: unknown,
): Promise<void> {
    const result = await writeMainSettingsFromAgent({ [key]: value });
    if (!result.ok) {
        throw new Error(`Main refused setting ${key}: ${result.code}`);
    }
}

const roundingStepsSchema = z.union([
    z.literal("lines"),
    z.number().finite().min(0).max(64),
]);

const roundingOffsetSchema = z.number().finite().min(-64).max(64).nullable();

const quarterTurnsSchema = z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
]);

/** The closed list of settings agents can inspect and update. */
export const AGENT_SETTINGS: readonly AgentSettingDefinition[] = [
    // -----------------------------------------------------------------------------------------
    // Field display & venue
    {
        id: "grid_lines",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Show 1-step grid lines on the 2D field.",
        labelKey: "agents.settingNames.grid_lines",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.gridLines,
        write: (value) => patchUiSettings({ gridLines: value as boolean }),
    },
    {
        id: "half_lines",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Show 4-step half lines on the 2D field.",
        labelKey: "agents.settingNames.half_lines",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.halfLines,
        write: (value) => patchUiSettings({ halfLines: value as boolean }),
    },
    {
        id: "marcher_labels",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Performer drill labels on the field: full drill numbers (names), numbers only, or off.",
        labelKey: "agents.settingNames.marcher_labels",
        allowedValues: { kind: "enum", values: MARCHER_LABEL_FORMS },
        schema: z.enum(["names", "numbers", "off"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.marcherLabels ?? "names",
        write: (value) =>
            patchUiSettings({ marcherLabels: value as MarcherLabelForm }),
    },
    {
        id: "marcher_label_size",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Size of performer drill number labels on the field (auto shrinks labels where they would touch).",
        labelKey: "agents.settingNames.marcher_label_size",
        allowedValues: { kind: "enum", values: MARCHER_LABEL_SIZES },
        schema: z.enum(["auto", "small", "normal", "large"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.marcherLabelSize ?? "auto",
        write: (value) =>
            patchUiSettings({ marcherLabelSize: value as MarcherLabelSize }),
    },
    {
        id: "marcher_label_position",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Place performer drill number labels above or beside their dots.",
        labelKey: "agents.settingNames.marcher_label_position",
        allowedValues: { kind: "enum", values: MARCHER_LABEL_POSITIONS },
        schema: z.enum(["above", "beside"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.marcherLabelPosition ??
            "above",
        write: (value) =>
            patchUiSettings({
                marcherLabelPosition: value as "above" | "beside",
            }),
    },
    {
        id: "performer_figures",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Draw performers as dots (off), overhead figures, or figures with dots on top (withDots).",
        labelKey: "agents.settingNames.performer_figures",
        allowedValues: { kind: "enum", values: PERFORMER_FIGURES },
        schema: z.enum(["off", "figures", "withDots"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.performerFigures ?? "off",
        write: (value) =>
            patchUiSettings({ performerFigures: value as PerformerFigures }),
    },
    {
        id: "facing_arrows",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Draw a facing caret in front of each performer's dot on the field.",
        labelKey: "agents.settingNames.facing_arrows",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.facingArrows ?? false,
        write: (value) => patchUiSettings({ facingArrows: value as boolean }),
    },
    {
        id: "equipment_icons",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Who shows equipment icons on the field: nobody (off), performers holding non-default equipment (changed), or everyone.",
        labelKey: "agents.settingNames.equipment_icons",
        allowedValues: { kind: "enum", values: EQUIPMENT_ICONS },
        schema: z.enum(["off", "changed", "everyone"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.equipmentIcons ??
            "changed",
        write: (value) =>
            patchUiSettings({ equipmentIcons: value as EquipmentIcons }),
    },
    {
        id: "equipment_icon_place",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Where equipment icons appear: beside the drill number, replacing the dot, or replacing the label.",
        labelKey: "agents.settingNames.equipment_icon_place",
        allowedValues: { kind: "enum", values: EQUIPMENT_ICON_PLACES },
        schema: z.enum(["beside", "dot", "label"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.equipmentIconPlace ??
            "beside",
        write: (value) =>
            patchUiSettings({
                equipmentIconPlace: value as EquipmentIconPlace,
            }),
    },
    {
        id: "shapes",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "When placed shape outlines and labels show on the field: while selected, always, or off.",
        labelKey: "agents.settingNames.shapes",
        allowedValues: { kind: "enum", values: SHAPE_OUTLINES },
        schema: z.enum(["selected", "always", "off"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.shapes ?? "selected",
        write: (value) => patchUiSettings({ shapes: value as ShapeOutlines }),
    },
    {
        id: "line_order",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "When line order numbers show on the field: while selected, always, or off.",
        labelKey: "agents.settingNames.line_order",
        allowedValues: { kind: "enum", values: SHAPE_OUTLINES },
        schema: z.enum(["selected", "always", "off"]),
        read: () => useUiSettingsStore.getState().uiSettings.lineOrder ?? "off",
        write: (value) =>
            patchUiSettings({ lineOrder: value as ShapeOutlines }),
    },
    {
        id: "next_paths",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Show the next page's paths and dots on the field.",
        labelKey: "agents.settingNames.next_paths",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.nextPaths,
        write: (value) => patchUiSettings({ nextPaths: value as boolean }),
    },
    {
        id: "step_size_warnings",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Highlight paths that exceed the step-size warning threshold.",
        labelKey: "agents.settingNames.step_size_warnings",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.stepSizeWarnings,
        write: (value) =>
            patchUiSettings({ stepSizeWarnings: value as boolean }),
    },
    {
        id: "show_hidden_on_field",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Draw hidden (off-field) performers and props faintly on the field so they can be clicked.",
        labelKey: "agents.settingNames.show_hidden_on_field",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.showHiddenOnField ?? false,
        write: (value) =>
            patchUiSettings({ showHiddenOnField: value as boolean }),
    },
    {
        id: "show_prop_names",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Show prop names on the 2D field.",
        labelKey: "agents.settingNames.show_prop_names",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.showPropNames,
        write: (value) => patchUiSettings({ showPropNames: value as boolean }),
    },
    {
        id: "shape_walks",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Show walks and start rings while editing an open shape on the field.",
        labelKey: "agents.settingNames.shape_walks",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.shapeWalks ?? false,
        write: (value) => patchUiSettings({ shapeWalks: value as boolean }),
    },
    {
        id: "view3d_camera_on_field",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Show the 3D View camera marker on the 2D field while the 3D View is open.",
        labelKey: "agents.settingNames.view3d_camera_on_field",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.view3dCameraOnField ??
            false,
        write: (value) =>
            patchUiSettings({ view3dCameraOnField: value as boolean }),
    },
    {
        id: "field_venue",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "3D venue look shown under the 2D field grid: off (plain field), faint, soft, markings, or full.",
        labelKey: "agents.settingNames.field_venue",
        allowedValues: { kind: "enum", values: FIELD_VENUE_LOOKS },
        schema: z.enum(["off", "faint", "soft", "markings", "full"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.fieldVenue ?? "off",
        write: (value) => {
            const look = value as FieldVenueLook;
            patchUiSettings({
                fieldVenue: look,
                ...(look !== "off" ? { fieldVenueLast: look } : {}),
            });
        },
    },
    {
        id: "field_venue_around",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "How much of the 3D venue renders around the field: field only, turf edge, or stands.",
        labelKey: "agents.settingNames.field_venue_around",
        allowedValues: { kind: "enum", values: FIELD_VENUE_AROUND },
        schema: z.enum(["field", "edge", "stands"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.fieldVenueAround ?? "edge",
        write: (value) =>
            patchUiSettings({ fieldVenueAround: value as FieldVenueAround }),
    },
    {
        id: "field_view_turns",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "2D field rotation in clockwise quarter turns: 0 audience view, 1 side 2 end, 2 performers' view, 3 side 1 end.",
        labelKey: "agents.settingNames.field_view_turns",
        allowedValues: { kind: "enum", values: QUARTER_TURNS },
        schema: quarterTurnsSchema,
        read: () =>
            useUiSettingsStore.getState().uiSettings.fieldViewTurns ?? 0,
        write: (value) =>
            patchUiSettings({ fieldViewTurns: value as QuarterTurns }),
    },
    {
        id: "start_flag_dots",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Who shows start-flag position dots on the field: off, selected, or all.",
        labelKey: "agents.settingNames.start_flag_dots",
        allowedValues: { kind: "enum", values: START_FLAG_LEVEL_ORDER },
        schema: z.enum(["off", "selected", "all"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.startFlagPositions.always
                .dots,
        write: (value) => {
            const { uiSettings, setStartFlagPositions } =
                useUiSettingsStore.getState();
            setStartFlagPositions({
                ...uiSettings.startFlagPositions,
                always: setStartFlagDots(
                    uiSettings.startFlagPositions.always,
                    value as StartFlagLevel,
                ),
            });
        },
    },
    {
        id: "start_flag_paths",
        section: "field_display",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Who shows start-flag paths on the field: off, selected, or all (widening paths also widens start-flag dots).",
        labelKey: "agents.settingNames.start_flag_paths",
        allowedValues: { kind: "enum", values: START_FLAG_LEVEL_ORDER },
        schema: z.enum(["off", "selected", "all"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.startFlagPositions.always
                .paths,
        write: (value) => {
            const { uiSettings, setStartFlagPositions } =
                useUiSettingsStore.getState();
            setStartFlagPositions({
                ...uiSettings.startFlagPositions,
                always: setStartFlagPaths(
                    uiSettings.startFlagPositions.always,
                    value as StartFlagLevel,
                ),
            });
        },
    },

    // -----------------------------------------------------------------------------------------
    // Alignment, axis locks & rounding
    {
        id: "snap",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Snap field drags to half steps, the rounding grid, and guides (resets to on when a show opens).",
        labelKey: "agents.settingNames.snap",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.snap,
        write: (value) =>
            useUiSettingsStore.getState().setSnap(value as boolean),
    },
    {
        id: "lock_x",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Lock performer drags on the X (side-to-side) axis. Turning lock_x on turns lock_y off.",
        labelKey: "agents.settingNames.lock_x",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.lockX,
        write: (value) => patchUiSettings({ lockX: value as boolean }, "lockX"),
    },
    {
        id: "lock_y",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Lock performer drags on the Y (front-to-back) axis. Turning lock_y on turns lock_x off.",
        labelKey: "agents.settingNames.lock_y",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.lockY,
        write: (value) => patchUiSettings({ lockY: value as boolean }, "lockY"),
    },
    {
        id: "round_x_steps",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            'Coordinate rounding on the X axis: a step increment from 0 (off) to 64 (e.g. 0.25, 0.5, 1), or "lines" for yard and half lines.',
        labelKey: "agents.settingNames.round_x_steps",
        allowedValues: {
            kind: "number_or_enum",
            min: 0,
            max: 64,
            values: ["lines"],
        },
        schema: roundingStepsSchema,
        read: () => readRoundingSteps("X"),
        write: (value) => writeRoundingSteps("X", value as number | "lines"),
    },
    {
        id: "round_y_steps",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            'Coordinate rounding on the Y axis: a step increment from 0 (off) to 64 (e.g. 0.25, 0.5, 1), or "lines" for sidelines, hashes and half lines.',
        labelKey: "agents.settingNames.round_y_steps",
        allowedValues: {
            kind: "number_or_enum",
            min: 0,
            max: 64,
            values: ["lines"],
        },
        schema: roundingStepsSchema,
        read: () => readRoundingSteps("Y"),
        write: (value) => writeRoundingSteps("Y", value as number | "lines"),
    },
    {
        id: "round_x_offset",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Reference offset in steps from center-front for X coordinate rounding, or null for no offset.",
        labelKey: "agents.settingNames.round_x_offset",
        allowedValues: { kind: "number", min: -64, max: 64, nullable: true },
        schema: roundingOffsetSchema,
        read: () => readRoundingOffset("X"),
        write: (value) => writeRoundingOffset("X", value as number | null),
    },
    {
        id: "round_y_offset",
        section: "alignment",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Reference offset in steps from center-front for Y coordinate rounding, or null for no offset.",
        labelKey: "agents.settingNames.round_y_offset",
        allowedValues: { kind: "number", min: -64, max: 64, nullable: true },
        schema: roundingOffsetSchema,
        read: () => readRoundingOffset("Y"),
        write: (value) => writeRoundingOffset("Y", value as number | null),
    },

    // -----------------------------------------------------------------------------------------
    // Timeline & recording
    {
        id: "timeline_waveform_style",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "How the timeline draws the audio waveform: simplified bars, precise per-beat bars, or hidden.",
        labelKey: "agents.settingNames.timeline_waveform_style",
        allowedValues: { kind: "enum", values: WAVEFORM_STYLES },
        schema: z.enum(["simplified", "precise", "hidden"]),
        read: () =>
            useUiSettingsStore.getState().uiSettings.timelineWaveformStyle,
        write: (value) =>
            patchUiSettings({
                timelineWaveformStyle: value as WaveformStyle,
            }),
    },
    {
        id: "timeline_compact",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Draw the timeline as a compact strip.",
        labelKey: "agents.settingNames.timeline_compact",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.timelineCompact,
        write: (value) =>
            useUiSettingsStore.getState().setTimelineCompact(value as boolean),
    },
    {
        id: "timeline_lane_moves",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Show or hide the Moves lane on the timeline (applies in Expert mode).",
        labelKey: "agents.settingNames.timeline_lane_moves",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.timelineLanes.moves !==
            false,
        write: (value) => setLaneShown("moves", value as boolean),
    },
    {
        id: "timeline_lane_equipment",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Equipment cue lane visibility on the timeline: show, hide, or auto (shown when equipment cues exist).",
        labelKey: "agents.settingNames.timeline_lane_equipment",
        allowedValues: { kind: "enum", values: CUE_LANE_MODES },
        schema: z.enum(["auto", "show", "hide"]),
        read: () => readCueLaneMode("equipment"),
        write: (value) => writeCueLaneMode("equipment", value as CueLaneMode),
    },
    {
        id: "timeline_lane_position",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Position cue lane visibility on the timeline: show, hide, or auto (shown when position cues exist).",
        labelKey: "agents.settingNames.timeline_lane_position",
        allowedValues: { kind: "enum", values: CUE_LANE_MODES },
        schema: z.enum(["auto", "show", "hide"]),
        read: () => readCueLaneMode("position"),
        write: (value) => writeCueLaneMode("position", value as CueLaneMode),
    },
    {
        id: "timeline_lane_lower_body",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Lower body cue lane visibility on the timeline: show, hide, or auto (shown when lower body cues exist).",
        labelKey: "agents.settingNames.timeline_lane_lower_body",
        allowedValues: { kind: "enum", values: CUE_LANE_MODES },
        schema: z.enum(["auto", "show", "hide"]),
        read: () => readCueLaneMode("posture"),
        write: (value) => writeCueLaneMode("posture", value as CueLaneMode),
    },
    {
        id: "timeline_lane_facing",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Facing cue lane visibility on the timeline: show, hide, or auto (shown when facing cues exist).",
        labelKey: "agents.settingNames.timeline_lane_facing",
        allowedValues: { kind: "enum", values: CUE_LANE_MODES },
        schema: z.enum(["auto", "show", "hide"]),
        read: () => readCueLaneMode("facing"),
        write: (value) => writeCueLaneMode("facing", value as CueLaneMode),
    },
    {
        id: "timeline_lane_visible",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Visibility cue lane on the timeline: show, hide, or auto (shown when visibility cues exist).",
        labelKey: "agents.settingNames.timeline_lane_visible",
        allowedValues: { kind: "enum", values: CUE_LANE_MODES },
        schema: z.enum(["auto", "show", "hide"]),
        read: () => readCueLaneMode("visible"),
        write: (value) => writeCueLaneMode("visible", value as CueLaneMode),
    },
    {
        id: "record_count_in_amount",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Number of counts or measures in the Record mode count-in (0 disables count-in, max 16).",
        labelKey: "agents.settingNames.record_count_in_amount",
        allowedValues: {
            kind: "number",
            min: 0,
            max: COUNT_IN_MAX,
            integer: true,
        },
        schema: z.number().int().min(0).max(COUNT_IN_MAX),
        read: () => storedCountIn().amount,
        write: (value) =>
            setRecordCountIn({
                ...storedCountIn(),
                amount: value as number,
            }),
    },
    {
        id: "record_count_in_unit",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Unit for Record mode's count-in: counts or measures.",
        labelKey: "agents.settingNames.record_count_in_unit",
        allowedValues: { kind: "enum", values: COUNT_IN_UNITS },
        schema: z.enum(["counts", "measures"]),
        read: () => storedCountIn().unit,
        write: (value) =>
            setRecordCountIn({
                ...storedCountIn(),
                unit: value as CountInUnit,
            }),
    },
    {
        id: "record_smooth",
        section: "timeline",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Save recorded paths smoothed at steady speed (true) or exact as dragged (false).",
        labelKey: "agents.settingNames.record_smooth",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.recordSmooth !== false,
        write: (value) => patchUiSettings({ recordSmooth: value as boolean }),
    },

    // -----------------------------------------------------------------------------------------
    // Playback & metronome (refused while playing)
    {
        id: "audio_volume",
        section: "playback",
        storage: "ui_settings",
        affectsPlayback: true,
        description: "Timeline music playback volume percentage (0 to 100).",
        labelKey: "agents.settingNames.audio_volume",
        allowedValues: { kind: "number", min: 0, max: 100 },
        schema: z.number().finite().min(0).max(100),
        read: () => useUiSettingsStore.getState().uiSettings.audioVolume,
        write: (value) =>
            patchUiSettings({
                audioVolume: Math.min(100, Math.max(0, value as number)),
            }),
    },
    {
        id: "audio_muted",
        section: "playback",
        storage: "ui_settings",
        affectsPlayback: true,
        description: "Mute all app playback audio.",
        labelKey: "agents.settingNames.audio_muted",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useUiSettingsStore.getState().uiSettings.audioMuted,
        write: (value) => patchUiSettings({ audioMuted: value as boolean }),
    },
    {
        id: "playback_speed",
        section: "playback",
        storage: "playback_speed",
        affectsPlayback: true,
        description:
            "Playback speed multiplier (0.1 to 8; 1 is normal speed, session-only).",
        labelKey: "agents.settingNames.playback_speed",
        allowedValues: {
            kind: "number",
            min: MIN_PLAYBACK_SPEED,
            max: MAX_PLAYBACK_SPEED,
        },
        schema: z
            .number()
            .finite()
            .min(MIN_PLAYBACK_SPEED)
            .max(MAX_PLAYBACK_SPEED),
        read: () => usePlaybackSpeedStore.getState().speed,
        write: (value) =>
            usePlaybackSpeedStore.getState().setSpeed(value as number),
    },
    {
        id: "metronome_enabled",
        section: "playback",
        storage: "metronome",
        affectsPlayback: true,
        description: "Turn the playback metronome on or off.",
        labelKey: "agents.settingNames.metronome_enabled",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useMetronomeStore.getState().isMetronomeOn,
        write: (value) =>
            useMetronomeStore.getState().setMetronomeOn(value as boolean),
    },
    {
        id: "metronome_volume",
        section: "playback",
        storage: "metronome",
        affectsPlayback: true,
        description: "Metronome click volume percentage (0 to 100).",
        labelKey: "agents.settingNames.metronome_volume",
        allowedValues: { kind: "number", min: 0, max: 100 },
        schema: z.number().finite().min(0).max(100),
        read: () => useMetronomeStore.getState().volume,
        write: (value) =>
            useMetronomeStore.getState().setVolume(value as number),
    },
    {
        id: "metronome_accent_first_beat",
        section: "playback",
        storage: "metronome",
        affectsPlayback: true,
        description: "Accent the first beat of each measure in the metronome.",
        labelKey: "agents.settingNames.metronome_accent_first_beat",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useMetronomeStore.getState().accentFirstBeat,
        write: (value) =>
            useMetronomeStore.getState().setAccentFirstBeat(value as boolean),
    },
    {
        id: "metronome_first_beat_only",
        section: "playback",
        storage: "metronome",
        affectsPlayback: true,
        description:
            "Click only on the first beat of each measure in the metronome.",
        labelKey: "agents.settingNames.metronome_first_beat_only",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () => useMetronomeStore.getState().firstBeatOnly,
        write: (value) =>
            useMetronomeStore.getState().setFirstBeatOnly(value as boolean),
    },
    {
        id: "metronome_beat_style",
        section: "playback",
        storage: "metronome",
        affectsPlayback: true,
        description: "Metronome click sound style: default, sharp, or smooth.",
        labelKey: "agents.settingNames.metronome_beat_style",
        allowedValues: { kind: "enum", values: BEAT_STYLE_IDS },
        schema: z.enum(["default", "sharp", "smooth"]),
        read: () => useMetronomeStore.getState().beatStyle,
        write: (value) =>
            useMetronomeStore.getState().setBeatStyle(value as BeatStyleId),
    },

    // -----------------------------------------------------------------------------------------
    // Mouse, trackpad & input mode
    {
        id: "trackpad_mode",
        section: "input",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Enable trackpad navigation mode (two-finger scroll pans, pinch zooms).",
        labelKey: "agents.settingNames.trackpad_mode",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.mouseSettings.trackpadMode,
        write: (value) => {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({
                ...uiSettings,
                mouseSettings: {
                    ...uiSettings.mouseSettings,
                    trackpadMode: value as boolean,
                },
            });
        },
    },
    {
        id: "trackpad_pan_sensitivity",
        section: "input",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Trackpad pan sensitivity multiplier (0.1 to 3.0).",
        labelKey: "agents.settingNames.trackpad_pan_sensitivity",
        allowedValues: { kind: "number", min: 0.1, max: 3.0 },
        schema: z.number().finite().min(0.1).max(3.0),
        read: () =>
            useUiSettingsStore.getState().uiSettings.mouseSettings
                .trackpadPanSensitivity,
        write: (value) => {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({
                ...uiSettings,
                mouseSettings: {
                    ...uiSettings.mouseSettings,
                    trackpadPanSensitivity: value as number,
                },
            });
        },
    },
    {
        id: "zoom_sensitivity",
        section: "input",
        storage: "ui_settings",
        affectsPlayback: false,
        description: "Canvas zoom sensitivity multiplier (0.5 to 4.0).",
        labelKey: "agents.settingNames.zoom_sensitivity",
        allowedValues: { kind: "number", min: 0.5, max: 4.0 },
        schema: z.number().finite().min(0.5).max(4.0),
        read: () =>
            useUiSettingsStore.getState().uiSettings.mouseSettings
                .zoomSensitivity,
        write: (value) => {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({
                ...uiSettings,
                mouseSettings: {
                    ...uiSettings.mouseSettings,
                    zoomSensitivity: value as number,
                },
            });
        },
    },
    {
        id: "input_mode",
        section: "input",
        storage: "input_mode",
        affectsPlayback: false,
        description:
            "Interface layout preference: auto (follows device), touch (finger-sized controls), or mouse.",
        labelKey: "agents.settingNames.input_mode",
        allowedValues: { kind: "enum", values: INPUT_MODES },
        schema: z.enum(["auto", "touch", "mouse"]),
        read: () => useInputModeStore.getState().preference,
        write: (value) =>
            useInputModeStore
                .getState()
                .setPreference(value as InputModePreference),
    },

    // -----------------------------------------------------------------------------------------
    // App appearance & general desktop settings
    {
        id: "theme",
        section: "app",
        storage: "main",
        mainKey: "theme",
        affectsPlayback: false,
        description: "App color theme: light or dark.",
        labelKey: "agents.settingNames.theme",
        allowedValues: { kind: "enum", values: THEMES },
        schema: z.enum(["light", "dark"]),
        read: async (): Promise<AppTheme> => {
            if (window.electron?.getTheme) {
                const stored = await window.electron.getTheme();
                if (stored === "light" || stored === "dark") return stored;
            }
            if (
                typeof document !== "undefined" &&
                document.documentElement.classList.contains("dark")
            )
                return "dark";
            return "light";
        },
        write: async (value) => writeSingleMainSetting("theme", value),
    },
    {
        id: "language",
        section: "app",
        storage: "main",
        mainKey: "language",
        affectsPlayback: false,
        description: "App display language code.",
        labelKey: "agents.settingNames.language",
        allowedValues: { kind: "enum", values: LANGUAGE_CODES },
        schema: z.enum(LANGUAGE_CODES),
        read: async (): Promise<string> => {
            if (window.electron?.getLanguage) {
                const stored = await window.electron.getLanguage();
                if (
                    typeof stored === "string" &&
                    LANGUAGE_CODES.includes(stored)
                )
                    return stored;
            }
            return tolgee.getLanguage() || "en";
        },
        write: async (value) => writeSingleMainSetting("language", value),
    },
    {
        id: "show_full_database_path",
        section: "app",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Show the full file path of the open show in the title bar.",
        labelKey: "agents.settingNames.show_full_database_path",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.showFullDatabasePath,
        write: (value) =>
            patchUiSettings({ showFullDatabasePath: value as boolean }),
    },
    {
        id: "field_performance_mode",
        section: "app",
        storage: "ui_settings",
        affectsPlayback: false,
        description:
            "Always draw the 2D field in low-quality performance mode.",
        labelKey: "agents.settingNames.field_performance_mode",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: () =>
            useUiSettingsStore.getState().uiSettings.fieldPerformanceMode,
        write: (value) =>
            patchUiSettings({ fieldPerformanceMode: value as boolean }),
    },
    {
        id: "view3d_auto_open",
        section: "app",
        storage: "main",
        mainKey: VIEW3D_AUTO_OPEN_SETTING,
        affectsPlayback: false,
        description:
            "Automatically open the 3D View window whenever a show opens.",
        labelKey: "agents.settingNames.view3d_auto_open",
        allowedValues: { kind: "boolean" },
        schema: z.boolean(),
        read: async (): Promise<boolean> => {
            if (window.electron?.invoke) {
                const stored = await window.electron.invoke(
                    "settings:get",
                    VIEW3D_AUTO_OPEN_SETTING,
                );
                return stored !== false;
            }
            return true;
        },
        write: async (value) =>
            writeSingleMainSetting(VIEW3D_AUTO_OPEN_SETTING, value),
    },
];

const AGENT_SETTINGS_BY_ID: ReadonlyMap<string, AgentSettingDefinition> =
    new Map(AGENT_SETTINGS.map((def) => [def.id, def]));

/** Looks up an allowed agent setting by id (Map-backed, safe from prototype keys). */
export function getAgentSetting(
    id: string,
): AgentSettingDefinition | undefined {
    return AGENT_SETTINGS_BY_ID.get(id);
}
