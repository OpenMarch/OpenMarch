import clsx from "clsx";
import { heldKeysOf } from "@/input/modifierRoles";
import { editorPartOf } from "./menuFocus";
import { holdGesture, type HeldGesture } from "../field/heldGesture";
import { Tip } from "@/components/ui/Tip";
import tolgee from "@/global/singletons/Tolgee";
import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import {
    lockedAxis,
    SCRUB_SLOP_PX,
    type ScrubAxis,
    type ScrubMove,
} from "./scrub";

export type { ScrubMove };

type PointerEventNative = globalThis.PointerEvent;

const CURSORS: Record<ScrubAxis | "both", string> = {
    x: "ew-resize",
    y: "ns-resize",
    both: "move",
};

/**
 * A number in the floating editor (08-shape-system-ux.md, "Numbers you can type or drag"):
 * click it to type over it (Enter or clicking away applies, Esc cancels), or drag it to change it.
 * It lights up while dragged, and its cursor shows which way it drags. A two-way number (a box's
 * size) locks to the first direction moved. The value itself is the parent's: it hears the drag
 * and the typing and works out what they mean.
 */
/** The event a number takes to open for typing: Tab from the number before (review of #459) */
const TYPE_INTO = "scrub-number-type";

/**
 * Marks an editor button that throws the shape away (Discard): pressed while a number is being
 * typed, it drops what's typed rather than applying it, and is never blocked by a bad value
 */
const DROPS_TYPED = "data-drops-typed";

/** A press's click can follow its release by this long (a finger's comes in a later task) */
const CLICK_AFTER_RELEASE_MS = 700;

/**
 * Keeps a refused press from doing anything in the editor: it starts no drag of the control it's
 * on (another number, −/+), and its click presses no button. Only that press: one that ends
 * without a click (cancelled, or slid off the button) mustn't block a later click. The field
 * still hears the press on its way down, so a second finger can make it a pinch. Returns the
 * stop.
 */
function blockPress(press: PointerEventNative, target: Element): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The box keeps the focus, to fix what's typed
    press.preventDefault();
    const blockDown = (e: Event) => e.stopPropagation();
    const blockClick = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();
        stop();
    };
    const onEnd = (e: PointerEventNative) => {
        if (e.pointerId !== press.pointerId) return;
        if (e.type === "pointercancel") stop();
        else timer = setTimeout(stop, CLICK_AFTER_RELEASE_MS);
    };
    const stop = () => {
        clearTimeout(timer);
        target.removeEventListener("pointerdown", blockDown);
        document.removeEventListener("click", blockClick, true);
        document.removeEventListener("pointerup", onEnd, true);
        document.removeEventListener("pointercancel", onEnd, true);
    };
    target.addEventListener("pointerdown", blockDown);
    document.addEventListener("click", blockClick, true);
    document.addEventListener("pointerup", onEnd, true);
    document.addEventListener("pointercancel", onEnd, true);
    return stop;
}

