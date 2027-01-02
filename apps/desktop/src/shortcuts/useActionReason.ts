import { useSyncExternalStore } from "react";
import type { ActionId } from "./definitions";
import {
    actionDisabledReason,
    isActionEnabled,
    subscribeToActionHandlers,
} from "./registry";

/** Why `action` can't run now, or null when it can (or gives no reason) */
export function useActionReason(action: ActionId): string | null {
    return useSyncExternalStore(subscribeToActionHandlers, () =>
        isActionEnabled(action) ? null : (actionDisabledReason(action) ?? null),
    );
}
