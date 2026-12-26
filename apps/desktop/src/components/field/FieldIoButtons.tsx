import { Button } from "@openmarch/ui";
import { touchSafeAccept } from "@/utilities/fileAccept";
import { T, useTranslate } from "@tolgee/react";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getFieldPropertiesJSON } from "@/global/classes/FieldProperties";
import { importFieldMutationOptions } from "@/hooks/queries";
import { trackFieldEdit } from "@/field/editMode/fieldEditSession";
import { handleExport, parseFieldFile } from "./FieldIoButtons.utils";

export default function FieldIoButtons() {
    const { t } = useTranslate();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { mutateAsync: saveField } = useMutation(
        importFieldMutationOptions(useQueryClient()),
    );
    const [isImporting, setIsImporting] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    const importField = async (file: File) => {
        const parsed = parseFieldFile(await file.text());
        if (!parsed.ok) return alert(parsed.message);
        // The field the show already has would only add an undo step that does nothing
        const current = parseFieldFile(await getFieldPropertiesJSON());
        if (current.ok && current.json === parsed.json) return;
        await saveField(parsed.json);
    };

    const handleFileInputChange = async (
        event: React.ChangeEvent<HTMLInputElement>,
    ) => {
        const input = event.target;
        const file = input.files?.[0];
        if (!file) return;
        setIsImporting(true);
        try {
            // Tracked from the read on, so X during a slow one still puts the field back
            await trackFieldEdit(importField(file));
        } catch (error) {
            console.error("Field import failed", error);
            toast.error(t("fieldProperties.errors.importFailed"));
        } finally {
            setIsImporting(false);
            // So the same file can be picked again
            input.value = "";
        }
    };

    const handleExportClick = async () => {
        setIsExporting(true);
        try {
            await handleExport();
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <>
            <input
                ref={fileInputRef}
                type="file"
                accept={touchSafeAccept(".fieldots")}
                style={{ display: "none" }}
                onChange={handleFileInputChange}
            />
            <div className="flex gap-8">
                <Button
                    tooltipText={t("field.general.importField.tooltip")}
                    variant="secondary"
                    size="compact"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isImporting || isExporting}
                >
                    <T keyName="field.general.importField" />
                </Button>
                <Button
                    tooltipText={t("field.general.exportField.tooltip")}
                    variant="secondary"
                    size="compact"
                    onClick={handleExportClick}
                    disabled={isImporting || isExporting}
                >
                    <T keyName="field.general.exportField" />
                </Button>
            </div>
        </>
    );
}
