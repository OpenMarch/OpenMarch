import {
    getActionDefinition,
    type ActionArgs,
    type ActionId,
} from "./definitions";
import { catchUpPlayhead } from "@/timeline/settledPlayhead";
import { isActionOffInWorkspace, workspaceOffReason } from "./workspaceActions";

/**
 * Why a held action was let go: its key came up, or the key was lost (the window lost focus, a
 * second press arrived without a key up, or the listener went away).
 */
export type ReleaseReason = "keyup" | "lost";

export interface ActionHandler {
    run: (args: ActionArgs | undefined) => void;
    isEnabled: () => boolean;
    /** True while a held key's repeats shouldn't run the action again */
    ignoresRepeat?: () => boolean;
    /**
     * Runs instead of `run` when a key press runs the action (`pressAction`), for actions whose
     * key works differently from the palette or a button (hold N to peek, the palette latches)
     */
    press?: (args: ActionArgs | undefined) => void;
    /** Runs when the key that ran the action is let go, for actions that last while held */
    release?: (reason: ReleaseReason) => void;
    /** The label right now, when it depends on state (a page range); the definition's otherwise */
    label?: () => string | undefined;
    /**
     * Whether the action is already done for its target (every selected marcher already in the
     * state it sets): menus show it checked. Such an action is disabled too
     */
    checked?: () => boolean;
    /** Why the action can't run right now, read only while it's disabled; none when unknown */
    disabledReason?: () => string | undefined;
    /**
     * Shows what the action would change while it's highlighted in the palette (true) and stops
     * (false): a preview with no edit, such as the hold bars a follow-back lights
     */
    preview?: (on: boolean) => void;
}

const handlers = new Map<ActionId, ActionHandler[]>();
const listeners = new Set<() => void>();
/** How an action was started: a key, an action button, the command palette, or anything else */
export type ActionRunSource = "key" | "button" | "palette" | "other";

const runListeners = new Set<(id: ActionId, source: ActionRunSource) => void>();
const refusalListeners = new Set<
    (id: string, source: ActionRunSource, reason: string) => void
>();

function notify() {
    listeners.forEach((listener) => listener());
}

/** The action's handler: the one registered last */
function top(id: ActionId): ActionHandler | undefined {
    const stack = handlers.get(id);
    return stack?.[stack.length - 1];
}

export function registerActionHandler(
    id: ActionId,
    handler: ActionHandler,
): () => void {
    handlers.set(id, [...(handlers.get(id) ?? []), handler]);
    notify();
    return () => {
        const remaining = (handlers.get(id) ?? []).filter((h) => h !== handler);
        if (remaining.length > 0) handlers.set(id, remaining);
        else handlers.delete(id);
        notify();
    };
}

export function hasActionHandler(id: ActionId): boolean {
    return top(id) !== undefined;
}

export function isActionEnabled(id: ActionId): boolean {
    return !isActionOffInWorkspace(id) && (top(id)?.isEnabled() ?? false);
}

/**
 * Why the action can't run right now (`useActionHandler`'s `disabledReason`), for the palette and
 * buttons to show instead of a toast after a press; undefined while it can run or gives no reason
 */
export function actionDisabledReason(id: ActionId): string | undefined {
    // Preview or Edit music turns it off, whatever its handler says
    const offHere = workspaceOffReason(id);
    if (offHere) return offHere;
    const handler = top(id);
    if (!handler || handler.isEnabled()) return undefined;
    return handler.disabledReason?.() || undefined;
}

const refusedListeners = new Set<(id: ActionId) => boolean>();

/**
 * Listens for key presses of an action that can't run now but says why
 * (`notifyRefusedPress`): its button shows the reason briefly instead of a toast. The listener
 * returns whether it showed it (a button on screen).
 */
export function onRefusedPress(
    listener: (id: ActionId) => boolean,
): () => void {
    refusedListeners.add(listener);
    return () => refusedListeners.delete(listener);
}

/**
 * A key for `id` was pressed while it's disabled with a reason (the shortcut dispatcher).
 * Returns whether any button showed it: if none did, the key is left alone.
 */
