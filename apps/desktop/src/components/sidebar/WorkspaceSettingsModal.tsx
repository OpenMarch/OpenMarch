import React, { useState, useCallback } from "react";
import {
    tempoSettingsKey,
    useAudioOffsetSeconds,
    writeAudioOffset,
} from "@/tempo/audioOffset";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    workspaceSettingsQueryOptions,
    updateWorkspaceSettingsMutationOptions,
} from "@/hooks/queries/useWorkspaceSettings";
import { MIN_TEMPO_BPM } from "@/global/classes/Beat";
import {
    WorkspaceSettings,
    defaultWorkspaceSettings,
} from "@/settings/workspaceSettings";
import { Button, Input, UnitInput } from "@openmarch/ui";
import { PerformerDefaultsFields } from "./PerformerDefaultsFields";
import * as Form from "@radix-ui/react-form";
import { SidebarModalLauncher } from "./SidebarModal";
import FormField from "../ui/FormField";
import { XIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { conToastError } from "@/utilities/utils";

const inputClassname = clsx("col-span-6 self-center");

/** The text fields that describe the show (shown on the 3D View's video boards). */
const SHOW_INFO_FIELDS = ["projectName", "designer", "client"] as const;
type ShowInfoField = (typeof SHOW_INFO_FIELDS)[number];

const blurOnEnterFunc = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
        e.currentTarget.blur();
    }
};

/**
 * Workspace Settings Modal Component
 */
export default function WorkspaceSettingsModal({
    label = <SlidersHorizontalIcon size={24} />,
    buttonClassName,
}: {
    label?: string | React.ReactNode;
    buttonClassName?: string;
}) {
    const { t } = useTranslate();
    return (
        <SidebarModalLauncher
            name={t("sidebar.settings")}
            contents={<WorkspaceSettingsModalContents />}
            newContentId="workspace-settings"
            buttonLabel={label}
            className={buttonClassName}
            action="sidebarShowSettings"
        />
    );
}

