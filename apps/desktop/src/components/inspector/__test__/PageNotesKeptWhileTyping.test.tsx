import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { savePendingTyping, type NotesTyping } from "@/db-functions";

/**
 * Page notes are kept while the person is still typing in the box. Reload (Cmd/Ctrl+R), Quit and
 * closing the window don't blur it first, so notes saved only on blur were lost with the page
 * (#1328). `e2e/browser/tests/page-notes.spec.mts` checks the same with the real editor and show.
 */

const app = vi.hoisted(() => {
    const page = (id: number) => ({
        id,
        name: `${id}`,
        notes: null as string | null,
        nextPageId: null,
        previousPageId: null,
    });
    const allPages = [page(1), page(2)];
    return {
        allPages,
        pages: allPages,
        shown: allPages[0],
        isPlaying: false,
    };
});
const saved = vi.hoisted(() =>
    vi.fn(
        async (_: { notes: string | null; typing: NotesTyping }) => undefined,
    ),
);

vi.mock("../../../context/SelectedPageContext", () => ({
    useSelectedPage: () => ({ selectedPage: app.shown }),
}));
vi.mock("@/context/IsPlayingContext", () => ({
    useIsPlaying: () => ({ isPlaying: app.isPlaying }),
}));
vi.mock("@/hooks", () => ({ useTimingObjects: () => ({ pages: app.pages }) }));
vi.mock("../InspectorPageContext", () => ({
    useInspectorPage: () => ({ page: app.shown, playing: false }),
}));
vi.mock("@/db-functions", async (original) => ({
    ...(await original<typeof import("@/db-functions")>()),
    updatePageNotes: saved,
}));
vi.mock("../../../hooks/queries", () => ({
    pageNotesSaveMutationOptions: () => ({
        mutationFn: (write: Promise<void>) => write,
    }),
}));
// jsdom can't type into the rich text editor; it reports each change and its blur the same way
vi.mock("../../notes/NotesRichTextEditor", () => ({
    NotesRichTextEditor: (props: {
        value: string;
        onChange: (html: string) => void;
        onBlur: () => void;
    }) => (
        <textarea
            value={props.value}
            onChange={(event) => props.onChange(event.target.value)}
            onBlur={props.onBlur}
        />
    ),
}));

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    vi.useFakeTimers();
    saved.mockClear();
    app.pages = app.allPages;
    app.shown = app.pages[0];
    app.isPlaying = false;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const client = new QueryClient();
async function openNotes() {
    const { PageNotesSection } = await import("../PageNotesSection");
    // A new element each time, or React skips rendering it again
    const section = () => (
        <QueryClientProvider client={client}>
            <PageNotesSection />
        </QueryClientProvider>
    );
    const { rerender } = render(section());
    screen.getByRole("textbox").focus();
    return { rerender: () => rerender(section()) };
}
const type = (value: string) =>
    fireEvent.change(screen.getByRole("textbox"), { target: { value } });
const wait = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
/** What was saved, as `page: notes` */
const notesSaved = () =>
    saved.mock.calls.map(([{ notes, typing }]) => `${typing.pageId}: ${notes}`);
/** How many undo steps the saves asked for */
const undoSteps = () =>
    new Set(saved.mock.calls.map(([{ typing }]) => typing)).size;

it("saves the notes once the person leaves the box, and only then if that is soon", async () => {
    await openNotes();
    type("Watch");
    fireEvent.blur(screen.getByRole("textbox"));
    await wait(5000);
    expect(notesSaved()).toEqual(["1: Watch"]);
});

it("saves a second after the typing stops, not during it, and once", async () => {
    await openNotes();
    for (const text of ["W", "Wa", "Wat"]) {
        type(text);
        await wait(900);
    }
    expect(notesSaved()).toEqual([]);
    await wait(100);
    expect(notesSaved()).toEqual(["1: Wat"]);
    await wait(10_000);
    fireEvent.blur(screen.getByRole("textbox"));
    await wait(100);
    expect(notesSaved()).toEqual(["1: Wat"]);
});

it("never leaves more than 5 seconds unsaved while the typing doesn't pause", async () => {
    await openNotes();
    let text = "";
    let longest = 0;
    // A minute of typing, a change every half second
    for (let i = 0; i < 120; i++) {
        text += "x";
        type(text);
        await wait(500);
        const kept = saved.mock.lastCall?.[0].notes ?? "";
        longest = Math.max(longest, text.length - kept.length);
    }
    expect(longest).toBeLessThanOrEqual(10);
    // Nor is every change saved on its own
    expect(saved.mock.calls.length).toBeLessThanOrEqual(12);
    expect(undoSteps()).toBe(1);
    await wait(1000);
    expect(saved.mock.lastCall?.[0].notes).toBe(text);
});

