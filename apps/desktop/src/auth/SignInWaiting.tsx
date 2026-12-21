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
 * (`data-sign-in`) when it goes, instead of leaving it on the page.
 */
import { useEffect, useRef } from "react";
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { ArrowSquareOutIcon, CopyIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { twMerge } from "tailwind-merge";
import { useAuth } from "@/auth/useAuth";

export function SignInWaiting({ className }: { className?: string }) {
    const { t } = useTranslate();
    const { login, cancelSignIn, signInUrl } = useAuth();
    const headingRef = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        const heading = headingRef.current;
        const panel = heading?.parentElement?.parentElement;
        heading?.focus();
        return () => {
            // After this view is gone and the panel has drawn what replaces it
            requestAnimationFrame(() => {
                const focused = document.activeElement;
                if (focused && focused !== document.body) return;
                panel?.querySelector<HTMLElement>("[data-sign-in]")?.focus();
            });
        };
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
