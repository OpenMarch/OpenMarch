import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { T, useTranslate } from "@tolgee/react";
import { useSelectedPage } from "../../context/SelectedPageContext";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import {
    invalidatePageQueries,
    updatePagesMutationOptions,
} from "../../hooks/queries";
import { NotesRichTextEditor } from "../notes/NotesRichTextEditor";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks";
import { useInspectorPage } from "./InspectorPageContext";

/** What was typed on a page, until the pages read from the show have it */
type Draft = {
    html: string;
    /** The page's notes in the show, when last saved or read */
    stored: string;
    /** The last text sent to be saved, while saves are running */
    sent: string | null;
    saves: number;
};

const isUnsaved = (d: Draft) => d.html !== (d.sent ?? d.stored);

export function PageNotesSection() {
    const { selectedPage } = useSelectedPage()!;
    const { isPlaying } = useIsPlaying()!;
    const { pages } = useTimingObjects()!;
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const updatePagesMutation = useMutation({
        ...updatePagesMutationOptions(queryClient),
        // Done once the pages have been read again, not only written
        onSuccess: () => invalidatePageQueries(queryClient),
    });

    // Timeline mode: the page being played (its box holds the live beat)
    const inspectorPage = useInspectorPage();
    const playingPage = inspectorPage.playing ? inspectorPage.page : null;

    // During playback, selectedPage is the departure page — show the next page's notes instead
    const displayPage = useMemo(() => {
        if (playingPage) return playingPage;
        if (!isPlaying || !selectedPage?.nextPageId) return selectedPage;
        return (
            pages.find((p) => p.id === selectedPage.nextPageId) ?? selectedPage
        );
    }, [isPlaying, selectedPage, pages, playingPage]);

    const pageId = displayPage?.id ?? null;
    // Kept per page: coming back to a page while its save or an older read is still running must
    // not show its old notes
    const [drafts] = useState(() => new Map<number, Draft>());
    const [, redraw] = useReducer((n: number) => n + 1, 0);

    const save = (id: number | null) => {
        const draft = id === null ? undefined : drafts.get(id);
        if (id === null || !draft || !isUnsaved(draft)) return;
        // Its page may have been deleted meanwhile. No pages at all means they couldn't be read
        if (!pages.some((p) => p.id === id)) {
            if (pages.length > 0) drafts.delete(id);
            return;
        }
        const { html } = draft;
        draft.sent = html;
        draft.saves++;
        updatePagesMutation
            .mutateAsync({ modifiedPagesArgs: [{ id, notes: html || null }] })
            .then(
                () => {
                    draft.stored = html;
                },
                // The toast has said so. The draft stays, and leaving the box or the page tries again
                () => {},
            )
            .finally(() => {
                if (--draft.saves === 0) draft.sent = null;
            });
    };

    // Leaving the page or starting playback doesn't always blur the notes: the transport buttons
    // keep the focus where it is
    const shownId = useRef(pageId);
    useEffect(() => {
        if (shownId.current !== pageId || isPlaying) save(shownId.current);
        shownId.current = pageId;
        const draft = pageId === null ? undefined : drafts.get(pageId);
        if (pageId === null || !draft || draft.saves) return;
        // The show's notes may have changed under text not saved yet (an undo)
        if (isUnsaved(draft)) draft.stored = displayPage?.notes || "";
        else {
            // The page has what was saved, or something newer
            drafts.delete(pageId);
            redraw();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- save is new on every render
    }, [displayPage, isPlaying]);

    const latestSave = useRef(save);
    useEffect(() => {
        latestSave.current = save;
    });
    useEffect(() => () => latestSave.current(shownId.current), []);
    useEffect(() => {
        // Reload or quit runs no blur, page change or unmount: save what's typed as the window goes
        const saveOnHide = () => latestSave.current(shownId.current);
        window.addEventListener("pagehide", saveOnHide);
        return () => window.removeEventListener("pagehide", saveOnHide);
    }, []);

    const handleNotesChange = (html: string) => {
        if (!displayPage) return;
        const draft = drafts.get(displayPage.id);
        if (draft) draft.html = html;
        else
            drafts.set(displayPage.id, {
                html,
                stored: displayPage.notes || "",
                sent: null,
                saves: 0,
            });
        redraw();
    };

    if (!displayPage) return null;

    return (
        <section aria-label={t("inspector.page.notes")}>
            <div className="border-stroke border-t pt-12">
                <h3 className="text-h5 text-text mb-8">
                    <T keyName="inspector.page.notes" />
                </h3>
                <div className="input-group">
                    <NotesRichTextEditor
                        documentId={displayPage.id}
                        value={
                            drafts.get(displayPage.id)?.html ??
                            (displayPage.notes || "")
                        }
                        editable={!isPlaying}
                        onChange={handleNotesChange}
                        onBlur={() => save(pageId)}
                    />
                </div>
            </div>
        </section>
    );
}
