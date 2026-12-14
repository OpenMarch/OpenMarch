import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import type { AgentRefusal } from "@/commands/result";
import { refuse } from "@/commands/runCommand";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    AGENT_SETTINGS,
    AGENT_SETTING_SECTIONS,
    PROTECTED_SETTING_NAMES,
    getAgentSetting,
    writeMainSettingsFromAgent,
    type AgentSettingDefinition,
    type AgentSettingValue,
    type AllowedValuesDescriptor,
} from "@/settings/agentSettingsRegistry";
import type { StartFlagLevels } from "@/timeline/startFlagLevels";
import { agentRefusal } from "../agentResults";
import { recordAgentRevertEntry } from "../agentRevertStore";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    showSchema,
    toolRefusalSchema,
    type AgentToolContext,
    type AgentToolOutput,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `list_settings` and `set_settings` agent tools: read and update app and view preferences through
 * the closed `AGENT_SETTINGS` registry. Makes no undo step; every changed setting is logged in the
 * Revert drawer on `AgentIndicator` so the person can reverse it in one click. Refused while
 * playing whenever any requested setting affects playback.
 */

const settingValueSchema = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
]);

const allowedValuesSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("boolean") }).strict(),
    z
        .object({
            kind: z.literal("enum"),
            values: z.array(z.union([z.string(), z.number()])),
        })
        .strict(),
    z
        .object({
            kind: z.literal("number"),
            min: z.number(),
            max: z.number(),
            integer: z.boolean().optional(),
            nullable: z.boolean().optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("number_or_enum"),
            min: z.number(),
            max: z.number(),
            values: z.array(z.string()),
        })
        .strict(),
]);

// ---------------------------------------------------------------------------------------------
// list_settings

const listSettingsParams = z
    .object({
        section: z
            .enum(AGENT_SETTING_SECTIONS)
            .optional()
            .describe(
                "Optional section to filter by. Leave out to list every setting agents can change.",
            ),
    })
    .strict();

const settingEntrySchema = z
    .object({
        id: z.string(),
        section: z.enum(AGENT_SETTING_SECTIONS),
        value: settingValueSchema,
        allowed_values: allowedValuesSchema,
        description: z.string(),
        affects_playback: z.boolean(),
    })
    .strict();

const listSettingsOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema.optional(),
            settings: z.array(settingEntrySchema),
        })
        .strict(),
    toolRefusalSchema,
]);

function listSettingsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_settings",
            titleKey: "agents.tools.listSettings.title",
            descriptionKey: "agents.tools.listSettings.description",
            input: jsonSchemaOf(listSettingsParams, "input"),
            output: listSettingsOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: listSettingsOutput,
        takesShow: false,
        worksWithoutShow: true,
        run: async (args) => {
            const parsed = checkAgentParams(listSettingsParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const defs = parsed.data.section
                ? AGENT_SETTINGS.filter(
                      (def) => def.section === parsed.data.section,
                  )
                : AGENT_SETTINGS;
            const settings = await Promise.all(
                defs.map(async (def) => ({
                    id: def.id,
                    section: def.section,
                    value: await def.read(),
                    allowed_values: def.allowedValues,
                    description: def.description,
                    affects_playback: def.affectsPlayback,
                })),
            );
            return {
                result: {
                    ok: true,
                    summary: tolgee.t("agents.tools.listSettings.summary", {
                        count: settings.length,
                    }),
                    settings,
                },
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// set_settings

const settingsPatchShape: Record<string, z.ZodType> = Object.fromEntries(
    AGENT_SETTINGS.map((def) => [def.id, def.schema.optional()]),
);

const setSettingsParams = z
    .object({
        settings: z
            .object(settingsPatchShape)
            .strict()
            .describe(
                "Map of setting ids to their new values. Call `list_settings` to inspect available ids and allowed values.",
            ),
    })
    .strict();

const setSettingsEnvelopeParams = z
    .object({
        settings: z.record(z.string(), z.unknown()),
    })
    .strict();

const setSettingsOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema.optional(),
            previous: z.record(z.string(), settingValueSchema),
            current: z.record(z.string(), settingValueSchema),
            changed: z.array(z.string()),
        })
        .strict(),
    toolRefusalSchema,
]);

interface ValidatedSettingUpdate {
    readonly def: AgentSettingDefinition;
    readonly value: AgentSettingValue;
}

