import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { ThemeProvider } from "@/context/ThemeContext";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useAnalyticsQuestionStore } from "@/stores/AnalyticsQuestionStore";
import LaunchPage from "../LaunchPage";

// The title bar reads the open show's path; it isn't what these tests are about.
vi.mock("@/components/titlebar/TitleBar", () => ({ default: () => null }));

const item = (id: string, kind: string, title: string, day: number) => ({
    id,
    kind,
    title,
    url: `https://openmarch.com/${id}`,
    published: `2026-12-${day}T12:00:00Z`,
});
const FEED = {
    items: [
        item("new", "video", "Newest video", 25),
        item("short", "short", "A Short", 24),
        item("post", "post", "A blog post", 22),
        item("photo", "instagram", "An Instagram post", 21),
    ],
    tutorials: [
        item("first", "video", "Start here", 23),
        { ...item("old", "video", "Old lesson", 14), appVersion: "0.1" },
    ],
    guides: [{ title: "Shapes", url: "https://openmarch.com/guides/shapes/" }],
};

function stubElectron() {
    const answers: Record<string, unknown> = {
        invoke: "basic",
        getTheme: "light",
        getRecentFiles: [],
        getPendingNewShowDialog: false,
        showMacOS12Notice: false,
        getEnv: {},
    };
    const electron = new Proxy(
        {},
        {
            get: (_target, key: string) =>
                key.startsWith("on")
                    ? () => () => {}
                    : async () => answers[key],
        },
    );
    Object.assign(window, { electron });
}

const stubFeed = (load: () => Promise<unknown>) =>
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, json: load })),
    );

const renderLaunchPage = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <ThemeProvider>
                    <LaunchPage setDatabaseIsReady={() => {}} />
                </ThemeProvider>
            </TolgeeProvider>
        </QueryClientProvider>,
    );

const setWidth = (width: number) => {
    window.innerWidth = width;
    fireEvent(window, new Event("resize"));
};
const panel = () => screen.queryByRole("complementary", { name: "What’s New" });
const card = () => screen.queryByRole("region", { name: "What’s New" });
const tab = (name: RegExp) => screen.getByRole("tab", { name });

beforeEach(() => {
    localStorage.clear();
    stubElectron();
    stubFeed(async () => FEED);
    window.innerWidth = 1200;
    useEditorModeStore.setState({ mode: "basic", loaded: true });
    useAnalyticsQuestionStore.setState({ status: "answered" });
});
afterEach(() => {
    vi.unstubAllGlobals();
    useAnalyticsQuestionStore.setState({ status: "loading" });
});

describe("What's New on the start page", () => {
    it("closes to a card with the latest item, and the card opens it again", async () => {
        const user = userEvent.setup();
        renderLaunchPage();
        const open = await screen.findByRole("complementary");
        expect(within(open).getByText("A blog post")).toBeInTheDocument();
        expect(within(open).queryByText("A Short")).toBeNull();
        expect(card()).toBeNull();

        await user.click(
            screen.getByRole("button", { name: "Close What’s New" }),
        );
        expect(panel()).toBeNull();
        expect(within(card()!).getByRole("link")).toHaveAttribute(
            "href",
            "https://openmarch.com/new",
        );
        const expand = screen.getByRole("button", {
            name: "Open the What’s New panel",
        });
        // The mouse leaves focus alone, or the button's tooltip would open
        expect(expand).not.toHaveFocus();

        await user.click(expand);
        expect(panel()).toBeInTheDocument();
        expect(card()).toBeNull();
    });

    it("keeps the keyboard on the button that undoes the last one", async () => {
        const user = userEvent.setup();
        renderLaunchPage();
        const close = { name: "Close What’s New" };
        (await screen.findByRole("button", close)).focus();
        await user.keyboard("{Enter}");
        expect(
            screen.getByRole("button", { name: "Open the What’s New panel" }),
        ).toHaveFocus();
        await user.keyboard("{Enter}");
        expect(screen.getByRole("button", close)).toHaveFocus();
    });

    it("stays closed the next time the page opens", async () => {
        const first = renderLaunchPage();
        fireEvent.click(
            await screen.findByRole("button", { name: "Close What’s New" }),
        );
        first.unmount();
        renderLaunchPage();
        expect(
            await screen.findByRole("region", { name: "What’s New" }),
        ).toBeInTheDocument();
        expect(panel()).toBeNull();
    });

    it("shows the card, with nothing to expand, while the window is too narrow", async () => {
        renderLaunchPage();
        await screen.findByRole("complementary");
        setWidth(800);
        expect(panel()).toBeNull();
        expect(within(card()!).queryByRole("button")).toBeNull();
        setWidth(1200);
        expect(panel()).toBeInTheDocument();
    });

    it("marks the tab until it's been opened, and again for something newer", async () => {
        const user = userEvent.setup();
        const first = renderLaunchPage();
        await screen.findByRole("complementary");
        expect(tab(/New$/)).toHaveAccessibleName("What’s New New");
        await user.click(tab(/What’s New/));
        expect(panel()).toBeNull();
        expect(screen.getByText("A Short")).toBeInTheDocument();
        await user.click(tab(/Recent Files/));
        expect(tab(/What’s New/)).toHaveAccessibleName("What’s New");
        first.unmount();

        const newer = item("newer", "post", "Newer post", 26);
        stubFeed(async () => ({ ...FEED, items: [newer, ...FEED.items] }));
        renderLaunchPage();
        await screen.findAllByText("Newer post");
        expect(tab(/What’s New/)).toHaveAccessibleName("What’s New New");
    });

    it("filters the tab's list by videos and posts", async () => {
        const user = userEvent.setup();
        renderLaunchPage();
        await user.click(
            await screen.findByRole("button", { name: "See all" }),
        );
        await user.click(screen.getByRole("button", { name: "Posts" }));
        expect(screen.queryByText("Newest video")).toBeNull();
        expect(screen.getByText("A blog post")).toBeInTheDocument();
        expect(screen.getByText("An Instagram post")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Videos" }));
        expect(screen.getByText("A Short")).toBeInTheDocument();
        expect(screen.queryByText("A blog post")).toBeNull();
        expect(screen.queryByText("An Instagram post")).toBeNull();
    });

    it("lists guide chapters, then tutorials, under Learn", async () => {
        const user = userEvent.setup();
        renderLaunchPage();
        await screen.findByRole("complementary");
        await user.click(tab(/Learn/));
        expect(screen.getByText("Start here")).toBeInTheDocument();
        expect(screen.getByText("Version 0.1")).toBeInTheDocument();
        expect(
            screen
                .getAllByRole("heading", { level: 3 })
                .map((heading) => heading.textContent)
                .slice(0, 2),
        ).toEqual(["User guide", "Tutorials"]);
        expect(screen.getByRole("link", { name: "Shapes" })).toHaveAttribute(
            "href",
            "https://openmarch.com/guides/shapes/",
        );
    });

    it("leaves the panel and card out when no feed has ever loaded", async () => {
        const user = userEvent.setup();
        stubFeed(() => Promise.reject(new Error("offline")));
        renderLaunchPage();
        await screen.findByRole("tab", { name: "Recent Files" });
        await act(async () => {});
        expect(panel()).toBeNull();
        expect(card()).toBeNull();
        await user.click(tab(/What’s New/));
        expect(
            screen.getByText(
                "Nothing to show. Check your internet connection.",
            ),
        ).toBeInTheDocument();
        await user.click(tab(/Learn/));
        expect(
            screen.getByRole("link", { name: "Watch on YouTube" }),
        ).toBeInTheDocument();
    });
});
