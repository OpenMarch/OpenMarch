/**
 * What a panel shows while the user signs in in their browser: what to do,
 * and ways out when nothing comes back (the browser didn't open, or its
 * "Open OpenMarch?" prompt was dismissed). Shared by Mobile export and the
 * report drawer.
 */
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { ArrowSquareOutIcon, CopyIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { useAuth } from "@/auth/useAuth";

export function SignInWaiting() {
    const { t } = useTranslate();
    const { login, cancelSignIn, signInUrl } = useAuth();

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
            role="status"
            className="mx-auto flex max-w-[28rem] flex-col gap-16 px-24 py-48"
        >
            <h1 className="text-h4">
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
