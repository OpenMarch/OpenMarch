import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { spaceStaysPlay } from "@/components/timeline/timelineHotkeys";
import ShortcutDispatcher from "../ShortcutDispatcher";
import { registerActionHandler, runAction } from "../registry";
import { useActionHandler, useActionHandlerGroup } from "../useActionHandler";
import { ACTION_IDS, getActionDefinition, type ActionId } from "../definitions";
import { useTimelineActionEffects } from "../handlers/useTimelineActionEffects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";

/** #1500: the buttons that became commands only change what's on screen around the show */
const VIEW_ONLY: readonly ActionId[] = [
    "fieldZoomIn",
    "fieldZoomOut",
    "fieldZoomReset",
    "toggleInspector",
    "sidebarMarchers",
    "sidebarMetronome",
    "sidebarAppearance",
    "sidebarProps",
    "sidebarShowSettings",
    "toolbarTabFile",
    "toolbarTabAlignment",
    "toolbarTabShapes",
    "toolbarTabPaths",
    "toolbarTabSelect",
];

/**
 * The timeline's rules in the shortcut dispatcher (UI-14 round-2 review, UI-17): on a move
 * control Space still plays, while Enter and the nudge keys are the control's own.
 */

const offs: Array<() => void> = [];
function handle(id: Parameters<typeof registerActionHandler>[0]) {
    const run = vi.fn();
    offs.push(registerActionHandler(id, { run, isEnabled: () => true }));
    return run;
}

afterEach(() => {
    offs.splice(0).forEach((off) => off());
    document.body.innerHTML = "";
});

/** A focused move control, as a clip or the Move card: Space only plays */
function MoveControl() {
    return (
        <div data-timeline-own-keys="">
            <button
                type="button"
                data-testid="clip"
                onKeyDown={spaceStaysPlay}
                onKeyUp={spaceStaysPlay}
            >
                Clip
            </button>
        </div>
    );
}

const renderOnMoveControl = () => {
    const view = render(
        <>
            <ShortcutDispatcher />
            <MoveControl />
        </>,
    );
    const clip = view.getByTestId("clip");
    clip.focus();
    return clip;
};

describe("ShortcutDispatcher on a timeline move control", () => {
    it("still plays on Space, without pressing the control", () => {
        const play = handle("playPause");
        const clip = renderOnMoveControl();
        const notCancelled = fireEvent.keyDown(clip, {
            key: " ",
            code: "Space",
        });
        expect(notCancelled).toBe(false);
        expect(play).toHaveBeenCalledTimes(1);
    });

    it("leaves Enter and the arrows to the control", () => {
        const create = handle("applyShape");
        const up = handle("moveSelectedMarchersUp");
        const clip = renderOnMoveControl();
        expect(fireEvent.keyDown(clip, { key: "Enter", code: "Enter" })).toBe(
            true,
        );
        expect(
            fireEvent.keyDown(clip, { key: "ArrowUp", code: "ArrowUp" }),
        ).toBe(true);
        expect(create).not.toHaveBeenCalled();
        expect(up).not.toHaveBeenCalled();
    });

    it("doesn't nudge on a modified nudge key either", () => {
        const fine = handle("moveSelectedMarchersUpFine");
        const clip = renderOnMoveControl();
        fireEvent.keyDown(clip, {
            key: "ArrowUp",
            code: "ArrowUp",
            shiftKey: true,
        });
        expect(fine).not.toHaveBeenCalled();
    });

    it("doesn't nudge on a key a user bound to a nudge either", () => {
        const up = handle("moveSelectedMarchersUp");
        const view = render(
            <>
                <ShortcutDispatcher
                    overrides={{ moveSelectedMarchersUp: ["W", "ArrowUp"] }}
                />
                <MoveControl />
                <button type="button" data-testid="elsewhere">
                    Elsewhere
                </button>
            </>,
        );
        view.getByTestId("clip").focus();
        fireEvent.keyDown(view.getByTestId("clip"), { key: "w", code: "KeyW" });
        expect(up).not.toHaveBeenCalled();
        // Away from the move controls the user's key nudges
        view.getByTestId("elsewhere").focus();
        fireEvent.keyDown(view.getByTestId("elsewhere"), {
            key: "w",
            code: "KeyW",
        });
        expect(up).toHaveBeenCalledOnce();
    });

    it("skips a key press another listener cancelled", () => {
        const next = handle("nextPage");
        render(<ShortcutDispatcher />);
        const event = new KeyboardEvent("keydown", {
            key: "e",
            code: "KeyE",
            cancelable: true,
            bubbles: true,
        });
        event.preventDefault();
        window.dispatchEvent(event);
        expect(next).not.toHaveBeenCalled();
    });

    it("nudges off a move control", () => {
        const up = handle("moveSelectedMarchersUp");
        render(<ShortcutDispatcher />);
        fireEvent.keyDown(window, { key: "ArrowUp", code: "ArrowUp" });
        expect(up).toHaveBeenCalledTimes(1);
    });
});

