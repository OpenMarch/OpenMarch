/**
 * The 3D View window's keyboard shortcuts (#1499), on the app's shortcut registry. The window
 * reads the same bindings as the editor (the defaults and the user's overrides, which reach it
 * live from Settings through localStorage) and runs two kinds of action on them:
 *
 * - the editor's playback, page, undo, save and metronome actions (`VIEW3D_PLAYBACK_ACTIONS`),
 *   which it asks the editor to run over `view3d:playback-request` (ADR 0010 D-4);
 * - its own `view3d` actions (fullscreen, the crowd, the cameras, following…), whose handlers the
 *   overlay and the camera rig register with `useActionHandler`.
 *
 * No other action runs here: the field's keys (the arrows nudge marchers) are the editor's.
 */
import { useEffect, useMemo } from "react";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { layerIsOpen, readShortcutContext } from "@/shortcuts/context";
import type { ActionId } from "@/shortcuts/definitions";
import {
    buildKeymap,
    compileKeymap,
    resolveKeyEvent,
    runsInView3d,
    type ShortcutOverrides,
} from "@/shortcuts/keymap";
import {
    actionIgnoresRepeat,
    isActionEnabled,
    pressAction,
    registerActionHandler,
    type ReleaseReason,
} from "@/shortcuts/registry";
import {
    VIEW3D_PLAYBACK_ACTIONS,
    type View3dPlaybackAction,
} from "@/view3d/sync/protocol";

/** Actions that last while their key is held: the playback speed keys */
const HELD: ReadonlySet<View3dPlaybackAction> = new Set([
    "holdFasterPlayback",
    "holdSlowerPlayback",
]);

/** Actions a held key runs again on each repeat: stepping and undoing. The rest run once */
const REPEATS: ReadonlySet<View3dPlaybackAction> = new Set([
    "previousPage",
    "nextPage",
    "firstPage",
    "lastPage",
    "previousBeat",
    "nextBeat",
    "nextPlaybackSpeed",
    "previousPlaybackSpeed",
    "performUndo",
    "performRedo",
]);

/**
 * True while a held key's repeat is running an action. The editor is told, so it can skip the
 * repeat as it does for its own keys (undo while one is still running)
 */
let repeating = false;

/** True when a key press is meant for a text field or an open menu (Space and Enter choose there) */
function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
        target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        !!target.closest('[role="menu"]')
    );
}

/** Registers the editor's actions the window sends on, each asking the editor to run it */
function useEditorActions() {
    useEffect(() => {
        const offs = VIEW3D_PLAYBACK_ACTIONS.map((action) =>
            registerActionHandler(action, {
                run: () =>
                    repeating
                        ? window.view3d.requestPlayback(action, false, true)
                        : window.view3d.requestPlayback(action),
                // The window can't see the editor's mode or state, so the editor decides: it
                // ignores what it wouldn't run (Alt+Space's playOn in Basic), and the key is
                // still taken here, as the old hard-coded keys were
                isEnabled: () => true,
                ignoresRepeat: () => !REPEATS.has(action),
                release: HELD.has(action)
                    ? () => window.view3d.requestPlayback(action, true)
                    : undefined,
            }),
        );
        return () => offs.forEach((off) => off());
    }, []);
}

/** Mount once in the 3D View window. Uses the saved overrides unless given some */
export default function View3dShortcuts({
    overrides,
}: {
    overrides?: ShortcutOverrides;
}) {
    useEditorActions();
    const savedOverrides = useShortcutOverridesStore((s) => s.overrides);
    const activeOverrides = overrides ?? savedOverrides;
    const compiled = useMemo(
        () =>
            compileKeymap(
                buildKeymap(activeOverrides).filter((entry) =>
                    runsInView3d(entry.id, entry.scope),
                ),
            ),
        [activeOverrides],
    );

    useEffect(() => {
        // Held keys by physical key, let go on keyup or when the window loses focus
        const held = new Map<string, (reason: ReleaseReason) => void>();
        const releaseAll = () => {
            const releases = [...held.values()];
            held.clear();
            releases.forEach((release) => release("lost"));
        };
        const onKeyUp = (event: KeyboardEvent) => {
            const release = held.get(event.code);
            if (!release) return;
            held.delete(event.code);
            release("keyup");
        };
        // In the capture phase, ahead of the focused control, so Space never also presses a
        // button. Escape is a menu's or a list's while one is open (Radix closes it)
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing) return;
            if (event.key === "Escape" && layerIsOpen()) return;
            const context = readShortcutContext();
            if (isTypingTarget(event.target)) context.inTextInput = true;
            const entry = resolveKeyEvent(
                event,
                compiled,
                context,
                (id: ActionId) => isActionEnabled(id),
            );
            if (!entry) return;
            event.preventDefault();
            if (
                event.repeat &&
                (entry.ignoreRepeat || actionIgnoresRepeat(entry.id))
            )
                return;
            // A second press of a held key (no keyup seen) lets go of the first
            held.get(event.code)?.("lost");
            held.delete(event.code);
            repeating = event.repeat;
            try {
                const release = pressAction(entry.id, "key", event.timeStamp);
                if (release) held.set(event.code, release);
            } finally {
                repeating = false;
            }
        };
        window.addEventListener("keydown", onKeyDown, { capture: true });
        window.addEventListener("keyup", onKeyUp);
        window.addEventListener("blur", releaseAll);
        return () => {
            window.removeEventListener("keydown", onKeyDown, {
                capture: true,
            });
            window.removeEventListener("keyup", onKeyUp);
            window.removeEventListener("blur", releaseAll);
            releaseAll();
        };
    }, [compiled]);

    return null;
}
