import { useEffect, useState } from "react";
import { T } from "@tolgee/react";
import { getButtonClassName } from "@openmarch/ui";
import { ArrowSquareOutIcon, WarningIcon } from "@phosphor-icons/react";
import { WEB_EDITOR_URL, siteUrl } from "@/global/siteUrl";
import { isWebBuild } from "@/utilities/webBuild";

/** The guide's section on macOS 12 (apps/website guides/start/install.mdx). */
const MACOS_12_GUIDE_URL = siteUrl("/guides/start/install/#macos-12-monterey");

/**
 * A note in the launch page sidebar, only on macOS 12 Monterey: new versions
 * stop installing there in January 2027 (Electron 44+ drops macOS 12), while
 * the installed version keeps working. The main process decides when it
 * shows (`electron/main/macOS12Notice.ts`).
 */
export default function MacOS12Notice() {
    const [show, setShow] = useState(false);

    useEffect(() => {
        if (isWebBuild) return;
        let cancelled = false;
        window.electron
            .showMacOS12Notice()
            .then((value) => {
                if (!cancelled) setShow(value);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    if (!show) return null;

    return (
        <div
            className="rounded-6 border-yellow bg-yellow/10 mb-8 flex flex-col gap-8 border p-12"
            data-testid="macos12-notice"
        >
            <p className="text-body flex items-start gap-8 font-medium">
                <WarningIcon
                    size={16}
                    className="text-yellow mt-2 flex-shrink-0"
                />
                <T keyName="launchpage.macOS12.title" />
            </p>
            <p className="text-sub text-text-subtitle">
                <T keyName="launchpage.macOS12.description" />
            </p>
            <div className="flex flex-wrap items-center gap-12">
                {/* twMerge drops a size passed to Button, so it goes after the merge */}
                <button
                    type="button"
                    className={`${getButtonClassName({ variant: "secondary", size: "compact" })} text-body`}
                    onClick={() =>
                        window.open(WEB_EDITOR_URL, "_blank", "noopener")
                    }
                >
                    <ArrowSquareOutIcon size={16} />
                    <T keyName="launchpage.macOS12.openInBrowser" />
                </button>
                <a
                    href={MACOS_12_GUIDE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-body text-accent hover:underline"
                >
                    <T keyName="launchpage.macOS12.learnMore" />
                </a>
            </div>
        </div>
    );
}