function WorkspaceSettingsModalContents() {
    const { toggleOpen } = useSidebarModalStore();
    const queryClient = useQueryClient();
    const effectiveOffset = useAudioOffsetSeconds();
    const { t } = useTranslate();
    const { data: settings, isLoading } = useQuery(
        workspaceSettingsQueryOptions(),
    );
    const { mutateAsync: updateSettings, isPending } = useMutation(
        updateWorkspaceSettingsMutationOptions(queryClient),
    );

    const [localSettings, setLocalSettings] =
        useState<WorkspaceSettings | null>(null);
    // Tempo mode: the music offset is the show's (tempo_settings, with undo), not a workspace
    // setting. The field starts from the offset in effect and Save writes it to the show only
    // when it was changed (tempo/audioOffset.ts).
    const [localOffset, setLocalOffset] = useState<number>(effectiveOffset);
    const [inputValues, setInputValues] = useState<{
        defaultTempo: string;
        defaultBeatsPerMeasure: string;
        defaultNewPageCounts: string;
        audioOffsetSeconds: string;
        pageNumberOffset: string;
        measurementOffset: string;
    }>({
        defaultTempo: "",
        defaultBeatsPerMeasure: "",
        defaultNewPageCounts: "",
        audioOffsetSeconds: "",
        pageNumberOffset: "",
        measurementOffset: "",
    });

    const blurOnEnter = useCallback(blurOnEnterFunc, []);

    // Update local state when settings change
    React.useEffect(() => {
        if (settings) {
            setLocalSettings(settings);
            setLocalOffset(effectiveOffset);
            setInputValues({
                defaultTempo: settings.defaultTempo.toString(),
                defaultBeatsPerMeasure:
                    settings.defaultBeatsPerMeasure.toString(),
                defaultNewPageCounts: settings.defaultNewPageCounts.toString(),
                audioOffsetSeconds: effectiveOffset.toString(),
                pageNumberOffset: settings.pageNumberOffset.toString(),
                measurementOffset: settings.measurementOffset.toString(),
            });
        }
    }, [settings, effectiveOffset]);

    const handleFieldChange = useCallback(
        (field: keyof WorkspaceSettings, value: number) => {
            if (field === "audioOffsetSeconds") {
                setLocalOffset(value);
                return;
            }
            if (!localSettings) return;

            setLocalSettings({
                ...localSettings,
                [field]: value,
            });
        },
        [localSettings],
    );

    const handleTextChange = useCallback(
        (field: ShowInfoField, value: string) => {
            if (!localSettings) return;
            // Blank means unset, so the 3D View falls back (to the file name for the show name)
            setLocalSettings({
                ...localSettings,
                [field]: value.trim() === "" ? undefined : value,
            });
        },
        [localSettings],
    );

    const settingsChanged =
        !!localSettings &&
        JSON.stringify(localSettings) !== JSON.stringify(settings);
    const offsetChanged = localOffset !== effectiveOffset;

    const handleSave = useCallback(async () => {
        if (!localSettings) return;
        try {
            await Promise.all([
                settingsChanged ? updateSettings(localSettings) : null,
                // One undo step in the show; the workspace setting stays as it is (the fallback
                // for a show that never set its own offset)
                offsetChanged
                    ? writeAudioOffset(localOffset).then(() =>
                          queryClient.invalidateQueries({
                              queryKey: tempoSettingsKey,
                          }),
                      )
                    : null,
            ]);
        } catch (error) {
            // A failed settings write was already reported by its mutation
            if (offsetChanged)
                conToastError(t("workspaceSettings.updateFailed"), error);
            return;
        }
        toggleOpen();
    }, [
        localSettings,
        settingsChanged,
        offsetChanged,
        localOffset,
        updateSettings,
        t,
        toggleOpen,
        queryClient,
    ]);

    const handleReset = useCallback(() => {
        // The workspace's own offset (the fallback) is left alone; the show's offset goes back to
        // the default as an undo step of its own
        const reset = {
            ...defaultWorkspaceSettings,
            // The show's name and credits describe it; they aren't defaults to reset
            projectName: settings?.projectName,
            designer: settings?.designer,
            client: settings?.client,
            // Nor are these, which aren't on this screen: the ensemble, the show's production in
            // OpenMarch Mobile, and when the file was converted
            activity: settings?.activity,
            otmProductionId: settings?.otmProductionId,
            timelineConvertedAt: settings?.timelineConvertedAt,
            audioOffsetSeconds:
                settings?.audioOffsetSeconds ??
                defaultWorkspaceSettings.audioOffsetSeconds,
        };
        setLocalSettings(reset);
        setLocalOffset(defaultWorkspaceSettings.audioOffsetSeconds);
        setInputValues({
            defaultTempo: defaultWorkspaceSettings.defaultTempo.toString(),
            defaultBeatsPerMeasure:
                defaultWorkspaceSettings.defaultBeatsPerMeasure.toString(),
            defaultNewPageCounts:
                defaultWorkspaceSettings.defaultNewPageCounts.toString(),
            audioOffsetSeconds:
                defaultWorkspaceSettings.audioOffsetSeconds.toString(),
            pageNumberOffset:
                defaultWorkspaceSettings.pageNumberOffset.toString(),
            measurementOffset:
                defaultWorkspaceSettings.measurementOffset.toString(),
        });
        updateSettings(reset).catch(() => {
            // reported by the mutation
        });
        if (effectiveOffset !== defaultWorkspaceSettings.audioOffsetSeconds)
            writeAudioOffset(defaultWorkspaceSettings.audioOffsetSeconds)
                .then(() =>
                    queryClient.invalidateQueries({
                        queryKey: tempoSettingsKey,
                    }),
                )
                .catch((error: unknown) =>
                    conToastError(t("workspaceSettings.updateFailed"), error),
                );
    }, [settings, effectiveOffset, updateSettings, queryClient, t]);

    const handleCancel = useCallback(() => {
        if (settings) {
            setLocalSettings(settings);
            setLocalOffset(effectiveOffset);
            setInputValues({
                defaultTempo: settings.defaultTempo.toString(),
                defaultBeatsPerMeasure:
                    settings.defaultBeatsPerMeasure.toString(),
                defaultNewPageCounts: settings.defaultNewPageCounts.toString(),
                audioOffsetSeconds: effectiveOffset.toString(),
                pageNumberOffset: settings.pageNumberOffset.toString(),
                measurementOffset: settings.measurementOffset.toString(),
            });
        }
        // Cancel always works: drop any edits and close
        toggleOpen();
    }, [settings, effectiveOffset, toggleOpen]);

    if (isLoading) {
        return (
            <div className="animate-scale-in text-text flex h-full w-fit flex-col gap-16">
                <div className="text-center">
                    <T keyName="workspaceSettings.loadingSettings" />
                </div>
            </div>
        );
    }

    if (!settings || !localSettings) {
        return (
            <div className="animate-scale-in text-text flex h-full w-fit flex-col gap-16">
                <div className="text-center">
                    <T keyName="workspaceSettings.noSettingsFound" />
                </div>
            </div>
        );
    }

    // Generate form fields dynamically from the schema
    const fieldConfigs: Array<{
        key: keyof WorkspaceSettings;
        label: string;
        value: string;
        min?: number;
        pattern?: string;
        unit?: string;
        float?: boolean;
        canBeNegative?: boolean;
    }> = [
        {
            key: "defaultTempo",
            label: t("workspaceSettings.defaultTempo"),
            value: inputValues.defaultTempo || "",
            min: MIN_TEMPO_BPM,
            unit: t("workspaceSettings.units.bpm"),
        },
        {
            key: "defaultBeatsPerMeasure",
            label: t("workspaceSettings.defaultBeatsPerMeasure"),
            value: inputValues.defaultBeatsPerMeasure || "",
            min: 1,
            unit: t("workspaceSettings.units.beats"),
        },
        {
            key: "defaultNewPageCounts",
            label: t("workspaceSettings.defaultNewPageCounts"),
            value: inputValues.defaultNewPageCounts || "",
            min: 1,
            unit: t("workspaceSettings.units.counts"),
        },
        {
            key: "audioOffsetSeconds",
            label: t("workspaceSettings.audioOffsetSeconds"),
            value: inputValues.audioOffsetSeconds || "",
            unit: t("workspaceSettings.units.seconds"),
            float: true,
            canBeNegative: true,
        },
        {
            key: "measurementOffset",
            label: t("workspaceSettings.measurementOffset"),
            value: inputValues.measurementOffset || "",
            canBeNegative: true,
        },
        // Last, so the first page's letter follows its number
        {
            key: "pageNumberOffset",
            label: t("workspaceSettings.pageNumberOffset"),
            value: inputValues.pageNumberOffset || "",
            canBeNegative: true,
        },
    ];

    const hasChanges = settingsChanged || offsetChanged;

    return (
        <div className="animate-scale-in text-text flex h-full min-h-0 w-fit flex-col gap-16">
            <header className="flex shrink-0 items-center justify-between gap-24">
                <h4 className="text-h4 leading-none">
                    <T keyName="workspaceSettings.title" />
                </h4>
                <button
                    onClick={toggleOpen}
                    aria-label={t("workspaceSettings.close")}
                    className="hover:text-red touch:size-44 flex items-center justify-center duration-150 ease-out"
                >
                    <XIcon size={24} />
                </button>
            </header>

            {/* The fields scroll; the buttons below stay visible on a short screen */}
            <div className="flex min-h-0 w-[30rem] max-w-full grow flex-col gap-16 overflow-y-auto">
                <Form.Root
                    onSubmit={(e) => e.preventDefault()}
                    className="flex flex-col gap-12"
                >
                    {SHOW_INFO_FIELDS.map((key) => (
                        <FormField
                            key={key}
                            label={t(`workspaceSettings.showInfo.${key}`)}
                        >
                            <Input
                                className={inputClassname}
                                value={localSettings[key] ?? ""}
                                placeholder={
                                    key === "projectName"
                                        ? t(
                                              "workspaceSettings.showInfo.projectNamePlaceholder",
                                          )
                                        : t(
                                              "workspaceSettings.showInfo.optional",
                                          )
                                }
                                onChange={(e) =>
                                    handleTextChange(key, e.target.value)
                                }
                                onKeyDown={blurOnEnter}
                            />
                        </FormField>
                    ))}
                    {fieldConfigs.map(
                        ({
                            key,
                            label,
                            value,
                            min,
                            pattern,
                            unit,
                            float,
                            canBeNegative,
                        }) => {
                            // Generate pattern based on float and canBeNegative flags
                            const inputPattern =
                                pattern ??
                                (float || canBeNegative
                                    ? `${canBeNegative ? "-?" : ""}[0-9]*${float ? ".?[0-9]*" : ""}`
                                    : "[0-9]*");

                            // Generate regex for filtering input
                            const filterRegex = new RegExp(
                                `[^${canBeNegative ? "-" : ""}0-9${float ? "." : ""}]`,
                                "g",
                            );

                            return (
                                <FormField key={key} label={label}>
                                    <UnitInput
                                        type="text"
                                        inputMode="numeric"
                                        pattern={inputPattern}
                                        containerClassName={inputClassname}
                                        unit={unit ?? ""}
                                        onBlur={(e) => {
                                            e.preventDefault();
                                            // Use parseFloat for float fields, parseInt for integers
                                            const parsedValue = float
                                                ? parseFloat(e.target.value)
                                                : parseInt(e.target.value, 10);

                                            if (
                                                !isNaN(parsedValue) &&
                                                (min === undefined ||
                                                    parsedValue >= min)
                                            ) {
                                                handleFieldChange(
                                                    key,
                                                    parsedValue,
                                                );
                                            } else if (e.target.value === "") {
                                                // If empty, set to minimum value
                                                handleFieldChange(
                                                    key,
                                                    min ?? 0,
                                                );
                                            }
                                        }}
                                        onChange={(e) => {
                                            // Filter input based on float and canBeNegative flags
                                            const filtered =
                                                e.target.value.replace(
                                                    filterRegex,
                                                    "",
                                                );
                                            setInputValues((prev) => ({
                                                ...prev,
                                                [key]: filtered,
                                            }));
                                            // Take a valid value right away, so Save is ready
                                            // without leaving the field first (a tap on a
                                            // disabled Save would otherwise be lost)
                                            const parsed = float
                                                ? parseFloat(filtered)
                                                : parseInt(filtered, 10);
                                            if (
                                                !isNaN(parsed) &&
                                                (min === undefined ||
                                                    parsed >= min)
                                            )
                                                handleFieldChange(key, parsed);
                                        }}
                                        onKeyDown={blurOnEnter}
                                        value={value}
                                        required
                                    />
                                </FormField>
                            );
                        },
                    )}
                    <FormField label={t("workspaceSettings.firstPageLetter")}>
                        <Input
                            className={inputClassname}
                            value={localSettings.firstPageLetter ?? ""}
                            placeholder={t(
                                "workspaceSettings.firstPageLetterPlaceholder",
                            )}
                            maxLength={2}
                            onChange={(e) =>
                                setLocalSettings({
                                    ...localSettings,
                                    firstPageLetter:
                                        e.target.value
                                            .toUpperCase()
                                            .replace(/[^A-Z]/g, "") ||
                                        undefined,
                                })
                            }
                            onKeyDown={blurOnEnter}
                        />
                    </FormField>
                </Form.Root>
                <PerformerDefaultsFields
                    value={localSettings.performerDefaults}
                    onChange={(performerDefaults) =>
                        setLocalSettings({
                            ...localSettings,
                            performerDefaults,
                        })
                    }
                />
            </div>

            <div className="flex w-[30rem] max-w-full shrink-0 flex-col gap-8">
                <div className="touch:gap-8 flex flex-wrap gap-2">
                    <Button
                        onClick={() => void handleSave()}
                        disabled={isPending || !hasChanges}
                        size="compact"
                    >
                        <T keyName="workspaceSettings.saveChanges" />
                    </Button>

                    <Button
                        onClick={handleCancel}
                        disabled={isPending}
                        variant="secondary"
                        size="compact"
                    >
                        <T keyName="workspaceSettings.cancel" />
                    </Button>

                    <Button
                        onClick={handleReset}
                        disabled={isPending}
                        variant="secondary"
                        size="compact"
                    >
                        <T keyName="workspaceSettings.resetToDefaults" />
                    </Button>
                </div>

                {hasChanges && (
                    <div className="text-body text-amber-600">
                        <T keyName="workspaceSettings.unsavedChanges" />
                    </div>
                )}
            </div>
        </div>
    );
}