describe("UI-17 shortcuts", () => {
    it("binds Shift+Space, C and ?", () => {
        const playPage = handle("playPage");
        const loop = handle("toggleLoop");
        const shortcuts = handle("showShortcuts");
        render(<ShortcutDispatcher />);
        fireEvent.keyDown(window, { key: " ", code: "Space", shiftKey: true });
        fireEvent.keyDown(window, { key: "c", code: "KeyC" });
        fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
        expect(playPage).toHaveBeenCalledTimes(1);
        expect(loop).toHaveBeenCalledTimes(1);
        expect(shortcuts).toHaveBeenCalledTimes(1);
    });
});

describe("navigation held while playing", () => {
    function Navigation({ playing }: { playing: boolean }) {
        useActionHandler("nextPage", next, { ignoreRepeat: playing });
        return null;
    }
    const next = vi.fn();
    const holdE = () => {
        fireEvent.keyDown(window, { key: "e", code: "KeyE" });
        fireEvent.keyDown(window, { key: "e", code: "KeyE", repeat: true });
        fireEvent.keyDown(window, { key: "e", code: "KeyE", repeat: true });
    };

    it("a held key jumps playback once, as each jump restarts the audio", () => {
        next.mockClear();
        render(
            <>
                <ShortcutDispatcher />
                <Navigation playing />
            </>,
        );
        holdE();
        expect(next).toHaveBeenCalledTimes(1);
    });

    it("paused, a held key keeps stepping", () => {
        next.mockClear();
        render(
            <>
                <ShortcutDispatcher />
                <Navigation playing={false} />
            </>,
        );
        holdE();
        expect(next).toHaveBeenCalledTimes(3);
    });
});

describe("a held preview frame (UI-11)", () => {
    function Effects() {
        useTimelineActionEffects();
        useActionHandler("lockX", () => {});
        useActionHandler("playPage", () => {});
        useActionHandlerGroup(VIEW_ONLY, () => {});
        return null;
    }

    it("stays where it is for a command that only changes what's on screen (#1500)", () => {
        // Each new button command, and no other action, leaves the frame alone
        expect(
            ACTION_IDS.filter(
                (id) => getActionDefinition(id).leavesPreviewFrame,
            ).sort(),
        ).toEqual([...VIEW_ONLY].sort());

        const original = useTimelineSelectionStore.getState();
        render(<Effects />);
        try {
            for (const id of VIEW_ONLY) {
                useTimelineSelectionStore.setState({
                    playback: null,
                    cursorBeat: 6,
                });
                expect(runAction(id, undefined, "button"), id).toBe(true);
                expect(runAction(id, undefined, "palette"), id).toBe(true);
                expect(
                    useTimelineSelectionStore.getState().cursorBeat,
                    id,
                ).toBe(6);
            }
            // An edit still puts the field back on the playhead
            runAction("lockX");
            expect(useTimelineSelectionStore.getState().cursorBeat).toBeNull();
        } finally {
            useTimelineSelectionStore.setState({
                playback: original.playback,
                cursorBeat: original.cursorBeat,
            });
        }
    });

    it("goes back to the playhead for an edit, not for the transport", () => {
        const clearCursor = vi.fn();
        const original = useTimelineSelectionStore.getState();
        useTimelineSelectionStore.setState({ playback: null, clearCursor });
        try {
            render(<Effects />);
            runAction("playPage");
            expect(clearCursor).not.toHaveBeenCalled();
            runAction("lockX");
            expect(clearCursor).toHaveBeenCalledTimes(1);
        } finally {
            useTimelineSelectionStore.setState({
                playback: original.playback,
                clearCursor: original.clearCursor,
            });
        }
    });
});

