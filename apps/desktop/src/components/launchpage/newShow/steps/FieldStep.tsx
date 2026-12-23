import { useCallback, useEffect, useRef, useState } from "react";
import { FieldProperties } from "@openmarch/core";
import { UnitInput } from "@openmarch/ui";
import FieldPropertiesSelector from "@/components/field/FieldPropertiesSelector";
import FieldPreview from "@/components/field/FieldPreview";
import type { NewShowEnsembleData, NewShowFieldData } from "../../newShowTypes";
import { T, useTranslate } from "@tolgee/react";
import {
    getDefaultFieldTemplate,
    isIndoorFloorActivity,
} from "@/global/classes/Activities";
import IndoorFloorPicker, {
    useFloorImage,
} from "@/components/field/IndoorFloorPicker";
import { indoorFloorOf } from "@/global/classes/fieldTemplates/indoorFloors";
import { Button } from "@openmarch/ui";
import { ActivityPicker } from "./EnsembleStep";

interface FieldStepProps {
    ensemble: NewShowEnsembleData | null;
    field: NewShowFieldData | null;
    onChange: (field: NewShowFieldData) => void;
    /** Given for a blank show, whose activity is picked here, above the field */
    onEnsembleChange?: (ensemble: NewShowEnsembleData) => void;
    /**
     * The indoor floor an imported drill is on, with its art. Coming back to a floor from another
     * field returns to it as it was left, not to the activity's default
     */
    drillFloor?: NewShowFieldData | null;
}