export function notifyRefusedPress(id: ActionId): boolean {
    let shown = false;
    refusedListeners.forEach((listener) => {
        if (listener(id)) shown = true;
    });
    return shown;
}

/** The label the action's handler gives right now (`useActionHandler`'s `label`), if any */
export function actionLabelNow(id: ActionId): string | undefined {
    return top(id)?.label?.();
}

/** Whether the action's handler says it is already done (`useActionHandler`'s `checked`) */
export function isActionChecked(id: ActionId): boolean {
    return top(id)?.checked?.() ?? false;
}

/** Shows (`on`) or stops the action's preview (`useActionHandler`'s `preview`), if it has one */
export function previewAction(id: ActionId, on: boolean): void {
    top(id)?.preview?.(on);
}

/** Whether the action's handler skips key repeats right now (`useActionHandler`'s `ignoreRepeat`) */
export function actionIgnoresRepeat(id: ActionId): boolean {
    return top(id)?.ignoresRepeat?.() ?? false;
}

/**
 * Runs the action's handler (its `press` for a key press, when it has one) with its definition's
 * `args`, and `args` (a command's answers) over them; null if it can't run
 */
function runHandler(
    id: ActionId,
    byKey: boolean,
    args?: ActionArgs,
    source: ActionRunSource = "other",
): ActionHandler | null {
    catchUpPlayhead();
    const handler = top(id);
    if (!handler || !handler.isEnabled() || isActionOffInWorkspace(id))
        return null;
    runListeners.forEach((listener) => listener(id, source));
    const run = byKey && handler.press ? handler.press : handler.run;
    const own = getActionDefinition(id).args;
    run(args ? { ...own, ...args } : own);
    return handler;
}

/** Runs the action with its definition's `args`, and `args` (a command's answers) over them */
export function runAction(
    id: ActionId,
    args?: ActionArgs,
    source: ActionRunSource = "other",
): boolean {
    return runHandler(id, false, args, source) !== null;
}

/** When the key press running an action went down, while it runs (`keyPressTime`) */
let pressTime: number | undefined;

/**
 * When the key that is running an action went down (its event's `timeStamp`, the clock
 * `performance.now()` uses), for an action that times key presses (tap tempo); undefined when no
 * key press is running one, or none said when.
 */
export function keyPressTime(): number | undefined {
    return pressTime;
}

/**
 * Runs the action and returns what to call when its key is let go, or null if it didn't run or
 * doesn't care about release (`useActionHandler`'s `onRelease`). `at` is when the key went down.
 */
export function pressAction(
    id: ActionId,
    source: ActionRunSource = "key",
    at?: number,
): ((reason: ReleaseReason) => void) | null {
    pressTime = at;
    let release: ActionHandler["release"];
    try {
        release = runHandler(id, true, undefined, source)?.release;
    } finally {
        pressTime = undefined;
    }
    const onRelease = release;
    if (!onRelease) return null;
    return (reason) => onRelease(reason);
}

/** Call when a handler's `isEnabled()` result may have changed without a (un)registration. */
export function notifyActionHandlersChanged(): void {
    notify();
}

export function subscribeToActionHandlers(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Calls `listener` with each action's id, and how it was started, just before the action runs. */
export function subscribeToActionRuns(
    listener: (id: ActionId, source: ActionRunSource) => void,
): () => void {
    runListeners.add(listener);
    return () => {
        runListeners.delete(listener);
    };
}

/**
 * Someone tried to run an action that can't run now and says why (`reason`): a key press, a click
 * on its button, or a dimmed palette row. `id` is the palette item's id for the palette.
 */
export function reportRefusedAction(
    id: string,
    source: ActionRunSource,
    reason: string,
): void {
    refusalListeners.forEach((listener) => listener(id, source, reason));
}

/** Calls `listener` for each refused action (`reportRefusedAction`). */
export function subscribeToActionRefusals(
    listener: (id: string, source: ActionRunSource, reason: string) => void,
): () => void {
    refusalListeners.add(listener);
    return () => {
        refusalListeners.delete(listener);
    };
}