export function ScrubNumber({
    display,
    editText = display,
    axis,
    label,
    testId,
    onScrubStart,
    onScrub,
    onScrubEnd,
    onType,
    onSnap,
    onTyping,
}: {
    /** What the number shows */
    display: string;
    /** What typing starts from; the display by default */
    editText?: string;
    axis: ScrubAxis | "both";
    /** Its name for people and screen readers: "Side-to-side spacing" */
    label: string;
    testId?: string;
    onScrubStart: () => void;
    onScrub: (move: ScrubMove) => void;
    /** The drag ended: kept, or cancelled (the pointer was lost) */
    onScrubEnd: (keep: boolean) => void;
    /** Applies typed text; false keeps it open to fix */
    onType: (text: string) => boolean;
    /**
     * While the number shows as about so much: a small "≈" button before it puts it on the
     * nearest half step (owner on #459). The number itself types and drags as any other.
     */
    onSnap?: () => void;
    /** It opened for typing (true) or closed (false); false too if it goes while open */
    onTyping?: (typing: boolean) => void;
}) {
    const press = useRef<{
        x: number;
        y: number;
        axis: ScrubAxis | null;
        dragging: boolean;
        /** The held roles, from the press; a role key mid-drag scrubs again where it is */
        held: HeldGesture<{ dx: number; dy: number }>;
    } | null>(null);
    const [dragging, setDragging] = useState(false);
    const [typing, setTyping] = useState<string | null>(null);
    // The typed text was refused (Enter, or a press on the editor): the box says so until edited
    const [refused, setRefused] = useState(false);
    const refusalId = useId();
    const wrapper = useRef<HTMLSpanElement>(null);
    // Tab from the number before opens this one for typing, whatever it shows (review of #459)
    const idle = typing === null;
    // Unmounted mid-drag: stop following the keyboard
    useEffect(() => () => press.current?.held.end(), []);
    const typingNow = typing !== null;
    // Whether anything was typed since it opened: one left as it opened applies nothing, so a −
    // or + pressed meanwhile isn't undone by the old number when it closes (sim study of #1190)
    const changed = useRef(false);
    useEffect(() => {
        if (typingNow) changed.current = false;
        setRefused(false);
    }, [typingNow]);
    const heard = useRef(onTyping);
    heard.current = onTyping;
    useEffect(() => {
        if (!typingNow) return;
        heard.current?.(true);
        return () => heard.current?.(false);
    }, [typingNow]);
    useEffect(() => {
        const el = wrapper.current;
        if (!el || !idle) return;
        const open = () => setTyping(editText);
        el.addEventListener(TYPE_INTO, open);
        return () => el.removeEventListener(TYPE_INTO, open);
    }, [idle, editText]);

    // A press on the editor's other controls doesn't take focus (`keepFocus`, so Enter still
    // places the shape), so the box never blurs: it applies what was typed first, as Enter does
    // (#878). The editor's menus count as the editor, from either side: a group's number is in
    // one. A value that doesn't apply stays in the box, marked, and the press does nothing; except
    // Discard (`DROPS_TYPED`), which drops the typed text and always goes ahead: a tablet has no
    // Escape to get out (owner review of #1704)
    const typed = useRef<string | null>(null);
    typed.current = typing;
    const typedApplies = useRef(onType);
    typedApplies.current = onType;
    useEffect(() => {
        if (!typingNow) return;
        let stopBlock: (() => void) | null = null;
        const onPress = (e: PointerEventNative) => {
            stopBlock?.();
            stopBlock = null;
            const own = wrapper.current;
            const target = e.target;
            if (
                !own ||
                !(target instanceof Element) ||
                own.contains(target) ||
                !editorPartOf(own) ||
                !editorPartOf(target)
            )
                return;
            const text = typed.current;
            if (text === null || !changed.current) return;
            if (target.closest(`[${DROPS_TYPED}]`)) {
                setTyping(null);
                return;
            }
            if (typedApplies.current(text)) {
                setTyping(null);
                return;
            }
            setRefused(true);
            // Only the main button drags and clicks: a middle button still pans the field
            if (e.button === 0) stopBlock = blockPress(e, target);
        };
        document.addEventListener("pointerdown", onPress, true);
        return () => {
            document.removeEventListener("pointerdown", onPress, true);
            stopBlock?.();
        };
    }, [typingNow]);

    if (typing !== null) {
        const apply = () => {
            if (!changed.current || onType(typing)) setTyping(null);
            else setRefused(true);
        };
        /** Tab and Shift+Tab: apply this one and type into the next or previous number */
        const tabTo = (step: 1 | -1) => {
            if (changed.current && !onType(typing)) return;
            const own = wrapper.current;
            const all = [
                ...(own
                    ?.closest("[data-shape-editor]")
                    ?.querySelectorAll<HTMLElement>("[data-scrub-number]") ??
                    []),
            ];
            const next = own ? all[all.indexOf(own) + step] : undefined;
            setTyping(null);
            // After this one closes, the next opens for typing: never a click, which a "≈"
            // number's snap button would take (review of #459)
            requestAnimationFrame(() =>
                next?.dispatchEvent(new Event(TYPE_INTO)),
            );
        };
        return (
            <span ref={wrapper} data-scrub-number className="relative">
                <input
                    autoFocus
                    aria-label={label}
                    aria-invalid={refused || undefined}
                    aria-describedby={refused ? refusalId : undefined}
                    data-testid={testId && `${testId}-input`}
                    // Being typed: a menu round it leaves Esc to it
                    data-editing
                    className={clsx(
                        "rounded-4 bg-fg-1 text-sub text-text w-[5ch] border px-2 text-center tabular-nums outline-none",
                        refused ? "border-red" : "border-accent",
                    )}
                    style={{ width: `${Math.max(typing.length, 3) + 1}ch` }}
                    value={typing}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                        changed.current = true;
                        setRefused(false);
                        setTyping(e.currentTarget.value);
                    }}
                    onBlur={apply}
                    onKeyDown={(e) => {
                        // The number's own keys: the shape tool doesn't see them
                        e.stopPropagation();
                        if (e.key === "Enter") apply();
                        else if (e.key === "Escape") setTyping(null);
                        else if (e.key === "Tab") {
                            e.preventDefault();
                            tabTo(e.shiftKey ? -1 : 1);
                        }
                    }}
                />
                {refused && (
                    // Below the box, over the field: the bar keeps its size
                    <span
                        id={refusalId}
                        role="alert"
                        data-testid={testId && `${testId}-refused`}
                        className="rounded-4 border-red bg-bg-1 text-sub text-red absolute top-full left-1/2 z-10 mt-4 -translate-x-1/2 border px-6 py-2 whitespace-nowrap"
                    >
                        {typing.trim() === ""
                            ? tolgee.t(
                                  "shapes.edit.typedEmpty",
                                  "{label}: type a number",
                                  { label },
                              )
                            : tolgee.t(
                                  "shapes.edit.typedRefused",
                                  "{label}: can't use “{text}”",
                                  { label, text: typing.trim() },
                              )}
                    </span>
                )}
            </span>
        );
    }

    const down = (e: PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        // A press doesn't take the focus, so Enter still places the shape afterwards; Tab
        // reaches the number for typing
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press.current?.held.end();
        const p = {
            x: e.clientX,
            y: e.clientY,
            axis: axis === "both" ? null : axis,
            dragging: false,
            held: holdGesture<{ dx: number; dy: number }>(
                heldKeysOf(e),
                (last, roles) => {
                    if (press.current === p && p.axis)
                        onScrub({ ...last, axis: p.axis, roles });
                },
            ),
        };
        press.current = p;
    };
    const move = (e: PointerEvent<HTMLButtonElement>) => {
        const p = press.current;
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        const keys = heldKeysOf(e);
        if (!p.dragging) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < SCRUB_SLOP_PX) {
                p.held.move(keys, null);
                return;
            }
            p.dragging = true;
            setDragging(true);
            onScrubStart();
        }
        p.axis = lockedAxis(p.axis, dx, dy) ?? p.axis;
        const roles = p.held.move(keys, p.axis ? { dx, dy } : null);
        if (p.axis) onScrub({ dx, dy, axis: p.axis, roles });
    };
    const up = (keep: boolean) => {
        const p = press.current;
        press.current = null;
        if (!p) return;
        p.held.end();
        if (p.dragging) {
            setDragging(false);
            onScrubEnd(keep);
        } else if (keep) setTyping(editText);
    };

    return (
        <span ref={wrapper} data-scrub-number>
            {onSnap && (
                <Tip
                    label={tolgee.t(
                        "shapes.edit.snapTip",
                        "Snap to the nearest half step",
                    )}
                >
                    <button
                        type="button"
                        aria-label={tolgee.t(
                            "shapes.edit.snapLabel",
                            "{label}: snap to the nearest half step",
                            { label },
                        )}
                        data-testid={testId && `${testId}-snap`}
                        className="rounded-4 text-text/60 hover:bg-text/10 hover:text-accent min-h-24 px-2"
                        onClick={onSnap}
                        onKeyDown={(e) => {
                            // Enter places the shape and Space plays: here they press this
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                onSnap();
                            }
                        }}
                    >
                        ≈
                    </button>
                </Tip>
            )}
            <Tip
                label={tolgee.t(
                    "shapes.edit.scrubTip",
                    "{label}: click to type, drag to change",
                    { label },
                )}
            >
                <button
                    type="button"
                    aria-label={
                        onSnap
                            ? tolgee.t(
                                  "shapes.edit.aboutValue",
                                  "{label}: about {value}",
                                  {
                                      label,
                                      value: display,
                                  },
                              )
                            : label
                    }
                    data-testid={testId}
                    data-scrub-number
                    className={clsx(
                        "rounded-4 min-h-24 px-4 tabular-nums select-none",
                        dragging
                            ? "bg-accent text-text-invert"
                            : "hover:bg-text/10 hover:text-accent",
                    )}
                    style={{ cursor: CURSORS[axis], touchAction: "none" }}
                    onPointerDown={down}
                    onPointerMove={move}
                    onPointerUp={() => up(true)}
                    onPointerCancel={() => up(false)}
                    onLostPointerCapture={() => up(true)}
                    onClick={(e) => {
                        // Not a pointer (a script, a screen reader): type into it
                        if (e.detail === 0) setTyping(editText);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            setTyping(editText);
                        }
                    }}
                >
                    {display}
                </button>
            </Tip>
        </span>
    );
}