export default function FieldStep({
    ensemble,
    field,
    onChange,
    onEnsembleChange,
    drillFloor = null,
}: FieldStepProps) {
    const activity = ensemble?.activity;
    const defaultTemplate = getDefaultFieldTemplate(activity);

    const [currentTemplate, setCurrentTemplate] = useState<FieldProperties>(
        field?.template ?? defaultTemplate,
    );
    const indoor = isIndoorFloorActivity(activity);
    const [allFields, setAllFields] = useState(
        () => indoor && indoorFloorOf(currentTemplate) === null,
    );
    const prevActivity = useRef(activity);
    const hasInitializedField = useRef(field !== null);
    const fieldRef = useRef(field);
    fieldRef.current = field;
    // The drill's floor as last chosen here, so a size or art changed or taken off stays so
    const lastFloor = useRef<NewShowFieldData | null>(null);
    if (field && indoorFloorOf(field.template) !== null)
        lastFloor.current = field;
    const floorToReturnTo = useCallback(
        () => (drillFloor && lastFloor.current) ?? drillFloor,
        [drillFloor],
    );

    useEffect(() => {
        if (!hasInitializedField.current && !field) {
            hasInitializedField.current = true;
            onChange({
                template: defaultTemplate,
                isCustom: defaultTemplate.isCustom ?? false,
            });
            return;
        }

        if (prevActivity.current === activity) return;
        const wasIndoor = isIndoorFloorActivity(prevActivity.current);
        prevActivity.current = activity;
        // Indoor to indoor (guard to percussion) is the same floor: keep it and its art
        if (
            wasIndoor &&
            isIndoorFloorActivity(activity) &&
            indoorFloorOf(currentTemplate) !== null
        )
            return;
        const floor = isIndoorFloorActivity(activity)
            ? floorToReturnTo()
            : null;
        const template = floor?.template ?? defaultTemplate;
        setCurrentTemplate(template);
        setAllFields(false);
        onChange({
            template,
            isCustom: template.isCustom ?? false,
            image: floor?.image ?? null,
        });
    }, [
        activity,
        field,
        defaultTemplate,
        currentTemplate,
        onChange,
        floorToReturnTo,
    ]);

    // Field image only comes from the indoor floor picker; any other field drops it
    const image = field?.image ?? null;
    const drawnImage = useFloorImage(image);
    const showFloorPicker =
        indoor && !allFields && indoorFloorOf(currentTemplate) !== null;

    const handleTemplateChange = (
        template: FieldProperties,
        nextImage: Uint8Array | null = null,
    ) => {
        setCurrentTemplate(template);
        onChange({
            template,
            isCustom: template.isCustom ?? false,
            image: nextImage,
            incomplete: fieldRef.current?.incomplete,
        });
    };

    const handleIncompleteChange = useCallback(
        (incomplete: boolean) => {
            const current = fieldRef.current;
            if (current && (current.incomplete ?? false) !== incomplete)
                onChange({ ...current, incomplete });
        },
        [onChange],
    );

    const { t } = useTranslate();

    const handleThresholdChange = (valueInUnits: number) => {
        const inches =
            currentTemplate.measurementSystem === "imperial"
                ? valueInUnits
                : FieldProperties.centimetersToInches(valueInUnits);
        const template = new FieldProperties({
            ...currentTemplate,
            stepSizeWarningThresholdInches: inches,
        });
        setCurrentTemplate(template);
        onChange({
            template,
            isCustom: template.isCustom ?? false,
            image,
            incomplete: fieldRef.current?.incomplete,
        });
    };

    const activityPicker = onEnsembleChange && (
        <ActivityPicker ensemble={ensemble} onChange={onEnsembleChange} />
    );

    const backToFloors = indoor && (
        <Button
            size="compact"
            variant="secondary"
            className="self-start"
            onClick={() => {
                setAllFields(false);
                if (indoorFloorOf(currentTemplate) !== null) return;
                const floor = floorToReturnTo();
                handleTemplateChange(
                    floor?.template ?? defaultTemplate,
                    floor?.image,
                );
            }}
            data-testid="indoor-floor-back"
        >
            <T keyName="fieldProperties.indoorFloor.backToFloors" />
        </Button>
    );

    const preview = (previewHeight: string) => (
        <div className="flex flex-col gap-8">
            <span className="text-body text-text font-medium">
                <T keyName="launchpage.files.fieldPreview" />
            </span>
            <FieldPreview
                fieldProperties={currentTemplate}
                image={drawnImage ?? undefined}
                className={previewHeight}
            />
        </div>
    );

    const threshold = (
        <div className="flex flex-col gap-8">
            <span className="text-body text-text font-medium">
                {t("fieldProperties.labels.stepSizeWarningThreshold")}
            </span>
            <UnitInput
                type="text"
                inputMode="numeric"
                pattern="[0-9]*\.?[0-9]*"
                unit={
                    currentTemplate.measurementSystem === "imperial"
                        ? t("fieldProperties.units.inches")
                        : t("fieldProperties.units.centimeters")
                }
                onBlur={(e) => {
                    if (e.target.value === "") return;
                    const parsed = parseFloat(e.target.value);
                    if (!isNaN(parsed)) handleThresholdChange(parsed);
                }}
                onChange={(e) => {
                    const filtered = e.target.value.replace(/[^\d.]/g, "");
                    e.target.value = filtered.replace(/\.+/g, ".");
                }}
                defaultValue={currentTemplate.stepSizeWarningThresholdInUnits}
                // A new field shows its threshold; floor choices carry the threshold over
                key={currentTemplate.name}
            />
        </div>
    );

    if (showFloorPicker)
        return (
            // The floor's choices on the left; the preview stays in view beside them
            <div className="grid w-full gap-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                <div className="flex min-w-0 flex-col gap-16">
                    {activityPicker}
                    <IndoorFloorPicker
                        template={currentTemplate}
                        image={image}
                        drawn={drawnImage}
                        onChange={handleTemplateChange}
                        onOtherFields={() => setAllFields(true)}
                        onIncompleteChange={handleIncompleteChange}
                        // A new activity starts its floor choices afresh
                        key={activity}
                    />
                </div>
                <div className="flex min-w-0 flex-col gap-16 lg:sticky lg:top-0 lg:self-start">
                    {preview("h-260")}
                    {threshold}
                </div>
            </div>
        );

    // Two dropdowns side by side, then the field large below them
    return (
        <div className="flex w-full flex-col gap-24">
            <div className="grid gap-24 sm:grid-cols-2">
                {activityPicker}
                <div className="flex min-w-0 flex-col gap-8">
                    <FieldPropertiesSelector
                        currentTemplate={currentTemplate}
                        onTemplateChange={(template) =>
                            handleTemplateChange(template)
                        }
                        stackedLabel
                    />
                    {backToFloors}
                </div>
            </div>
            {preview("h-340")}
            <div className="max-w-xs">{threshold}</div>
        </div>
    );
}
