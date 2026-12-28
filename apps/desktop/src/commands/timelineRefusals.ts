import tolgee from "@/global/singletons/Tolgee";
import {
    timelineErrorCode,
    timelineErrorMessage,
} from "@/timeline/timelineErrorMessages";
import { TimelineEditRefusedError } from "@/timeline/timelineEditRefusals";
import { TimelineWriteError } from "@/db-functions/timelineErrors";
import { isTimelineText, type TimelineText } from "@/timeline/timelineText";
import { refuse } from "./runCommand";
import type { CommandRefusal } from "./result";

/** Whether a refusal's text names anything the person wrote (marcher names), not only counts */
const namesText = (error: TimelineEditRefusedError): boolean =>
    Object.values(error.params ?? {}).some(
        (arg) => typeof arg !== "number" && typeof arg !== "string",
    );

/** Whether a refusal's own text holds only numbers, in it and in its parts: no show content */
const onlyNumbers = (t: TimelineText): boolean =>
    Object.values(t.params ?? {}).every(
        (arg) =>
            typeof arg === "number" ||
            (isTimelineText(arg) && onlyNumbers(arg)),
    );

/**
 * A timeline write's error as a command refusal, the error kept as its detail so the person's
 * surface toasts it as before (`toastTimelineError`). The timeline still loading is `not_ready`;
 * an edit the selection, Basic or the timeline's rules won't take is `edit_refused`, with the
 * timeline's own sentence unless that names marchers (ADR 0022 §6: show text stays out of
 * reasons; the ids go in `ids`); anything else is `internal_error`.
 */
export function timelineRefusal(error: unknown): CommandRefusal {
    if (error instanceof Error && error.name === "TimelineNotReadyError")
        return refuse("not_ready", timelineErrorMessage(error), {}, error);
    if (error instanceof TimelineEditRefusedError) {
        const ids =
            error.marcherIds.length > 0 ? [...error.marcherIds] : undefined;
        return refuse(
            "edit_refused",
            namesText(error)
                ? tolgee.t("commands.refusals.editRefused")
                : timelineErrorMessage(error),
            { ids },
            error,
        );
    }
    const code = timelineErrorCode(error);
    // A database failure isn't the edit being refused (ADR 0022 §6)
    if (code !== null && code !== "E-DB")
        return refuse(
            "edit_refused",
            // A held conflict and a refused argument can name marchers and moves; a refusal whose
            // own text names neither keeps it ("a move keeps at least one count")
            code === "E-H1" ||
                (code === "E-ARGS" &&
                    !(
                        error instanceof TimelineWriteError &&
                        error.text &&
                        onlyNumbers(error.text)
                    ))
                ? tolgee.t("commands.refusals.timelineRefused")
                : timelineErrorMessage(error),
            {},
            error,
        );
    console.error("A command's timeline write failed", error);
    return refuse(
        "internal_error",
        tolgee.t("commands.refusals.internalError"),
        {},
        error,
    );
}
