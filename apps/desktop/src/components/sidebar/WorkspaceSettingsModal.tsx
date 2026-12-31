import React, { Fragment, useState, useCallback, useId } from "react";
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
import FieldError, { errorProps } from "../ui/FieldError";
import { XIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { conToastError } from "@/utilities/utils";

const inputClassname = clsx("col-span-6 self-center");

/** The text fields that describe the show (shown on the 3D View's video boards). */
const SHOW_INFO_FIELDS = ["projectName", "designer", "client"] as const;
type ShowInfoField = (typeof SHOW_INFO_FIELDS)[number];

/** The number fields' text, as it stands in their boxes */
interface NumberTexts {
    defaultTempo: string;
    defaultBeatsPerMeasure: string;
    defaultNewPageCounts: string;
    audioOffsetSeconds: string;
    pageNumberOffset: string;
    measurementOffset: string;
}
type NumberField = keyof NumberTexts;

/** The number `text` says, or null when all of it isn't one the field can take ("10", "1-2") */
const readNumber = (
    text: string,
    { min, float }: { min?: number; float?: boolean },
) => {
    if (!(float ? /^-?(\d+\.?\d*|\.\d+)$/ : /^-?\d+$/).test(text)) return null;
    const value = Number(text);
    if (!(float ? Number.isFinite(value) : Number.isSafeInteger(value)))
        return null;
    return min !== undefined && value < min ? null : value;
};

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
    const [inputValues, setInputValues] = useState<NumberTexts>({
        defaultTempo: "",
        defaultBeatsPerMeasure: "",
        defaultNewPageCounts: "",
        audioOffsetSeconds: "",
        pageNumberOffset: "",
        measurementOffset: "",
    });
    // The boxes holding a number they can't take. Save waits for them, but each says so only once
    // it's left: 120 goes through 1 and 12
    const [refused, setRefused] = useState<
        Partial<Record<NumberField, "typing" | "left">>
    >({});
    const errorId = useId();

    const blurOnEnter = useCallback(blurOnEnterFunc, []);

    // Update local state when settings change
    React.useEffect(() => {
        if (settings) {
            setLocalSettings(settings);
            setLocalOffset(effectiveOffset);
            setRefused({});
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
        setRefused({});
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
            setRefused({});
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
        key: NumberField;
        label: string;
        value: string;
        min?: number;
        unit?: string;
        float?: boolean;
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
        },
        {
            key: "pageNumberOffset",
            label: t("workspaceSettings.pageNumberOffset"),
            value: inputValues.pageNumberOffset || "",
        },
        {
            key: "measurementOffset",
            label: t("workspaceSettings.measurementOffset"),
            value: inputValues.measurementOffset || "",
        },
    ];

    const refusedCount = Object.keys(refused).length;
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
                        ({ key, label, value, min, unit, float }) => {
                            const fieldErrorId = `${errorId}-${key}`;
                            const error =
                                refused[key] !== "left"
                                    ? ""
                                    : float
                                      ? t("workspaceSettings.numberError.any")
                                      : min === undefined
                                        ? t(
                                              "workspaceSettings.numberError.whole",
                                          )
                                        : t(
                                              "workspaceSettings.numberError.wholeFrom",
                                              { min },
                                          );

                            return (
                                <Fragment key={key}>
                                    <FormField label={label}>
                                        <UnitInput
                                            type="text"
                                            inputMode="numeric"
                                            containerClassName={inputClassname}
                                            unit={unit ?? ""}
                                            onBlur={() => {
                                                // Emptied: show the number it took
                                                if (value === "")
                                                    setInputValues((prev) => ({
                                                        ...prev,
                                                        [key]: String(min ?? 0),
                                                    }));
                                                if (refused[key])
                                                    setRefused((prev) => ({
                                                        ...prev,
                                                        [key]: "left",
                                                    }));
                                            }}
                                            onChange={(e) => {
                                                const text =
                                                    e.target.value.trim();
                                                setInputValues((prev) => ({
                                                    ...prev,
                                                    [key]: text,
                                                }));
                                                // Take a valid value right away, so Save is ready
                                                // without leaving the field first (a tap on a
                                                // disabled Save would otherwise be lost). An empty
                                                // box takes the lowest number
                                                const number =
                                                    text === ""
                                                        ? (min ?? 0)
                                                        : readNumber(text, {
                                                              min,
                                                              float,
                                                          });
                                                if (number !== null)
                                                    handleFieldChange(
                                                        key,
                                                        number,
                                                    );
                                                setRefused(
                                                    ({
                                                        [key]: _,
                                                        ...others
                                                    }) =>
                                                        number === null
                                                            ? {
                                                                  ...others,
                                                                  [key]: "typing",
                                                              }
                                                            : others,
                                                );
                                            }}
                                            onKeyDown={blurOnEnter}
                                            value={value}
                                            {...errorProps(fieldErrorId, error)}
                                        />
                                    </FormField>
                                    <FieldError
                                        id={fieldErrorId}
                                        message={error}
                                    />
                                </Fragment>
                            );
                        },
                    )}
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
                        disabled={isPending || !hasChanges || refusedCount > 0}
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

                {(hasChanges || refusedCount > 0) && (
                    <div className="text-body text-amber-600">
                        {/* The box may be scrolled out of sight */}
                        {refusedCount > 0
                            ? t("workspaceSettings.numberError.beforeSaving", {
                                  count: refusedCount,
                              })
                            : t("workspaceSettings.unsavedChanges")}
                    </div>
                )}
            </div>
        </div>
    );
}
