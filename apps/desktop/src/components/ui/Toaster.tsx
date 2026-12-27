import {
    CheckCircleIcon,
    WarningIcon,
    SealWarningIcon,
    InfoIcon,
    CircleNotchIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast, Toaster as ToasterPrimitive } from "sonner";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { NOTE_TOAST_DURATION_MS } from "./toastDurations";
import {
    FIELD_LAYER_ATTRIBUTE,
    subscribeFieldLayers,
} from "@/components/canvas/fieldLayers";
import { webChannel } from "@/utilities/webBuild";
import { isPlaywrightSession } from "@/utilities/playwrightSession";

// Scenario-only: lets a browser test raise a toast with a button while a modal is open
if (isPlaywrightSession())
    (window as unknown as { __testToast?: typeof toast }).__testToast = toast;

const GAP = 8;
/** Toasts' distance from the window's edges */
const EDGE = 12;
/**
 * FORK-ONLY, lab builds (lab.openmarch.com): the lab's feedback buttons (om-lab's widget) sit 20px
 * from the window's bottom-right corner and are 48px tall, so toasts start 12px above them rather
 * than under them, where testers couldn't read them
 */
export const LAB_FEEDBACK_CLEARANCE = 20 + 48 + 12;
const isLabBuild = webChannel === "lab";
/**
 * Room between a task's bar and a toast below it (#933): a whole touch target, so a finger aimed
 * at the bar's Done can't land on the toast's Undo
 */
export const BELOW_TASK_GAP = 44;
/** A task's bar this close below the toolbar is at the field's top, where the toasts start */
const TOP_BAR_REACH = 96;

/**
 * Where toasts start, given where the toolbar ends and the task bars over the field (in viewport
 * px): just below the toolbar, or below a task's bar at the field's top (the isolation bar with
 * Done, the line tool's card) with a finger's room between, so the toast covers none of its buttons
 * (#933). Pure, for the tests.
 */
export function touchToastTop(
    toolbarBottom: number,
    taskBars: readonly { top: number; bottom: number }[],
): number {
    let top = toolbarBottom + GAP;
    for (const bar of taskBars)
        if (bar.top < toolbarBottom + TOP_BAR_REACH && bar.bottom > 0)
            top = Math.max(top, bar.bottom + BELOW_TASK_GAP);
    return Math.round(top);
}

/**
 * Where toasts start in touch mode: just below the toolbar (or the title bar
 * when there's no toolbar), centred over the field, so they don't cover the
 * timeline, the inspector or their controls at the bottom; below a task's bar at the field's top
 * while one is showing (`touchToastTop`).
 */
function useTouchToastTop(enabled: boolean): number {
    const [top, setTop] = useState(64);
    useEffect(() => {
        if (!enabled) return;
        const measure = () => {
            const anchor =
                document.querySelector("[data-toolbar]") ??
                document.querySelector(".main-app-titlebar");
            if (!anchor) return;
            const bars = Array.from(
                document.querySelectorAll(`[${FIELD_LAYER_ATTRIBUTE}="task"]`),
            )
                // A layer with no room to show is out of the way, as in `fieldLayersIn`
                .filter((el) => getComputedStyle(el).visibility !== "hidden")
                .map((el) => el.getBoundingClientRect())
                .filter((r) => r.width > 0 && r.height > 0);
            setTop(touchToastTop(anchor.getBoundingClientRect().bottom, bars));
        };
        measure();
        const observer =
            typeof ResizeObserver === "undefined"
                ? null
                : new ResizeObserver(measure);
        const anchor = document.querySelector("[data-toolbar]");
        if (anchor && observer) observer.observe(anchor);
        window.addEventListener("resize", measure);
        // A task's bar appearing or going (#933)
        const offLayers = subscribeFieldLayers(measure);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", measure);
            offLayers();
        };
    }, [enabled]);
    return top;
}

/** Whether a Radix dialog is open (they portal to <body>). */
function useDialogOpen(enabled: boolean): boolean {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!enabled) return;
        const check = () =>
            setOpen(
                document.querySelector('[role="dialog"][data-state="open"]') !==
                    null,
            );
        check();
        const observer = new MutationObserver(check);
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["data-state"],
        });
        return () => observer.disconnect();
    }, [enabled]);
    return open;
}

/**
 * Touch mode: a toast never blocks what's under it (taps pass through, except
 * its own buttons, see the CSS below), and a tap on it dismisses it.
 *
 * On click, not pointerdown: sonner removes a dismissed toast about 200 ms
 * later, so a press held longer than that would lose its click. Presses on
 * the toast's own buttons (Undo, Back up) are left to the button, which
 * closes the toast itself.
 */
