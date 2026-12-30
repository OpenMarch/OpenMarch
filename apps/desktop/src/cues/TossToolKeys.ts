import tolgee from "@/global/singletons/Tolgee";
import { runAction } from "@/shortcuts/registry";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useCueTossStore } from "./cueTossStore";

/**
 * The keys the Toss tool takes while it's on (docs/timeline/ui.md, UI-38), as every tool takes
 * them: Enter writes a toss of its own counts on the playhead, and Escape leaves the tool. Both
 * are the field's keys, so neither runs while a text box has the focus.
 */
export function TossToolKeys(): null {
    useActionHandler(
        "cancelAlignmentUpdates",
        () => useCueTossStore.getState().setOn(false),
        { label: tolgee.t("actions.cues.tossToolOff") },
    );
    useActionHandler("applyShape", () => runAction("cueTossAtPlayhead"), {
        label: tolgee.t("actions.cues.tossAtPlayhead"),
    });
    return null;
}
