import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { RichTips, Tip } from "@/components/ui/Tip";

/**
 * The row above the settings: a back arrow that leaves them, then the title. The settings
 * window shows it (the arrow closes the window) and so does the web editor's settings sheet
 * (the arrow closes the sheet), so a full-screen or maximized window still shows the way out.
 */
export default function SettingsHeader({
    title,
    onBack,
    backShortcut,
}: {
    /** The title element: the sheet passes its dialog title, the window a plain heading */
    title: ReactNode;
    onBack: () => void;
    /** The keys that also leave, shown in the arrow's tooltip */
    backShortcut: string;
}) {
    const { t } = useTranslate();
    const label = t("layout.closeSettings", "Close settings");
    return (
        <header className="mx-auto flex w-full max-w-1024 shrink-0 items-center gap-8 px-8 py-8">
            {/* The settings window has no tooltip provider of its own */}
            <RichTips>
                <Tip
                    label={label}
                    shortcut={backShortcut}
                    side="bottom"
                    // The web editor draws the settings as a dialog
                    aboveDialogs
                >
                    <button
                        type="button"
                        aria-label={label}
                        onClick={onBack}
                        className="text-text-subtitle hover:text-text hover:bg-fg-1 rounded-6 focus-visible:ring-accent touch:size-44 flex size-32 cursor-pointer items-center justify-center outline-hidden duration-150 focus-visible:ring-1"
                        data-testid="settings-back"
                    >
                        <ArrowLeftIcon size={24} />
                    </button>
                </Tip>
            </RichTips>
            {title}
        </header>
    );
}
