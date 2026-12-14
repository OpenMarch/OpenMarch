import { T } from "@tolgee/react";
import { InfoIcon } from "@phosphor-icons/react";
import { Badge } from "@openmarch/ui";
import tolgee from "@/global/singletons/Tolgee";
import { DISCORD_URL } from "@/feedback/reportDraft";

/** Where drill import problems go while the feature is in preview */
export const DRILL_IMPORT_SUPPORT_EMAIL = "support@openmarch.com";

/** "Preview" next to a drill import title */
export function DrillImportPreviewBadge() {
    return (
        <Badge variant="primary">
            <T keyName="drillImport.preview" />
        </Badge>
    );
}

/** Says drill import is in preview and where to tell us when a drill doesn't come in right */
export function DrillImportPreviewNote() {
    return (
        <div
            className="border-accent/40 bg-accent/10 text-sub text-text rounded-6 flex items-start gap-8 border px-12 py-8"
            data-testid="drill-import-preview-note"
        >
            <InfoIcon size={16} className="text-accent mt-2 shrink-0" />
            {/* The address is text to copy: windows open https links only (window-open-policy.ts) */}
            <span className="select-text">
                <T
                    keyName="drillImport.previewNote"
                    params={{
                        email: DRILL_IMPORT_SUPPORT_EMAIL,
                        discord: (content) => (
                            <a
                                className="text-accent underline"
                                href={DISCORD_URL}
                                target="_blank"
                                rel="noreferrer"
                            >
                                {content}
                            </a>
                        ),
                    }}
                />
            </span>
        </div>
    );
}

/** An error toast's text with the preview's "tell us" sentence after it */
export const withDrillImportHelp = (message: string): string => {
    const help = tolgee.t("drillImport.previewHelp", {
        email: DRILL_IMPORT_SUPPORT_EMAIL,
    });
    const ended = /[.!?。！？]$/.test(message.trim()) ? "" : ".";
    return `${message.trim()}${ended} ${help}`;
};
