import { useCallback } from "react";
import { useTranslate } from "@tolgee/react";
import { toast } from "sonner";
import {
    configureFieldCommand,
    type ConfigureFieldParams,
} from "@/commands/configureField";
import { runCommand } from "@/commands/runCommand";
import type { FieldEditResult } from "@/field/edits";
import { fieldEditIssueMessage } from "@/field/edits/messages";
import { trackFieldEdit } from "./fieldEditSession";
import { warningsToShow } from "./useApplyFieldEdits";

const isFieldEditResult = (detail: unknown): detail is FieldEditResult =>
    typeof detail === "object" &&
    detail !== null &&
    "diff" in detail &&
    "next" in detail;

/**
 * Bases the field on a template through the **Configure the field** command (fork #1503), the
 * one agents call, and says how it went as every Field panel edit does (`useApplyFieldEdits`):
 * the refusal, else the warnings worth a toast; a failed write says the edit couldn't be made.
 * Resolves with the field edit's result, or null when the write failed.
 */
export function useConfigureField(): (
    params: ConfigureFieldParams,
) => Promise<FieldEditResult | null> {
    const { t } = useTranslate();
    return useCallback(
        async (params) => {
            const { detail, committed } = await trackFieldEdit(
                runCommand(configureFieldCommand, params, {
                    surface: "person",
                }),
            );
            if (!isFieldEditResult(detail)) {
                console.error("Field edit failed", detail);
                // Written, then something after it failed: the edit stands, so say nothing
                if (!committed) toast.error(t("fieldEdits.issues.invalid"));
                return null;
            }
            const issue = detail.diff.errors[0];
            if (issue) toast.error(fieldEditIssueMessage(issue, t));
            else
                for (const warning of warningsToShow(detail.diff.warnings))
                    toast.warning(fieldEditIssueMessage(warning, t));
            return detail;
        },
        [t],
    );
}
