/**
 * Pure helpers for the window's playback controls (ui.md UI-4). The editor
 * owns playback; the window only asks it to run one of its actions, through
 * `window.view3d.requestPlayback`.
 */
import type { View3dPlaybackAction } from "@/view3d/sync/protocol";
import { keyFromEvent } from "@/shortcuts/bindings";
import { currentKeyboardLayout } from "@/shortcuts/keyboardLayout";

/** Actions that last while their key is held: the playback speed keys */
export const HELD_PLAYBACK_ACTIONS: ReadonlySet<View3dPlaybackAction> = new Set(
    ["holdFasterPlayback", "holdSlowerPlayback"],
);

/**
 * The playback action for a key press, using the editor's shortcuts: Space
 * plays or stops, Shift+Space plays from the playhead or pauses, Q
 * and E step a page, Shift+Q and Shift+E a beat, Alt+Q and Alt+E (or Home and
 * End) go to the first and last page, and ] and [ play at double or half
 * speed while held. Keys are named like the editor's (`keyFromEvent`): Q and
 * E are the keys printed Q and E on the user's layout, the rest stay put.
 */
export function playbackActionForKey(event: {
    key?: string;
    code: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    getModifierState?: KeyboardEvent["getModifierState"];
}): View3dPlaybackAction | null {
    if (event.ctrlKey || event.metaKey) return null;
    const key = keyFromEvent(
        {
            key: event.key ?? "",
            code: event.code,
            altKey: event.altKey,
            getModifierState: event.getModifierState?.bind(event),
        },
        currentKeyboardLayout(),
    );
    if (event.altKey) {
        if (event.shiftKey) return null;
        if (key === "Q") return "firstPage";
        if (key === "E") return "lastPage";
        return null;
    }
    switch (key) {
        case "Space":
            return event.shiftKey ? "playPage" : "playPause";
        case "Q":
            return event.shiftKey ? "previousBeat" : "previousPage";
        case "E":
            return event.shiftKey ? "nextBeat" : "nextPage";
        case "Home":
            return event.shiftKey ? null : "firstPage";
        case "End":
            return event.shiftKey ? null : "lastPage";
        case "BracketRight":
            return event.shiftKey ? null : "holdFasterPlayback";
        case "BracketLeft":
            return event.shiftKey ? null : "holdSlowerPlayback";
        default:
            return null;
    }
}
