import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { version as currentVersion } from "../../package.json";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";
import { TAKES_NO_KEYS_ATTRIBUTE } from "@/components/timeline/timelineHotkeys";
import { runAction } from "@/shortcuts/registry";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import ReleaseNotesList from "./ReleaseNotesList";
import { openReleasePage, useUpdateState } from "./useUpdateState";
import { useWhatsNewStore } from "./whatsNewStore";

/**
 * The version in the desktop title bar, after the app's name (`children`). Where the app
 * updates itself it's a button for What's new (#782): this version's saved notes in a popover,
 * or its release page when none were saved. After an update the popover opens by itself
 * (`WhatsNewHandler`), without taking the focus or the keys from the editor.
 */
export default function AppVersion({ children }: { children: ReactNode }) {
    const { t } = useTranslate();
    const state = useUpdateState();
    const { notes, open, byItself, show, close } = useWhatsNewStore();
    const updatesItself = state !== null && state.phase.kind !== "unsupported";

    useActionHandler(
        "showWhatsNew",
        () => {
            if (notes) show({ byItself: open && byItself });
            else if (state) openReleasePage(state, currentVersion);
        },
        {},
        updatesItself,
    );

    if (!updatesItself)
        return (
            <>
                {children}
                <p className="text-body touch:hidden leading-none opacity-50">
                    {currentVersion}
                </p>
            </>
        );

    const label = t("updates.whatsNew.button", { version: currentVersion });
    const button = (
        <button
            type="button"
            aria-label={label}
            onClick={notes ? undefined : () => runAction("showWhatsNew")}
            className="titlebar-button text-body touch:hidden focus-visible:ring-accent -mx-4 cursor-pointer rounded-full px-4 py-2 leading-none opacity-50 outline-hidden duration-150 ease-out hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2"
        >
            {currentVersion}
        </button>
    );

    return (
        <Popover.Root
            open={open}
            onOpenChange={(next) => {
                if (next) runAction("showWhatsNew");
                else close();
            }}
        >
            {/* The name is part of the anchor: touch mode hides the version, not the logo */}
            <Popover.Anchor asChild>
                <div className="flex items-center gap-12">
                    {children}
                    <Tip label={label} side="bottom">
                        {notes ? (
                            <Popover.Trigger asChild>{button}</Popover.Trigger>
                        ) : (
                            button
                        )}
                    </Tip>
                </div>
            </Popover.Anchor>
            {/* Opened by itself it takes no focus, so a screen reader is told */}
            <p role="status" className="sr-only">
                {open && byItself ? label : ""}
            </p>
            {notes && (
                <Popover.Portal>
                    <Popover.Content
                        side="bottom"
                        align="start"
                        sideOffset={8}
                        collisionPadding={8}
                        aria-label={label}
                        data-testid="whats-new"
                        className={clsx(
                            POPOVER_CLASS,
                            "z-50 flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col gap-12 outline-hidden select-text",
                        )}
                        // Opened by itself it's no dialog: an open one turns the editor's keys off
                        {...(byItself && {
                            role: "region",
                            [TAKES_NO_KEYS_ATTRIBUTE]: "",
                            onOpenAutoFocus: (e: Event) => e.preventDefault(),
                            onCloseAutoFocus: (e: Event) => e.preventDefault(),
                        })}
                        // Focus moving about the editor isn't a press outside
                        onFocusOutside={(e) => e.preventDefault()}
                    >
                        <div className="flex flex-col gap-2">
                            <h2 className="text-body text-text font-medium">
                                {/* i18n-ignore: the product name and a version number */}
                                {`OpenMarch ${currentVersion}`}
                            </h2>
                            <p className="text-sub text-text-subtitle">
                                <T keyName="updates.whatsNew.subtitle" />
                            </p>
                        </div>
                        <ReleaseNotesList notes={notes.notes} />
                        <div className="flex flex-wrap items-center justify-between gap-8">
                            <button
                                type="button"
                                className="text-sub text-text-subtitle hover:text-accent touch:min-h-44 cursor-pointer underline-offset-2 hover:underline"
                                onClick={() =>
                                    openReleasePage(state, currentVersion)
                                }
                            >
                                {t("updates.whatsNew.releaseNotes")}
                            </button>
                            <Button
                                size="compact"
                                variant="secondary"
                                onClick={close}
                            >
                                <T keyName="updates.whatsNew.close" />
                            </Button>
                        </div>
                    </Popover.Content>
                </Popover.Portal>
            )}
        </Popover.Root>
    );
}
