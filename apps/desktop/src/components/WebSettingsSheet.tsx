import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useTranslate } from "@tolgee/react";
import { ignoreToasterInteraction } from "@openmarch/ui";
import { SettingsBody } from "@/settings/SettingsWindow";
import SettingsHeader from "@/settings/SettingsHeader";
import { OPEN_SETTINGS_EVENT } from "@/utilities/settingsSheet";

/**
 * Settings in the web editor: a full-screen sheet over the app, where
 * Electron opens a settings window. It shows the same sections; changes
 * apply at once, since they go to the same stores in the same page.
 */
export default function WebSettingsSheet() {
    const { t } = useTranslate();
    const [open, setOpen] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onOpen = () => setOpen(true);
        window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
    }, []);

    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Portal>
                <Dialog.Overlay className="animate-fade-in bg-modal-overlay fixed inset-0 z-50" />
                <Dialog.Content
                    ref={contentRef}
                    aria-describedby={undefined}
                    // Keys typed here are for the settings, not the app's
                    // shortcuts behind the sheet (e.g. Space to play).
                    onKeyDown={(event) => event.stopPropagation()}
                    // Focus the sheet itself, not its first control: the back arrow's tooltip
                    // opens on focus and would take the first Escape
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        contentRef.current?.focus();
                    }}
                    // A toast's button (the Export's Save file) is outside the sheet but not a dismissal
                    onInteractOutside={ignoreToasterInteraction}
                    onEscapeKeyDown={(event) => {
                        // A shortcut being recorded takes its own Escape
                        if (event.defaultPrevented) event.preventDefault();
                    }}
                    className="app-frame bg-bg-1 text-text animate-scale-in fixed inset-0 z-50 flex flex-col font-sans outline-hidden"
                >
                    <SettingsHeader
                        title={
                            <Dialog.Title className="text-h4">
                                {t("settings.title", "Settings")}
                            </Dialog.Title>
                        }
                        onBack={() => setOpen(false)}
                        backShortcut="Esc"
                    />
                    <SettingsBody />
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
