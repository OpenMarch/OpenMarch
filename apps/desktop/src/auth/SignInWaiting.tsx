/**
 * What a panel shows while the user signs in in their browser: what to do,
 * and ways out when nothing comes back (the browser didn't open, or its
 * "Open OpenMarch?" prompt was dismissed). Shared by Mobile export and the
 * report drawer.
 *
 * `className` adjusts the spacing for a panel: Mobile export's is short at
 * the smallest window sizes, so it trims the space around the view.
 *
 * The view replaces the Sign in button that opened it, so it takes focus
 * (its heading) and gives it back to that panel's Sign in button
 * (`data-sign-in`) when it goes, instead of leaving it on the page. With
 * both panels open, both show the view; only the one whose Sign in was
 * pressed moves focus.
 */
import { useEffect, useRef } from "react";
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { ArrowSquareOutIcon, CopyIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { twMerge } from "tailwind-merge";
import { useAuth } from "@/auth/useAuth";

/** How long a closed view waits for its panel's Sign in button to return. */
const RESTORE_FOCUS_WAIT_MS = 30_000;

/** The elements around the Sign in button pressed last. */
let pressedIn: WeakSet<Element> | null = null;
if (typeof document !== "undefined")
    document.addEventListener(
        "click",
        (event) => {
            const target = event.target as Element | null;
            const button = target?.closest?.("[data-sign-in]");
            if (!button) return;
            pressedIn = new WeakSet();
            for (let el: Element | null = button; el; el = el.parentElement)
                pressedIn.add(el);
        },
        // Before the panel swaps the button out
        true,
    );

/**
 * Focuses the panel's Sign in button once it's back (the panel may show
 * "Checking sign-in" first), unless focus has gone somewhere else.
 */
function restoreFocus(panel: Element) {
    const tryFocus = () => {
        const focused = document.activeElement;
        if (focused && focused !== document.body) return true;
        const button = panel.querySelector<HTMLElement>("[data-sign-in]");
        button?.focus();
        return !!button;
    };
    // After this view is gone and the panel has drawn what replaces it
    requestAnimationFrame(() => {
        if (tryFocus()) return;
        const observer = new MutationObserver(() => {
            if (tryFocus()) stop();
        });
        const timer = setTimeout(() => stop(), RESTORE_FOCUS_WAIT_MS);
        const stop = () => {
            observer.disconnect();
            clearTimeout(timer);
        };
        observer.observe(panel, { childList: true, subtree: true });
    });
}

export function SignInWaiting({ className }: { className?: string }) {
    const { t } = useTranslate();
    const { login, cancelSignIn, signInUrl } = useAuth();
    const headingRef = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        const heading = headingRef.current;
        const panel = heading?.parentElement?.parentElement;
        // Not pressed here (the other panel's Sign in): leave focus there
        if (!heading || !panel || (pressedIn && !pressedIn.has(panel))) return;
        heading.focus();
        return () => restoreFocus(panel);
    }, []);

    const copyLink = async () => {
        if (!signInUrl) return;
        try {
            await navigator.clipboard.writeText(signInUrl);
            toast.success(t("auth.waiting.linkCopied"));
        } catch {
            toast.error(t("auth.waiting.copyFailed"));
        }
    };

    return (
        <section
            className={twMerge(
                "mx-auto flex max-w-[28rem] flex-col gap-16 px-24 py-48",
                className,
            )}
        >
            <h1 ref={headingRef} tabIndex={-1} className="text-h4 outline-none">
                <T keyName="auth.waiting.heading" />
            </h1>
            <p className="text-body text-text-subtitle">
                <T keyName="auth.waiting.body" />
            </p>
            <div className="flex flex-wrap gap-8">
                <Button variant="secondary" onClick={() => login()}>
                    <ArrowSquareOutIcon size={16} aria-hidden />
                    <T keyName="auth.waiting.openAgain" />
                </Button>
                {signInUrl && (
                    <Button variant="secondary" onClick={() => void copyLink()}>
                        <CopyIcon size={16} aria-hidden />
                        <T keyName="auth.waiting.copyLink" />
                    </Button>
                )}
                <Button variant="secondary" onClick={cancelSignIn}>
                    <T keyName="auth.waiting.cancel" />
                </Button>
            </div>
        </section>
    );
}