it("saves at once, and waits for it, when something must come after the typing", async () => {
    await openNotes();
    expect(savePendingTyping()).toBeNull();
    const finish: (() => void)[] = [];
    const slowly = () =>
        new Promise<undefined>((resolve) =>
            finish.push(() => resolve(undefined)),
        );
    saved.mockImplementationOnce(slowly).mockImplementationOnce(slowly);
    type("Watch");
    await wait(1000);
    type("Watch the 40");
    let done = false;
    const saving = savePendingTyping();
    void saving?.then(() => (done = true));
    await wait(0);
    expect(notesSaved()).toEqual(["1: Watch", "1: Watch the 40"]);
    finish[1]();
    await wait(0);
    expect(done).toBe(false);
    finish[0]();
    await wait(0);
    expect(done).toBe(true);
    expect(savePendingTyping()).toBeNull();
    // Not again when the second is up
    await wait(5000);
    expect(saved).toHaveBeenCalledTimes(2);
});

it("doesn't hold up what comes after when the save fails, and saves the next time", async () => {
    await openNotes();
    saved.mockRejectedValueOnce(new Error("disk full"));
    type("Watch");
    await act(async () => {
        await savePendingTyping();
    });
    await act(async () => {
        await savePendingTyping();
    });
    expect(notesSaved()).toEqual(["1: Watch", "1: Watch"]);
    expect(savePendingTyping()).toBeNull();
});

// An undo joins the write lock's queue right after asking, and must come behind the save
it("has asked for the save by the time it returns", async () => {
    await openNotes();
    type("Watch");
    const saving = savePendingTyping();
    expect(notesSaved()).toEqual(["1: Watch"]);
    await act(async () => {
        await saving;
    });
});

/** Types on page 1, whose save fails as page 2 is shown */
async function failAsPageIsLeft() {
    const notes = await openNotes();
    type("Watch");
    saved.mockRejectedValueOnce(new Error("disk full"));
    app.shown = app.pages[1];
    notes.rerender();
    await wait(0);
    expect(notesSaved()).toEqual(["1: Watch"]);
    saved.mockClear();
    return notes;
}

it("leaves notes that changed in the show since their save failed", async () => {
    const { rerender } = await failAsPageIsLeft();
    app.pages = [{ ...app.pages[0], notes: "Newer" }, app.pages[1]];
    rerender();
    expect(savePendingTyping()).toBeNull();
    cleanup();
    await wait(0);
    expect(notesSaved()).toEqual([]);
});

it("doesn't give a deleted page's unsaved notes to a new page with its id", async () => {
    const { rerender } = await failAsPageIsLeft();
    const [first, second] = app.pages;
    app.pages = [second];
    rerender();
    app.pages = [second, { ...first }];
    app.shown = app.pages[1];
    rerender();
    expect(screen.getByRole("textbox")).toHaveProperty("value", "");
    expect(savePendingTyping()).toBeNull();
});

it("saves notes whose save failed as their page was left, and what is being typed last", async () => {
    await failAsPageIsLeft();
    type("Hold");
    await act(async () => {
        await savePendingTyping();
    });
    expect(notesSaved()).toEqual(["1: Watch", "2: Hold"]);
    expect(undoSteps()).toBe(2);
    expect(savePendingTyping()).toBeNull();
});

it("saves notes whose save failed as their page was left when the panel is closed", async () => {
    await failAsPageIsLeft();
    cleanup();
    await wait(0);
    expect(notesSaved()).toEqual(["1: Watch"]);
});

it("has nothing left to ask for once the panel is closed", async () => {
    await openNotes();
    type("Watch");
    cleanup();
    expect(savePendingTyping()).toBeNull();
    await wait(0);
    expect(notesSaved()).toEqual(["1: Watch"]);
});

it("saves nothing when what was typed is taken back", async () => {
    await openNotes();
    type("W");
    type("");
    await wait(5000);
    expect(savePendingTyping()).toBeNull();
    await wait(100);
    expect(notesSaved()).toEqual([]);
});

it("asks for one undo step however often it saves, until the box is left", async () => {
    await openNotes();
    type("Watch");
    await wait(1000);
    type("Watch the");
    await wait(1000);
    type("Watch the 40");
    fireEvent.blur(screen.getByRole("textbox"));
    await wait(100);
    expect(notesSaved()).toEqual([
        "1: Watch",
        "1: Watch the",
        "1: Watch the 40",
    ]);
    expect(undoSteps()).toBe(1);

    type("Hold");
    await wait(1000);
    expect(undoSteps()).toBe(2);
});

it("saves to the page the notes were typed on when another is shown before the second is up", async () => {
    const { rerender } = await openNotes();
    type("First");
    app.shown = app.pages[1];
    rerender();
    type("Second");
    await wait(5000);
    expect(notesSaved()).toEqual(["1: First", "2: Second"]);
    expect(undoSteps()).toBe(2);
});

it("saves the rest when playback starts with a save still running", async () => {
    const { rerender } = await openNotes();
    let finish = () => {};
    saved.mockImplementationOnce(
        () => new Promise((resolve) => (finish = () => resolve(undefined))),
    );
    type("Watch");
    await wait(1000);
    type("Watch the 40");
    app.isPlaying = true;
    rerender();
    await wait(0);
    finish();
    await wait(5000);
    expect(notesSaved()).toEqual(["1: Watch", "1: Watch the 40"]);
    expect(undoSteps()).toBe(1);
});
