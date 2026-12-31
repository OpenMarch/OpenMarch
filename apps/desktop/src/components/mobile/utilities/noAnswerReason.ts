import { EditorApiError } from "@/api/editor-client";
import tolgee from "@/global/singletons/Tolgee";
import { isOffline } from "@/utilities/isOffline";

/** Why the online service couldn't be reached: offline, or check the connection */
export const unreachableReason = () =>
    isOffline()
        ? tolgee.t("mobileExport.offline")
        : tolgee.t("mobileExport.unreachable.description");

/**
 * What to say instead of a request's raw error when it got no answer. Null
 * when the server answered, or the failure wasn't a request's.
 */
export const noAnswerReason = (error: unknown): string | null =>
    error instanceof EditorApiError && error.status === undefined
        ? unreachableReason()
        : null;
