/**
 * Guards for the timeline's raw window key listeners (G, Shift+Z, Esc), which sit outside the
 * app's shortcut actions and so must check for themselves what owns the key, and the timeline's
 * rules for the shortcut dispatcher (`shortcuts/ShortcutDispatcher.tsx`).
 */

/**
 * A popover, menu or dialog is open: its keys (Esc above all) are its own, and nothing else's.
 * Tooltips share Radix's popper wrapper but take no keys, so a hovered tooltip doesn't count.
 */
export const overlayOpen = () =>
    Array.from(
        document.querySelectorAll("[data-radix-popper-content-wrapper]"),
    ).some((wrapper) => wrapper.querySelector('[role="tooltip"]') === null) ||
    document.querySelector(
        '[role="menu"], [role="dialog"][data-state="open"], [role="alertdialog"]',
    ) !== null;

/** The key goes to a text field */
export const isTyping = (target: EventTarget | null) =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Key presses whose default a move control cancelled but whose app shortcut still runs */
const keepsShortcut = new WeakSet<Event>();

/**
 * Whether the app's shortcuts still run a key press whose default was cancelled: Space on a move
 * control (`spaceStaysPlay`). The shortcut dispatcher skips any other cancelled key press.
 */
export const shortcutStillRuns = (event: Event) => keepsShortcut.has(event);

/** Cancels a key press's default (pressing the focused button) and lets the app's shortcut still run it */
export const keepShortcut = (event: {
    readonly nativeEvent: Event;
    preventDefault: () => void;
}) => {
    event.preventDefault();
    keepsShortcut.add(event.nativeEvent);
};

/**
 * Space always plays (docs/timeline/ui.md UI-14, round-2 review): on the move controls (a clip,
 * its ⋯ button, the Move card, the isolation bar) Space doesn't also press the focused button or
 * radio. Its default (a click on key up) is cancelled on key down and key up; the key still goes
 * on to the app's Play shortcut. Text fields keep their Space. For `onKeyDown` and `onKeyUp`.
 */
export const spaceStaysPlay = (event: {
    readonly key: string;
    readonly target: EventTarget | null;
    readonly nativeEvent?: Event;
    preventDefault: () => void;
}) => {
    if (event.key !== " " || isTyping(event.target)) return;
    event.preventDefault();
    if (event.nativeEvent) keepsShortcut.add(event.nativeEvent);
};

type KeyFields = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey">;

/**
 * An arrow key, with any modifier: the keys of the app's nudge shortcuts (the
 * `moveSelectedMarchers*` actions in `shortcuts/definitions.ts`). Numpad arrows count too.
 */
export const isNudgeKey = (event: KeyFields): boolean =>
    event.key.startsWith("Arrow") || event.code.startsWith("Arrow");

/** Focus is on a timeline move control: a clip, its ⋯ button or name field, the Move card or the isolation bar */
const onMoveControl = (focused: Element | null) =>
    focused?.closest("[data-timeline-own-keys]") != null;

/**
 * The `data-timeline-own-keys` value for a plain button whose Space presses it too (the
 * inspector's hold line buttons; pre-merge review): Space doesn't play there.
 */
export const OWN_KEYS_WITH_SPACE = "with-space";

const takesSpace = (focused: Element | null) =>
    focused
        ?.closest("[data-timeline-own-keys]")
        ?.getAttribute("data-timeline-own-keys") === OWN_KEYS_WITH_SPACE;

const isPlainSpace = (event: KeyFields) =>
    event.key === " " && !event.ctrlKey && !event.metaKey;

/**
 * Whether a key belongs to the focused timeline move control (UI-14 round-2 review): on a clip,
 * its ⋯ button or name field, the Move card or the isolation bar (`data-timeline-own-keys`),
 * Enter activates the control and the arrows work it or do nothing, as anywhere else on a web
 * page. The app's shortcuts skip these keys there: Enter would create a shape, the arrows would
 * nudge the selected marchers unseen. Space isn't one: it still plays, except on a
 * button marked `OWN_KEYS_WITH_SPACE`, which Space presses.
 */
export const isTimelineOwnKey = (
    event: KeyFields,
    focused: Element | null,
): boolean =>
    onMoveControl(focused) &&
    (event.key === "Enter" ||
        isNudgeKey(event) ||
        (isPlainSpace(event) && takesSpace(focused)));

/**
 * Whether the app's nudge actions are off (code review): on a move control no key moves the
 * selected marchers, whichever keys a user bound them to; other shortcuts on those keys still run.
 */
export const skipsAppNudge = (focused: Element | null): boolean =>
    onMoveControl(focused);

/**
 * Marks the timeline, whose clips, cues and flags may be what Delete is meant for. `"transport"` on
 * its row of page and playback buttons: they hold nothing to delete, so using them doesn't count.
 */
export const TIMELINE_AREA_ATTRIBUTE = "data-timeline-area";

const TIMELINE_PARTS = `[${TIMELINE_AREA_ATTRIBUTE}], [data-timeline-own-keys]`;
/** Menus, popovers and dialogs, drawn outside whatever opened them */
const LAYERS =
    '[data-radix-popper-content-wrapper], [role="menu"], [role="dialog"], [role="alertdialog"]';

/**
 * Whether a press or a focus on `target` puts the keyboard in the timeline (true) or takes it out
 * (false); undefined where it says neither: in a menu or dialog, which either can open, or on the
 * transport.
 */
export const entersTimeline = (
    target: EventTarget | null,
): boolean | undefined => {
    if (!(target instanceof Element)) return undefined;
    const part = target.closest(TIMELINE_PARTS);
    if (part?.getAttribute(TIMELINE_AREA_ATTRIBUTE) === "transport")
        return undefined;
    if (part) return true;
    return target.closest(LAYERS) ? undefined : false;
};
