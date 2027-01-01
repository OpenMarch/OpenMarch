/**
 * The page's details, beside the timeline's readout: its counts, measures, subset, split and notes.
 * The button's dot says the page has notes, and its tooltip starts them.
 */
import * as Popover from "@radix-ui/react-popover";
import { NotepadIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import {
    InspectorPageProvider,
    useInspectorPage,
} from "@/components/inspector/InspectorPageContext";
import { UnfoldedSections } from "@/components/inspector/InspectorCollapsible";
import PageEditor from "@/components/inspector/PageEditor";
import { PageNotesSection } from "@/components/inspector/PageNotesSection";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";

/** Notes are rich text: their words alone, for a tooltip */
const plainNotes = (html: string | null | undefined) =>
    html
        ? (new DOMParser()
              .parseFromString(html.replaceAll("><", "> <"), "text/html")
              .body.textContent?.replace(/\s+/g, " ")
              .trim() ?? "")
        : "";

export default function PageDetailsButton() {
    return (
        <InspectorPageProvider>
            <PageDetails />
        </InspectorPageProvider>
    );
}

function PageDetails() {
    const { t } = useTranslate();
    const { page } = useInspectorPage();
    if (!page) return null;
    const notes = plainNotes(page.notes);
    const label = t("timeline.pageDetails.label", { page: page.name });
    return (
        <Popover.Root>
            <Tip
                label={label}
                hint={notes.length > 120 ? `${notes.slice(0, 120)}…` : notes}
            >
                <Popover.Trigger
                    data-testid="page-details"
                    aria-label={label}
                    className="rounded-4 text-text hover:bg-fg-2 focus-visible:ring-accent data-[state=open]:text-accent touch:size-44 relative flex size-24 shrink-0 items-center justify-center outline-hidden focus-visible:ring-2"
                >
                    <NotepadIcon className="touch:size-20 size-16" />
                    {notes && (
                        <span
                            aria-hidden
                            data-testid="page-has-notes"
                            className="bg-accent touch:top-8 touch:right-8 absolute top-2 right-2 size-6 rounded-full"
                        />
                    )}
                </Popover.Trigger>
            </Tip>
            <Popover.Portal>
                <Popover.Content
                    side="top"
                    align="start"
                    sideOffset={8}
                    collisionPadding={8}
                    data-testid="page-details-panel"
                    // Opening it doesn't put the cursor in the notes
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex max-h-[var(--radix-popover-content-available-height)] w-320 flex-col gap-16 overflow-y-auto",
                    )}
                >
                    <UnfoldedSections value={true}>
                        <PageEditor />
                        <PageNotesSection />
                    </UnfoldedSections>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