export function useTapToDismiss(enabled: boolean) {
    useEffect(() => {
        if (!enabled) return;
        const onClick = (event: MouseEvent) => {
            const target = event.target;
            if (
                target instanceof Element &&
                target.closest("[data-sonner-toast] button")
            )
                return;
            const hit = Array.from(
                document.querySelectorAll("[data-sonner-toast]"),
            ).some((el) => {
                const r = el.getBoundingClientRect();
                return (
                    event.clientX >= r.left &&
                    event.clientX <= r.right &&
                    event.clientY >= r.top &&
                    event.clientY <= r.bottom
                );
            });
            if (hit) toast.dismiss();
        };
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [enabled]);
}

/**
 * Compact toasts in the window's bottom-right corner: tight padding, 16px icon, 320px wide (sonner's
 * is 356px), 12px from the edges. There they cover the inspector's bottom, clear of the timeline (it stops
 * at the inspector's edge) and its +; floating above the timeline put them over the field. Sonner swaps in its mobile offset and full
 * width at 600px or narrower (a small window, the web editor), so that offset is 12px too. In a lab
 * build they start above the lab's feedback buttons instead (`LAB_FEEDBACK_CLEARANCE`).
 *
 * Rendered into `<body>`: the app's frame is `position: fixed`, which makes it its own stacking
 * layer, so toasts inside it stayed under a sheet over the app (the web editor's Settings) however
 * high their z-index.
 *
 * A modal's outside-press handling leaves toasts alone (`ignoreToasterInteraction` in the shared
 * Dialog and the Settings sheet), and the toaster sets `pointer-events: auto` against the `none`
 * Radix puts on `<body>` while a modal is open, so a toast's button works over a modal.
 *
 * What this changes (fork #1497): toasts now draw above every modal and its overlay — dialogs,
 * sheets and their dimmed backdrops — in the editor, on the launch page and in the Settings window,
 * where before a modal covered any toast raised while it was open.
 */
export default function Toaster() {
    const isTouch = useIsTouchMode();
    const touchTop = useTouchToastTop(isTouch);
    // With a panel or dialog open, its header (title, close X) is at the top: toasts go to the bottom
    const sidebarPanelOpen = useSidebarModalStore((state) => state.isOpen);
    const dialogOpen = useDialogOpen(isTouch);
    const overlayOpen = sidebarPanelOpen || dialogOpen;
    useTapToDismiss(isTouch);
    const bottom = isLabBuild ? LAB_FEEDBACK_CLEARANCE : EDGE;
    const edges = { top: EDGE, right: EDGE, bottom, left: EDGE };
    return createPortal(
        <ToasterPrimitive
            visibleToasts={6}
            offset={edges}
            mobileOffset={edges}
            // Radix sets `pointer-events: none` on <body> while a modal is open, and the toaster
            // (now in <body>) inherits it, leaving a toast's button visible but dead
            style={
                {
                    "--width": "320px",
                    pointerEvents: "auto",
                } as React.CSSProperties
            }
            {...(isTouch
                ? {
                      position: overlayOpen
                          ? ("bottom-center" as const)
                          : ("top-center" as const),
                      offset: overlayOpen
                          ? { bottom: isLabBuild ? LAB_FEEDBACK_CLEARANCE : 16 }
                          : { top: touchTop },
                      className: "touch-toaster",
                      // Short notes go quickly. Toasts with a button pass their
                      // own longer duration (ACTION_TOAST_DURATION_MS or more),
                      // which wins over this default
                      duration: NOTE_TOAST_DURATION_MS,
                  }
                : {})}
            toastOptions={{
                unstyled: true,
                classNames: {
                    title: "text-body text-text leading-tight",
                    description: "text-sub text-text-subtitle leading-tight",
                    // The toast wraps: with two buttons (a `cancel` beside the action), or a text and button
                    // too long to share one line, the text keeps the first line and the buttons go on their
                    // own line underneath (#805: "Stop at the end of Page 5" squeezed the text into a column)
                    toast: "px-12 py-8 flex flex-wrap items-start gap-8 bg-modal rounded-6 border border-stroke font-sans w-full backdrop-blur-md shadow-modal",
                    // By the first line of text, however many lines it wraps to or a description adds
                    // (16 px in its 17.5 px line, a pixel low to sit on the letters rather than the line box)
                    icon: "mt-[2px]",
                    // The text's own one-line width, at most the row beside the icon (16 px and the 8 px
                    // gap, with room to spare so rounding never wraps it) or the whole row without one. So
                    // a button stays beside the text only when text and button fit on one line; a longer
                    // text fills its row and wraps there, and the button goes underneath (a long message
                    // beside "Show in folder" made a narrow column of text). Sonner renders the cancel as
                    // `[data-cancel]`; with one the text always fills its row
                    content:
                        "min-w-0 grow basis-auto max-w-[calc(100%-32px)] [[data-sonner-toast]:not(:has([data-icon]))_&]:max-w-full [[data-sonner-toast]:has([data-cancel])_&]:basis-[calc(100%-32px)] [[data-sonner-toast]:has([data-cancel]):not(:has([data-icon]))_&]:basis-full",
                    // The action keeps to one line: at the right end of the text's line when both fit,
                    // otherwise on its own line under the text, still at the right. Its padding is for the hover
                    // and focus ring; -my-2 keeps it to a line of text's height, so it lines up with the text
                    actionButton:
                        "[[data-sonner-toast]:not(:has([data-cancel]))_&]:ml-auto shrink-0 -my-2 whitespace-nowrap rounded-6 px-6 py-2 text-body text-accent hover:underline focus-visible:outline-none focus-visible:ring focus-visible:ring-accent",
                    // A second, quieter button before the action (sonner's `cancel`); it starts the
                    // buttons' line and pushes both to the right
                    cancelButton:
                        "ml-auto shrink-0 -my-2 whitespace-nowrap rounded-6 px-6 py-2 text-body text-text hover:underline focus-visible:outline-none focus-visible:ring focus-visible:ring-accent",
                },
            }}
            icons={{
                success: <CheckCircleIcon size={16} className="text-green" />,
                info: <InfoIcon size={16} className="text-text" />,
                warning: <WarningIcon size={16} className="text-yellow" />,
                error: <SealWarningIcon size={16} className="text-red" />,
                loading: <CircleNotchIcon size={16} className="text-text" />,
            }}
        />,
        document.body,
    );
}
