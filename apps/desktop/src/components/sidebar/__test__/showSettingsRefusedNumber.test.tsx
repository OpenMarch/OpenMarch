import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    mountFeature,
} from "@/test/featureHarness";
import type { DbConnection } from "@/db-functions/types";
import WorkspaceSettingsModal from "@/components/sidebar/WorkspaceSettingsModal";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { stopTimelineResolver } from "@/timeline/timelineStore";

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    useSidebarModalStore.setState({ isOpen: false, contentId: "" });
});

function OpenPanel() {
    const content = useSidebarModalStore((s) => (s.isOpen ? s.content : null));
    return <>{content}</>;
}

const openSettings = async () => {
    mountFeature(
        <>
            <WorkspaceSettingsModal label="open" />
            <OpenPanel />
        </>,
    );
    await waitFor(() => expect(probed().loaded).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: /settings/i }));
    return await screen.findByLabelText<HTMLInputElement>("Default Tempo");
};

/** What the box says is wrong with it: its description, or an alert */
const messages = (box: HTMLElement) =>
    [
        ...(box.getAttribute("aria-describedby") ?? "")
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent),
        ...screen.queryAllByRole("alert").map((alert) => alert.textContent),
    ].filter(Boolean);

const saveButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Save Changes" });

/** Saves, and gives what's stored once the panel has closed */
const save = async (db: DbConnection) => {
    await userEvent.click(saveButton());
    await waitFor(() =>
        expect(useSidebarModalStore.getState().isOpen).toBe(false),
    );
    const row = await db
        .select({ json: schema.workspace_settings.json_data })
        .from(schema.workspace_settings)
        .get();
    return JSON.parse(row!.json);
};

describeDbTests("a number Show settings can't take", (it) => {
    it("doesn't save a number the box went through on the way there", async ({
        db,
        marchersAndPages: _,
    }) => {
        const box = await openSettings();
        await userEvent.clear(box);
        await userEvent.type(box, "100{Backspace}");
        expect(box.value).toBe("10");
        expect(saveButton().disabled).toBe(true);
        await userEvent.type(box, "4");
        expect((await save(db)).defaultTempo).toBe(104);
    });

    it("says what to enter once the box is left, not while typing", async ({
        db: _db,
        marchersAndPages: _,
    }) => {
        const box = await openSettings();
        await userEvent.clear(box);
        await userEvent.type(box, "12");
        expect(messages(box)).toEqual([]);
        expect(saveButton().disabled).toBe(true);

        await userEvent.tab();
        expect(box.getAttribute("aria-invalid")).toBe("true");
        expect(messages(box)).toContain("Enter a whole number, 40 or higher");

        await userEvent.type(box, "0");
        expect(messages(box)).toEqual([]);
        expect(saveButton().disabled).toBe(true);
        await userEvent.clear(box);
        await userEvent.type(box, "121");
        expect(saveButton().disabled).toBe(false);
    });

    it("says by the buttons why Save waits", async ({
        db: _db,
        marchersAndPages: _,
    }) => {
        const box = await openSettings();
        await userEvent.clear(box);
        await userEvent.type(box, "10");
        await userEvent.tab();
        screen.getByText("Fix the number above to save");
        expect(screen.queryByText("You have unsaved changes")).toBeNull();

        const beats = screen.getByLabelText("Default Beats Per Measure");
        await userEvent.clear(beats);
        await userEvent.type(beats, "0");
        screen.getByText("Fix the numbers above to save");

        await userEvent.clear(beats);
        await userEvent.type(beats, "3");
        await userEvent.clear(box);
        await userEvent.type(box, "100");
        screen.getByText("You have unsaved changes");
        expect(screen.queryByText(/above to save/)).toBeNull();
    });

    it("keeps what was typed and refuses it, rather than reading another number", async ({
        db: _db,
        marchersAndPages: _,
    }) => {
        await openSettings();
        for (const [name, typed, message] of [
            ["Default Tempo", "120.5", "Enter a whole number, 40 or higher"],
            ["Audio Offset", "1,5", "Enter a number, such as 1.5"],
            ["Audio Offset", "1.2.3", "Enter a number, such as 1.5"],
            ["Page Number Offset", "1-2", "Enter a whole number"],
        ]) {
            const box = screen.getByLabelText<HTMLInputElement>(name);
            await userEvent.clear(box);
            await userEvent.type(box, typed);
            await userEvent.tab();
            expect(box.value).toBe(typed);
            expect(messages(box)).toContain(message);
            expect(saveButton().disabled).toBe(true);
            await userEvent.clear(box);
            await userEvent.type(box, "50");
            expect(saveButton().disabled).toBe(false);
        }
    });

    it("gives an emptied box the lowest number, and shows it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const box = await openSettings();
        await userEvent.clear(box);
        await userEvent.tab();
        expect(box.value).toBe("40");
        expect(messages(box)).toEqual([]);
        expect((await save(db)).defaultTempo).toBe(40);
    });

    it("leaves a tempo with a fraction as it is when its box is only visited", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db.update(schema.workspace_settings).set({
            json_data: JSON.stringify({ defaultTempo: 120.5 }),
        });
        const box = await openSettings();
        expect(box.value).toBe("120.5");
        await userEvent.click(box);
        await userEvent.tab();
        expect(box.value).toBe("120.5");
        await userEvent.type(screen.getByLabelText("Designer"), "Ann");
        expect((await save(db)).defaultTempo).toBe(120.5);
    });
});
