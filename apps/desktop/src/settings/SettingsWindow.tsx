import { useEffect, useState } from "react";
import { T, useTranslate } from "@tolgee/react";
import Toaster from "@/components/ui/Toaster";
import TitleBar from "@/components/titlebar/TitleBar";
import {
    readSavedSection,
    saveSection,
    SETTINGS_SECTION_STORAGE_KEY,
    SETTINGS_SECTIONS,
    type SettingsSectionId,
} from "./sections";
import SettingsSidebar from "./SettingsSidebar";
import SettingsHeader from "./SettingsHeader";

/** Root of the #settings window: sidebar of sections, selected section on the right. */
export default function SettingsWindow() {
    // The window's title follows the app language (main sets it once, when the window opens)
    const { t } = useTranslate();
    const title = t("settings.title");
    useEffect(() => {
        document.title = title;
    }, [title]);

    // File › Close in the app menu closes this window too; handling Cmd/Ctrl+W here as well
    // closes it when the key reaches the page first (as in tests). Bubble phase and the
    // defaultPrevented check leave the shortcut recorder alone.
    useEffect(() => {
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.defaultPrevented || event.key.toLowerCase() !== "w")
                return;
            const mod = window.electron.isMacOS ? event.metaKey : event.ctrlKey;
            if (!mod) return;
            event.preventDefault();
            window.electron.closeWindow();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    return (
        <main className="bg-bg-1 text-text @container flex h-screen w-screen min-w-0 flex-col overflow-hidden font-sans">
            <TitleBar variant="settings" />
            {/* Maximized or full screen on macOS, the window's own close button is out of sight */}
            <SettingsHeader
                title={<h2 className="text-h4">{title}</h2>}
                onBack={() => window.electron.closeWindow()}
                backShortcut="$mod+W"
            />
            <SettingsBody />
            <Toaster />
        </main>
    );
}

/**
 * The settings themselves: sidebar of sections, selected section on the
 * right. The settings window shows it, and so does the web editor's
 * settings sheet (components/WebSettingsSheet.tsx).
 */
export function SettingsBody() {
    const [selected, setSelected] =
        useState<SettingsSectionId>(readSavedSection);
    const section = SETTINGS_SECTIONS.find((s) => s.id === selected)!;

    const select = (id: SettingsSectionId) => {
        setSelected(id);
        saveSection(id);
    };
    // Another window asked for a section (`openSettingsAt`) while this one is open
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === SETTINGS_SECTION_STORAGE_KEY)
                setSelected(readSavedSection());
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    return (
        // Sidebar and panel stop growing at about the width of their content and sit centred, so
        // on a wide screen (the web editor's sheet) the frames hug the settings
        <div className="mx-auto flex min-h-0 w-full max-w-1024 flex-1 gap-8 px-8 pb-8">
            <SettingsSidebar selected={selected} onSelect={select} />
            {/* A framed panel like the editor's and the launch page's. Groups are spaced like the
                Inspector's; the column is capped so a label stays near its control. */}
            <section
                // A new section starts at its top, not where the last one was scrolled to
                key={selected}
                className="bg-fg-1 border-stroke rounded-6 @container min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto border px-16 pt-12 pb-48"
            >
                <div className="flex w-full max-w-720 flex-col gap-16">
                    <h1 className="text-h4">
                        <T keyName={section.labelKey} />
                    </h1>
                    <div className="flex flex-col gap-24">
                        <section.Component />
                    </div>
                </div>
            </section>
        </div>
    );
}