/** What a setting takes, in a few English words, for `refusal.expected`. */
function expectedForAllowedValues(allowed: AllowedValuesDescriptor): string {
    switch (allowed.kind) {
        case "boolean":
            return "a boolean";
        case "enum":
            return `one of ${allowed.values.map((v) => JSON.stringify(v)).join(", ")}`;
        case "number": {
            const kind = allowed.integer ? "an integer" : "a number";
            const range = `${kind} from ${allowed.min} to ${allowed.max}`;
            return allowed.nullable ? `${range}, or null` : range;
        }
        case "number_or_enum":
            return `a number from ${allowed.min} to ${allowed.max} or one of ${allowed.values.map((v) => JSON.stringify(v)).join(", ")}`;
    }
}

function invalidSettingKeyRefusal(key: string): AgentRefusal {
    const protectedKey = PROTECTED_SETTING_NAMES.has(key);
    return agentRefusal(
        refuse(
            "invalid_params",
            tolgee.t(
                protectedKey
                    ? "agents.refusals.settingProtected"
                    : "agents.refusals.unknownSetting",
            ),
            {
                param: `settings.${key}`,
                expected: protectedKey
                    ? "an allowed setting id from list_settings"
                    : "a setting id from list_settings",
            },
        ),
    );
}

/**
 * Validates `args` before any write runs via `checkAgentParams`, giving specific refusal reasons
 * and `expected` hints for protected keys, unknown keys, empty patches, invalid values and
 * mutually exclusive axis locks.
 */
function validateSetSettingsArgs(
    args: Record<string, unknown>,
):
    | { readonly entries: readonly ValidatedSettingUpdate[] }
    | { readonly refusal: AgentRefusal } {
    const envelope = checkAgentParams(setSettingsEnvelopeParams, args);
    if ("refusal" in envelope) return { refusal: envelope.refusal };

    const keys = Object.keys(envelope.data.settings);
    if (keys.length === 0) {
        return {
            refusal: agentRefusal(
                refuse(
                    "invalid_params",
                    tolgee.t("agents.refusals.settingsEmpty"),
                    {
                        param: "settings",
                        expected: "at least one setting id from list_settings",
                    },
                ),
            ),
        };
    }

    const unknownKey = keys.find((key) => !getAgentSetting(key));
    if (unknownKey !== undefined)
        return { refusal: invalidSettingKeyRefusal(unknownKey) };

    const parsed = checkAgentParams(setSettingsParams, args);
    if ("refusal" in parsed) {
        const param = parsed.refusal.param;
        const settingKey = param?.startsWith("settings.")
            ? param.slice("settings.".length)
            : undefined;
        const def = settingKey ? getAgentSetting(settingKey) : undefined;
        return {
            refusal: def
                ? {
                      ...parsed.refusal,
                      expected: expectedForAllowedValues(def.allowedValues),
                  }
                : parsed.refusal,
        };
    }

    if (
        parsed.data.settings.lock_x === true &&
        parsed.data.settings.lock_y === true
    ) {
        return {
            refusal: agentRefusal(
                refuse(
                    "invalid_params",
                    tolgee.t("agents.refusals.conflictingLocks"),
                    {
                        param: "settings",
                        expected:
                            "at most one of lock_x and lock_y set to true",
                    },
                ),
            ),
        };
    }

    return {
        entries: keys.map((key) => ({
            def: getAgentSetting(key)!,
            value: parsed.data.settings[key] as AgentSettingValue,
        })),
    };
}

function buildRevertAction({
    def,
    prev,
    now,
    requestedIds,
    prevStart,
    prevLock,
}: {
    def: AgentSettingDefinition;
    prev: AgentSettingValue;
    now: AgentSettingValue;
    requestedIds: ReadonlySet<string>;
    prevStart: StartFlagLevels;
    prevLock: { readonly lockX: boolean; readonly lockY: boolean };
}): () => Promise<void> {
    const restoreWholeStartFlag =
        (def.id === "start_flag_dots" &&
            !requestedIds.has("start_flag_paths")) ||
        (def.id === "start_flag_paths" && !requestedIds.has("start_flag_dots"));
    const restoreLocks =
        (def.id === "lock_x" && now === true && prevLock.lockY) ||
        (def.id === "lock_y" && now === true && prevLock.lockX);
    return async () => {
        if (restoreWholeStartFlag) {
            const { uiSettings, setStartFlagPositions } =
                useUiSettingsStore.getState();
            setStartFlagPositions({
                ...uiSettings.startFlagPositions,
                always: prevStart,
            });
            return;
        }
        if (restoreLocks) {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({
                ...uiSettings,
                lockX: prevLock.lockX,
                lockY: prevLock.lockY,
            });
            return;
        }
        await def.write(prev);
    };
}

