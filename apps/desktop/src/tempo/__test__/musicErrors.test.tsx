import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import AudioSelector from "@/components/music/AudioSelector";
import {
    SelectedAudioFileProvider,
    useSelectedAudioFile,
} from "@/context/SelectedAudioFileContext";
import AudioFile from "@/global/classes/AudioFile";
import { TempoMusicFile } from "../TempoMusicFile";

/** Main can refuse to change the music (another edit is open, the disk is full): say so (#1238) */

const FILES = [
    { id: 1, path: "a.mp3", nickname: "First song", selected: true },
    { id: 2, path: "b.mp3", nickname: "Second song", selected: false },
];
const refuse = () => Promise.reject(new Error("database is locked"));

const mount = (node: React.ReactNode) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <SelectedAudioFileProvider>{node}</SelectedAudioFileProvider>
        </QueryClientProvider>,
    );
/** Makes the first file the show's music, as loading the show does */
function SelectFirst() {
    const select = useSelectedAudioFile()?.setSelectedAudioFile;
    useEffect(() => select?.(new AudioFile(FILES[0]!)), [select]);
    return null;
}
const toasts = () => vi.mocked(toast.error).mock.calls.map(([text]) => text);

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(toast, "error").mockReturnValue("");
    // What Radix menus need and jsdom lacks
    Element.prototype.scrollIntoView ??= () => {};
    Element.prototype.hasPointerCapture ??= () => false;
    window.electron = {
        getAudioFilesDetails: async () => FILES,
        setSelectedAudioFile: refuse,
        deleteAudioFile: refuse,
        databaseIsReady: async () => false,
    } as unknown as typeof window.electron;
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (window as { electron?: unknown }).electron;
});

describe("music that can't be changed", () => {
    it("says so when another file can't be selected in Edit music", async () => {
        const user = userEvent.setup();
        mount(<TempoMusicFile />);
        await user.click(await screen.findByTestId("tempo-music-file"));
        await user.click(await screen.findByText("Second song"));
        await waitFor(() =>
            expect(toasts()).toEqual(["Couldn't switch to that audio file"]),
        );
    });

    it("says so when the file can't be deleted in Edit music", async () => {
        const user = userEvent.setup();
        mount(
            <>
                <SelectFirst />
                <TempoMusicFile />
            </>,
        );
        await user.click(await screen.findByTestId("tempo-music-file"));
        await user.click(await screen.findByTestId("tempo-music-delete"));
        await user.click(
            await screen.findByTestId("tempo-music-delete-confirm"),
        );
        await waitFor(() =>
            expect(toasts()).toEqual(["Couldn't delete the audio file"]),
        );
    });

    it("says so when the file can't be deleted in the New show setup", async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        mount(
            <>
                <SelectFirst />
                <AudioSelector />
            </>,
        );
        await user.click(await screen.findByText("Delete audio file"));
        await user.click(await screen.findByText("Delete"));
        await waitFor(() =>
            expect(toasts()).toEqual(["Couldn't delete the audio file"]),
        );
    });

    it("says so when another file can't be selected in the New show setup", async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        mount(<AudioSelector />);
        await user.click(await screen.findByRole("combobox"));
        await user.click(
            await screen.findByRole("option", { name: "Second song" }),
        );
        await waitFor(() =>
            expect(toasts()).toEqual(["Couldn't switch to that audio file"]),
        );
    });
});
