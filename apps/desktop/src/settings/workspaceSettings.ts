import * as z from "zod";
import { MIN_TEMPO_BPM } from "@/global/classes/Beat";
import { performerDefaultsSchema } from "@/view3d/core/performerDefaults";

/** One or two capital letters, as page names use them */
export const FIRST_PAGE_LETTER = /^[A-Z]{1,2}$/;

export const workspaceSettingsSchema = z.object({
    defaultBeatsPerMeasure: z.int().positive().default(4),
    defaultTempo: z.float64().min(MIN_TEMPO_BPM).default(120),
    defaultNewPageCounts: z.int().positive().default(16),
    audioOffsetSeconds: z.float64().default(0),
    pageNumberOffset: z.int().default(0),
    /**
     * The first page's letter, after `pageNumberOffset`, for a show that opens on a lettered page
     * (43A; ADR 0027). Unset for none. A value that isn't letters reads as unset rather than
     * failing every setting.
     */
    firstPageLetter: z
        .string()
        .regex(FIRST_PAGE_LETTER)
        .optional()
        .catch(undefined),
    measurementOffset: z.int().default(1),
    projectName: z.string().optional(),
    designer: z.string().optional(),
    client: z.string().optional(),
    activity: z.string().optional(),

    // Mobile export settings
    otmProductionId: z.preprocess(
        (v) => (v === "" || v === undefined ? undefined : v),
        z.optional(z.coerce.number().int().positive()),
    ),

    /**
     * When the file was converted to timelines, or created as a timeline file (ISO time; P9.3,
     * ADR 0012 §6). Written by the main process; kept here so saving the settings keeps it. The
     * conversion worker's host reads it to tell whether a conversion committed.
     */
    timelineConvertedAt: z.string().optional(),

    /**
     * How the 3D View's marchers move wherever no cue says otherwise (ADR 0004 D-4, amended
     * 2026-11-11): step-off foot, what the dot marks, direction changes, and what a holding
     * marcher does while others move. Unset fields take `BUILT_IN_PERFORMER_DEFAULTS`.
     */
    performerDefaults: performerDefaultsSchema.optional(),
});

export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>;

/**
 * Default workspace settings
 */
export const defaultWorkspaceSettings: WorkspaceSettings = {
    defaultBeatsPerMeasure: 4,
    defaultTempo: 120,
    defaultNewPageCounts: 16,
    audioOffsetSeconds: 0,
    pageNumberOffset: 0,
    firstPageLetter: undefined,
    measurementOffset: 1,
    projectName: undefined,
    designer: undefined,
    client: undefined,
    activity: undefined,
    otmProductionId: undefined,
};

/**
 * Parses workspace settings from JSON string
 */
export function parseWorkspaceSettings(jsonData: string): WorkspaceSettings {
    try {
        const parsed = JSON.parse(jsonData);
        return workspaceSettingsSchema.parse(parsed);
    } catch (error) {
        console.warn(
            "Failed to parse workspace settings, using defaults:",
            error,
        );
        return defaultWorkspaceSettings;
    }
}

/**
 * Serializes workspace settings to JSON string
 */
export function serializeWorkspaceSettings(
    settings: WorkspaceSettings,
): string {
    return JSON.stringify(settings);
}