function sortLocalUpdates(
    entries: readonly ValidatedSettingUpdate[],
): ValidatedSettingUpdate[] {
    return entries
        .filter((entry) => entry.def.storage !== "main")
        .sort((a, b) => {
            if (
                a.def.id === "start_flag_dots" &&
                b.def.id === "start_flag_paths"
            )
                return -1;
            if (
                a.def.id === "start_flag_paths" &&
                b.def.id === "start_flag_dots"
            )
                return 1;
            return 0;
        });
}

async function recordChangedSettings({
    previousEntries,
    agent,
    prevStart,
    prevLock,
}: {
    previousEntries: readonly (ValidatedSettingUpdate & {
        readonly previous: AgentSettingValue;
    })[];
    agent: string;
    prevStart: StartFlagLevels;
    prevLock: { readonly lockX: boolean; readonly lockY: boolean };
}) {
    const previous: Record<string, AgentSettingValue> = {};
    const current: Record<string, AgentSettingValue> = {};
    const changed: string[] = [];
    const madeAt = Date.now();
    const requestedIds = new Set(previousEntries.map((e) => e.def.id));

    for (const { def, previous: prev } of previousEntries) {
        const now = await def.read();
        previous[def.id] = prev;
        current[def.id] = now;
        if (now !== prev) {
            changed.push(def.id);
            recordAgentRevertEntry({
                category: "setting",
                agent,
                madeAt,
                labelKey: def.labelKey,
                fromValue: prev,
                toValue: now,
                revert: buildRevertAction({
                    def,
                    prev,
                    now,
                    requestedIds,
                    prevStart,
                    prevLock,
                }),
            });
        }
    }
    return { previous, current, changed };
}

async function runSetSettings(
    args: Record<string, unknown>,
    { agent, signal }: AgentToolContext,
): Promise<AgentToolOutput> {
    const validated = validateSetSettingsArgs(args);
    if ("refusal" in validated) return { result: validated.refusal };
    const { entries } = validated;

    if (getIsPlaying() && entries.some((entry) => entry.def.affectsPlayback))
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
        };
    if (signal.aborted)
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };

    const previousEntries = await Promise.all(
        entries.map(async (entry) => ({
            ...entry,
            previous: await entry.def.read(),
        })),
    );
    const prevStart =
        useUiSettingsStore.getState().uiSettings.startFlagPositions.always;
    const prevLock = {
        lockX: useUiSettingsStore.getState().uiSettings.lockX,
        lockY: useUiSettingsStore.getState().uiSettings.lockY,
    };

    const mainPatch: Record<string, AgentSettingValue> = {};
    for (const { def, value } of previousEntries) {
        if (def.storage === "main" && def.mainKey)
            mainPatch[def.mainKey] = value;
    }
    if (Object.keys(mainPatch).length > 0) {
        const mainResult = await writeMainSettingsFromAgent(mainPatch);
        if (!mainResult.ok) {
            return {
                result: agentRefusal(
                    refuse(
                        "invalid_params",
                        tolgee.t("agents.refusals.settingProtected"),
                        {
                            param: "settings",
                            expected:
                                "an allowed setting id from list_settings",
                        },
                    ),
                ),
            };
        }
    }

    for (const { def, value } of sortLocalUpdates(previousEntries))
        await def.write(value);

    const { previous, current, changed } = await recordChangedSettings({
        previousEntries,
        agent,
        prevStart,
        prevLock,
    });

    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.setSettings.summary", {
                count: changed.length,
            }),
            previous,
            current,
            changed,
        },
    };
}

function setSettingsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "set_settings",
            titleKey: "agents.tools.setSettings.title",
            descriptionKey: "agents.tools.setSettings.description",
            input: jsonSchemaOf(setSettingsParams, "input"),
            output: setSettingsOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: setSettingsOutput,
        takesShow: false,
        worksWithoutShow: true,
        run: runSetSettings,
    };
}

/** The settings tools (`list_settings`, `set_settings`), in the order agents see them. */
export function settingsTools(): AgentToolSpec[] {
    return [listSettingsTool(), setSettingsTool()];
}
