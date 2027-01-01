import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { T, useTranslate } from "@tolgee/react";
import { useSelectedPage } from "../../context/SelectedPageContext";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { pageNotesSaveMutationOptions } from "../../hooks/queries";
import {
    newNotesTyping,
    onSavePendingTyping,
    updatePageNotes,
    type NotesTyping,
} from "@/db-functions";
import { db } from "@/global/database/db";
import { NotesRichTextEditor } from "../notes/NotesRichTextEditor";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks";
import { useInspectorPage } from "./InspectorPageContext";

/** How long after the last change the notes are saved, with the person still in the box */
const SAVE_AFTER_MS = 1000;
/** The longest a change waits to be saved while the typing doesn't pause */
const SAVE_WITHIN_MS = 5000;

/** What was typed on a page, until the pages read from the show have it */
type Draft = {
    html: string;
    /** The page's notes in the show, when last saved or read */
    stored: string;
    /** The last text sent to be saved, while saves are running */
    sent: string | null;
    saves: number;
    /** How many saves have been asked for, and which of them `stored` is from */
    asked: number;
    storedBy: number;
};

const isUnsaved = (d: Draft) => d.html !== (d.sent ?? d.stored);

export function PageNotesSection() {
    const { selectedPage } = useSelectedPage()!;
    const { isPlaying } = useIsPlaying()!;
    const { pages } = useTimingObjects()!;
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const notesSave = useMutation(pageNotesSaveMutationOptions(queryClient));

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

    // The typing going on, which ends when the box or its page is left, or playback starts
    const typing = useRef<NotesTyping | null>(null);
    const saveSoon = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** When the first change since the last save must be saved by */
    const saveBy = useRef<number | null>(null);
    /** The saves still running */
    const saving = useRef<Promise<unknown> | null>(null);

    const shownId = useRef(pageId);

    const save = (id: number | null) => {
        clearTimeout(saveSoon.current);
        saveBy.current = null;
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
        const turn = ++draft.asked;
        const saved = notesSave
            .mutateAsync(
                updatePageNotes({
                    db,
                    notes: html || null,
                    typing:
                        typing.current?.pageId === id
                            ? typing.current
                            : newNotesTyping(id),
                }),
            )
            .then(
                () => {
                    // They land in order, but the pages read after each may not
                    if (turn < draft.storedBy) return;
                    draft.stored = html;
                    draft.storedBy = turn;
                },
                // The toast has said so. The draft stays, and the next change, leaving the box or
                // the page, an undo or closing the show tries again
                () => {},
            )
            .finally(() => {
                if (--draft.saves === 0) draft.sent = null;
            });
        const all = Promise.all([saving.current, saved]).then(() => {
            if (saving.current === all) saving.current = null;
        });
        saving.current = all;
    };

    /** Every page's: a save may have failed as its page was left. The shown page's last, as the newest */
    const saveAll = () => {
        for (const [id, draft] of [...drafts]) {
            if (id === shownId.current) continue;
            const page = pages.find((p) => p.id === id);
            // Changed in the show since the save failed: what is there is newer
            if (page && !draft.saves && (page.notes || "") !== draft.stored)
                drafts.delete(id);
            else save(id);
        }
        save(shownId.current);
    };

    const finishTyping = (id: number | null) => {
        save(id);
        typing.current = null;
    };

    // A page added later can get a deleted page's id, and must not get its text
    useEffect(() => {
        if (pages.length === 0) return;
        for (const id of [...drafts.keys()])
            if (!pages.some((p) => p.id === id)) drafts.delete(id);
    }, [pages, drafts]);

    // Leaving the page or starting playback doesn't always blur the notes: the transport buttons
    // keep the focus where it is
    useEffect(() => {
        if (shownId.current !== pageId || isPlaying)
            finishTyping(shownId.current);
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
        // eslint-disable-next-line react-hooks/exhaustive-deps -- finishTyping is new on every render
    }, [displayPage, isPlaying]);

    const latest = useRef({ save, saveAll });
    useEffect(() => {
        latest.current = { save, saveAll };
    });
    useEffect(() => {
        const stopListening = onSavePendingTyping(() => {
            latest.current.saveAll();
            return saving.current;
        });
        return () => {
            stopListening();
            latest.current.saveAll();
        };
    }, []);

    const handleNotesChange = (html: string) => {
        if (!displayPage) return;
        const { id } = displayPage;
        const draft = drafts.get(id);
        if (draft) draft.html = html;
        else
            drafts.set(id, {
                html,
                stored: displayPage.notes || "",
                sent: null,
                saves: 0,
                asked: 0,
                storedBy: 0,
            });
        if (typing.current?.pageId !== id) typing.current = newNotesTyping(id);
        // A reload doesn't blur the notes first, nor wait for a save: what was typed since the last
        // one is lost
        const now = performance.now();
        saveBy.current ??= now + SAVE_WITHIN_MS;
        clearTimeout(saveSoon.current);
        saveSoon.current = setTimeout(
            () => latest.current.save(id),
            Math.min(SAVE_AFTER_MS, saveBy.current - now),
        );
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
                        onBlur={() => finishTyping(pageId)}
                    />
                </div>
            </div>
        </section>
    );
}
