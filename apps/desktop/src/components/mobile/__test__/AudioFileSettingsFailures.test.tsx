import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import type { AxiosAdapter } from "axios";
import { toast } from "sonner";
import { AXIOS_INSTANCE } from "@/api/editor-client";
import tolgee from "@/global/singletons/Tolgee";
import { AudioFileSettings } from "../settings/AudioFileSettings";

const adapter = vi.fn<AxiosAdapter>();
const originalAdapter = AXIOS_INSTANCE.defaults.adapter;

/** The server lists two files; `change` answers every edit */
const serve = (change: AxiosAdapter) =>
    adapter.mockImplementation(async (config) =>
        config.method === "get"
            ? {
                  data: {
                      audio_files: [
                          { id: 3, name: "opener.mp3" },
                          { id: 4, name: "closer.mp3" },
                      ],
                  },
                  status: 200,
                  statusText: "",
                  headers: {},
                  config,
              }
            : change(config),
    );
const noNetwork: AxiosAdapter = () =>
    Promise.reject(new Error("Network Error"));

const error = vi.spyOn(toast, "error");
beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    vi.stubGlobal("electron", {
        auth: { getAccessToken: async () => ({ token: "jwt" }) },
    });
    AXIOS_INSTANCE.defaults.adapter = adapter;
    adapter.mockReset();
    error.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    AXIOS_INSTANCE.defaults.adapter = originalAdapter;
    vi.unstubAllGlobals();
});

const show = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <AudioFileSettings
                    production={{ id: 7, default_audio_file_id: null }}
                    setDefaultAudioFileId={() => {}}
                />
            </TolgeeProvider>
        </QueryClientProvider>,
    );

const choose = async (file: number, action: string) => {
    const user = userEvent.setup();
    await user.click(
        (await screen.findAllByLabelText("Audio file options"))[file]!,
    );
    await user.click(await screen.findByText(action));
};

const said = () => error.mock.calls.map(([message]) => message);

it.each([
    ["Set as active", "Couldn't change the active audio file."],
    ["Delete", "Couldn't delete the audio file."],
])("says so when %s fails with no network", async (action, message) => {
    serve(noNetwork);
    show();
    await choose(0, action);
    await waitFor(() =>
        expect(said()).toEqual([
            `${message} Check your internet connection and try again.`,
        ]),
    );
});

it.each(["Set as active", "Delete"])(
    "gives the server's reason when it refuses %s",
    async (action) => {
        serve(async (config) => ({
            data: { error: "This ensemble is read-only" },
            status: 403,
            statusText: "",
            headers: {},
            config,
        }));
        show();
        await choose(0, action);
        await waitFor(() =>
            expect(said()).toEqual(["This ensemble is read-only"]),
        );
    },
);

it("still says so for each file when the panel has closed", async () => {
    let fail!: () => void;
    const answered = new Promise<void>((resolve) => (fail = resolve));
    serve(async (config) => {
        await answered;
        return noNetwork(config);
    });
    const { unmount } = show();
    await choose(0, "Delete");
    await choose(1, "Delete");
    unmount();
    fail();
    await waitFor(() => expect(error).toHaveBeenCalledTimes(2));
});
