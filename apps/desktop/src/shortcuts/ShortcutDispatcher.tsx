import { useEffect, useMemo } from "react";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import {
    entersTimeline,
    isTimelineOwnKey,
    shortcutStillRuns,
    skipsAppNudge,
} from "@/components/timeline/timelineHotkeys";
import { layerIsOpen, readShortcutContext } from "./context";
import {
    buildKeymap,
    compileKeymap,
    resolveKeyEvent,
    type ShortcutOverrides,
} from "./keymap";
import {
    ACTIONS,
    CUE_LANE_KEY_ATTRIBUTE,
    NUDGE_ACTION_IDS,
    type ActionId,
} from "./definitions";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { CLICK_FOCUS_ATTRIBUTE } from "@/utilities/clickFocus";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import {
    actionDisabledReason,
    actionIgnoresRepeat,
    hasActionHandler,
    isActionEnabled,
    notifyRefusedPress,
    reportRefusedAction,
    pressAction,
    type ReleaseReason,
} from "./registry";

const NUDGE_IDS: ReadonlySet<ActionId> = new Set(NUDGE_ACTION_IDS);

/** The single keydown listener for all app shortcuts. Mount once. Uses the saved overrides unless given some. */
export default function ShortcutDispatcher({
    overrides,
}: {
    overrides?: ShortcutOverrides;
}) {
    const savedOverrides = useShortcutOverridesStore((s) => s.overrides);
    const activeOverrides = overrides ?? savedOverrides;
    const compiled = useMemo(
        () => compileKeymap(buildKeymap(activeOverrides)),
        [activeOverrides],
    );

    useEffect(() => {
        // Actions that last while their key is held (the playback speed keys), by physical key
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
        // Read before anything handles the press: Escape closes an open menu or list (Radix),
        // and by the time the press reaches this dispatcher the layer may be gone, so the same
        // Escape would also cancel the shape tool (sims, round 7)
        let layerOpenAtPress = false;
        // Whether a pointer pressed since the last key: focus a menu hands back after a click
        // can still match :focus-visible, but that control wasn't reached by keyboard
        let pointerSinceKey = false;
        let pointerBeforePress = false;
        // Whether the timeline was the last thing pressed or focused. Deleting a clip or a cue takes
        // its focus with it, so focus alone would hand the next Delete to the field's performers
        let timelineUsedLast = entersTimeline(document.activeElement) ?? false;
        const noteTimelineUse = (event: Event) => {
            timelineUsedLast = entersTimeline(event.target) ?? timelineUsedLast;
        };
        const onPointerDownCapture = (event: Event) => {
            pointerSinceKey = true;
            noteTimelineUse(event);
        };
        const onKeyDownCapture = (event: KeyboardEvent) => {
            layerOpenAtPress = event.key === "Escape" && layerIsOpen();
            pointerBeforePress = pointerSinceKey;
            pointerSinceKey = false;
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && layerOpenAtPress) return;
            const focused = document.activeElement;
            if (
                (event.key === " " || event.key === "Enter") &&
                focused instanceof HTMLElement &&
                focused.matches(":focus-visible")
            ) {
                // Keep Space on the keyboard-focused shape tool controls.
                if (event.key === " " && focused.closest("[data-shape-ui]"))
                    return;
                // A keyboard-focused floating editor control owns plain Space and Enter, unless
                // it hands the key back (Enter on the interval group button places the shape)
                if (
                    !shortcutStillRuns(event) &&
                    !event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey &&
                    !pointerBeforePress &&
                    !focused.hasAttribute(CLICK_FOCUS_ATTRIBUTE) &&
                    focused.closest("[data-shape-editor]")
                )
                    return;
            }
            if (
                (event.defaultPrevented && !shortcutStillRuns(event)) ||
                event.isComposing
            )
                return;
            const context = readShortcutContext();
            // A focused cue in a cue lane (#1493): a key of the `cueLane` scope is the cue's,
            // run or refused, and never falls through to the field's action on the same key
            // (Alt+arrows nudge marchers everywhere else)
            const laneOwnsKey =
                focused?.closest(`[${CUE_LANE_KEY_ATTRIBUTE}]`) != null &&
                resolveKeyEvent(
                    event,
                    compiled,
                    context,
                    (id) => ACTIONS[id].scope === "cueLane",
                ) !== undefined;
            // UI-14 round-2 review: Enter and the arrows on the timeline's move controls are
            // theirs; Space still plays
            if (!laneOwnsKey && isTimelineOwnKey(event, focused)) return;
            const tempoMode = useTempoModeStore.getState().on;
            // No nudge on a timeline move control (code review). While the Field panel is
            // open (#824) the drill's canvas keys are off: a line key that can't run now
            // (H with nothing picked, X on another tab) must not fall through to the
            // drill command on the same key. Edit music's own keys work only in it
            const available = (id: ActionId) => {
                const { scope } = ACTIONS[id];
                if (laneOwnsKey || scope === "cueLane")
                    return laneOwnsKey && scope === "cueLane";
                if (scope === "tempo" && !tempoMode) return false;
                // Delete is the field's only: not the timeline's, nor an open menu's or popover's
                if (
                    id === "deleteSelectedMarchers" &&
                    (timelineUsedLast || layerIsOpen())
                )
                    return false;
                return (
                    !(NUDGE_IDS.has(id) && skipsAppNudge(focused)) &&
                    !(
                        (scope === "canvas" || scope === "drawing") &&
                        fieldEditMode.isActive()
                    )
                );
            };
            const entry = resolveKeyEvent(
                event,
                compiled,
                context,
                (id) => isActionEnabled(id) && available(id),
            );
            if (!entry) {
                // Nothing runs, but the key is the command's that would run here, which can't
                // now and says why: its button, if it's on screen, shows the reason briefly,
                // instead of a toast. With no button to show it, the key is left alone
                const refused = resolveKeyEvent(
                    event,
                    compiled,
                    context,
                    (id) => available(id) && hasActionHandler(id),
                );
                const reason = refused
                    ? actionDisabledReason(refused.id)
                    : undefined;
                if (refused && reason !== undefined && !event.repeat)
                    reportRefusedAction(refused.id, "key", reason);
                if (
                    (refused &&
                        reason !== undefined &&
                        // A held key keeps it lit
                        notifyRefusedPress(refused.id)) ||
                    laneOwnsKey
                )
                    event.preventDefault();
                return;
            }
            event.preventDefault();
            if (
                event.repeat &&
                (entry.ignoreRepeat || actionIgnoresRepeat(entry.id))
            )
                return;
            // A second press of a held key (no keyup seen) lets go of the first
            held.get(event.code)?.("lost");
            held.delete(event.code);
            const release = pressAction(entry.id, "key", event.timeStamp);
            if (release) held.set(event.code, release);
        };
        window.addEventListener("pointerdown", onPointerDownCapture, true);
        window.addEventListener("focusin", noteTimelineUse, true);
        window.addEventListener("keydown", onKeyDownCapture, true);
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);
        window.addEventListener("blur", releaseAll);
        return () => {
            window.removeEventListener(
                "pointerdown",
                onPointerDownCapture,
                true,
            );
            window.removeEventListener("focusin", noteTimelineUse, true);
            window.removeEventListener("keydown", onKeyDownCapture, true);
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("keyup", onKeyUp);
            window.removeEventListener("blur", releaseAll);
            releaseAll();
        };
    }, [compiled]);

    return null;
}
