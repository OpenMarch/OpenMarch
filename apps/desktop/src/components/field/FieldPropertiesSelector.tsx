import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTriggerButton,
    Button,
    DangerNote,
    SelectLabel,
    SelectSeparator,
} from "@openmarch/ui";
import { StaticFormField, WizardFormField } from "../ui/FormField";
import { T, useTranslate } from "@tolgee/react";
import {
    fieldPropertiesQueryOptions,
    updateFieldPropertiesMutationOptions,
} from "@/hooks/queries";
import FootballTemplates from "@/global/classes/fieldTemplates/Football";
import GridFieldTemplates from "@/global/classes/fieldTemplates/GridFields";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import {
    isTemplateId,
    templateIdOf,
    type FieldTemplateId,
} from "@/field/edits";

interface FieldPropertiesSelectorProps {
    onTemplateChange?: (template: FieldProperties) => void;
    currentTemplate?: FieldProperties;
    /** The label above the dropdown, as the new show wizard's fields have it */
    stackedLabel?: boolean;
}

export default function FieldPropertiesSelector({
    onTemplateChange,
    currentTemplate: externalCurrentTemplate,
    stackedLabel = false,
}: FieldPropertiesSelectorProps = {}) {
    const queryClient = useQueryClient();
    const databaseReady = useDatabaseReady();
    const isControlled = Boolean(onTemplateChange);

    const { data: fieldProperties, isLoading } = useQuery(
        fieldPropertiesQueryOptions(databaseReady && !externalCurrentTemplate),
    );
    const { mutate: setFieldProperties } = useMutation(
        updateFieldPropertiesMutationOptions(queryClient),
    );
    const [internalCurrentTemplate, setInternalCurrentTemplate] = useState<
        FieldProperties | undefined
    >(fieldProperties);
    const selectRef = useRef<HTMLButtonElement>(null);
    const { t } = useTranslate();

    const currentTemplate = externalCurrentTemplate || internalCurrentTemplate;
    // Template names are display text; the select's values are the template ids
    const nameOf = (id: FieldTemplateId) =>
        t(
            `fieldProperties.fieldTemplate.names.${id}`,
            FieldPropertiesTemplates[id].name,
        );
    const idOf = (fp?: FieldProperties) =>
        fp ? (templateIdOf(fp) ?? undefined) : undefined;
    const labelOf = (fp?: FieldProperties) => {
        const id = idOf(fp);
        return id ? nameOf(id) : fp?.name;
    };

    const handleFieldTypeChange = useCallback(
        (value: string) => {
            if (!isTemplateId(value)) {
                console.error("Template not found", value);
                return;
            }
            // Remember which template it is by id, so a rename later never loses it
            const template = new FieldProperties({
                ...FieldPropertiesTemplates[value],
                templateId: value,
            });

            if (onTemplateChange) {
                onTemplateChange(template);
            } else {
                setInternalCurrentTemplate(template);
            }
        },
        [onTemplateChange],
    );

    const applyChanges = useCallback(() => {
        if (currentTemplate) setFieldProperties(currentTemplate);
    }, [currentTemplate, setFieldProperties]);

    useEffect(() => {
        if (!externalCurrentTemplate && fieldProperties) {
            setInternalCurrentTemplate(fieldProperties);
        }
    }, [fieldProperties, externalCurrentTemplate]);

    if (!externalCurrentTemplate && !fieldProperties && !isLoading) {
        return <div>{t("fieldProperties.errors.notDefined")}</div>;
    }

    if (isLoading && !externalCurrentTemplate) {
        return <div>{t("fieldProperties.loading")}</div>;
    }

    const selectValue = currentTemplate?.isCustom
        ? "Custom"
        : (idOf(currentTemplate) ?? idOf(fieldProperties) ?? "");

    const templateSelect = (
        <Select
            onValueChange={handleFieldTypeChange}
            {...(isControlled
                ? { value: selectValue }
                : {
                      defaultValue: fieldProperties?.isCustom
                          ? "Custom"
                          : idOf(fieldProperties),
                  })}
            ref={selectRef}
        >
            <SelectTriggerButton
                label={
                    labelOf(currentTemplate) ||
                    labelOf(fieldProperties) ||
                    t("fieldProperties.fieldType.label")
                }
                // In the wizard it fills its column, as the activity beside it does
                className={stackedLabel ? "w-full" : undefined}
            />
            <SelectContent>
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.football")}
                    </SelectLabel>
                    {Object.keys(FootballTemplates).map((id) => (
                        <SelectItem key={id} value={id}>
                            {nameOf(id as FieldTemplateId)}
                        </SelectItem>
                    ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.grid")}
                    </SelectLabel>
                    {Object.keys(GridFieldTemplates).map((id) => (
                        <SelectItem key={id} value={id}>
                            {nameOf(id as FieldTemplateId)}
                        </SelectItem>
                    ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.custom")}
                    </SelectLabel>
                    {(currentTemplate?.isCustom ||
                        fieldProperties?.isCustom) && (
                        <SelectItem key="custom" value="Custom">
                            {t("fieldProperties.customFieldName")}
                        </SelectItem>
                    )}
                </SelectGroup>
            </SelectContent>
        </Select>
    );

    const templateSelect = (
        <Select
            onValueChange={handleFieldTypeChange}
            {...(isControlled
                ? { value: selectValue }
                : {
                      defaultValue: fieldProperties?.isCustom
                          ? "Custom"
                          : fieldProperties?.name,
                  })}
            ref={selectRef}
        >
            <SelectTriggerButton
                label={
                    currentTemplate?.name ||
                    fieldProperties?.name ||
                    t("fieldProperties.fieldType.label")
                }
                // In the wizard it fills its column, as the activity beside it does
                className={stackedLabel ? "w-full" : undefined}
            />
            <SelectContent>
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.football")}
                    </SelectLabel>
                    {Object.values(FootballTemplates).map((template) => (
                        <SelectItem key={template.name} value={template.name}>
                            {template.name}
                        </SelectItem>
                    ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.grid")}
                    </SelectLabel>
                    {Object.values(GridFieldTemplates).map((template) => (
                        <SelectItem key={template.name} value={template.name}>
                            {template.name}
                        </SelectItem>
                    ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                    <SelectLabel>
                        {t("fieldProperties.fieldTemplate.custom")}
                    </SelectLabel>
                    {(currentTemplate?.isCustom ||
                        fieldProperties?.isCustom) && (
                        <SelectItem key="custom" value="Custom">
                            {t("fieldProperties.customFieldName")}
                        </SelectItem>
                    )}
                </SelectGroup>
            </SelectContent>
        </Select>
    );

    return (
        <div className="flex w-full min-w-0 flex-col gap-16">
            <div className="flex w-full min-w-0 flex-col gap-16">
                {stackedLabel ? (
                    <WizardFormField
                        label={t("fieldProperties.fieldTemplate.label")}
                    >
                        {templateSelect}
                    </WizardFormField>
                ) : (
                    <StaticFormField
                        label={t("fieldProperties.fieldTemplate.label")}
                    >
                        {templateSelect}
                    </StaticFormField>
                )}
                {!isControlled && (
                    <Button
                        className={`h-[2.5rem] items-center ${currentTemplate?.name === fieldProperties?.name ? "hidden" : ""}`}
                        onClick={applyChanges}
                    >
                        <T keyName="fieldProperties.applyFieldType" />
                    </Button>
                )}
            </div>
            {!isControlled && (
                <div
                    hidden={
                        fieldProperties?.name === currentTemplate?.name ||
                        (fieldProperties?.width === currentTemplate?.width &&
                            fieldProperties?.height ===
                                currentTemplate?.height &&
                            fieldProperties?.centerFrontPoint.xPixels ===
                                currentTemplate?.centerFrontPoint.xPixels &&
                            fieldProperties?.centerFrontPoint.yPixels ===
                                currentTemplate?.centerFrontPoint.yPixels)
                    }
                >
                    <DangerNote>
                        <T keyName="fieldProperties.applyFieldTypeWarning" />
                    </DangerNote>
                </div>
            )}
        </div>
    );
}