/** #727: Delete deletes performers only when it isn't meant for the timeline, a tool or a menu */
describe("Delete for the selected performers", () => {
    const pressDelete = (key: "Delete" | "Backspace" = "Delete") =>
        fireEvent.keyDown(document.activeElement ?? document.body, {
            key,
            code: key,
        });
    const renderParts = () =>
        render(
            <>
                <ShortcutDispatcher />
                <div data-timeline-area="">
                    <button type="button" data-testid="cue">
                        Cue
                    </button>
                    <div data-timeline-area="transport">
                        <button type="button" data-testid="next-page">
                            Next page
                        </button>
                    </div>
                </div>
                <button type="button" data-testid="field">
                    Field
                </button>
                <input data-testid="name" />
                <div role="menu" data-testid="menu" />
            </>,
        );

    it("runs on Delete and Backspace, once while held", () => {
        const run = handle("deleteSelectedMarchers");
        renderParts();
        pressDelete();
        pressDelete("Backspace");
        expect(run).toHaveBeenCalledTimes(2);
        fireEvent.keyDown(document.body, {
            key: "Delete",
            code: "Delete",
            repeat: true,
        });
        expect(run).toHaveBeenCalledTimes(2);
    });

    it("isn't pressed from the timeline, even once what was focused there is gone", () => {
        const run = handle("deleteSelectedMarchers");
        const { getByTestId } = renderParts();
        getByTestId("cue").focus();
        pressDelete();
        getByTestId("cue").blur();
        pressDelete();
        // A menu opened from the timeline doesn't hand the key to the field
        fireEvent.pointerDown(getByTestId("menu"));
        pressDelete();
        expect(run).not.toHaveBeenCalled();
        // The field pressed: its again, though the browser leaves the focus where it was
        getByTestId("cue").focus();
        fireEvent.pointerDown(getByTestId("field"));
        pressDelete();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("stays with whichever was used before the transport", () => {
        const run = handle("deleteSelectedMarchers");
        const { getByTestId } = renderParts();
        const nextPage = () => {
            fireEvent.pointerDown(getByTestId("next-page"));
            getByTestId("next-page").focus();
        };
        fireEvent.pointerDown(getByTestId("field"));
        nextPage();
        pressDelete();
        expect(run).toHaveBeenCalledTimes(1);
        fireEvent.pointerDown(getByTestId("cue"));
        nextPage();
        pressDelete();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("isn't pressed while typing or with a menu or dialog open", () => {
        const run = handle("deleteSelectedMarchers");
        const { getByTestId } = renderParts();
        getByTestId("name").focus();
        pressDelete("Backspace");
        getByTestId("name").blur();
        getByTestId("menu").setAttribute("data-state", "open");
        pressDelete();
        expect(run).not.toHaveBeenCalled();
        getByTestId("menu").removeAttribute("data-state");
        pressDelete();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("leaves the key to the points being drawn and to the field's lines", () => {
        const run = handle("deleteSelectedMarchers");
        renderParts();
        const point = handle("shapeRemoveLastPoint");
        pressDelete();
        expect(point).toHaveBeenCalledTimes(1);
        const lines = handle("fieldEditDeleteLines");
        pressDelete();
        expect(point.mock.calls.length + lines.mock.calls.length).toBe(2);
        expect(run).not.toHaveBeenCalled();
    });
});
