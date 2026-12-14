import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import {
    PERSON,
    recordNewStep,
    recordStepMoved,
    resetHistorySteps,
    subscribeHistorySteps,
    type HistoryActor,
} from "@/db-functions/historySteps";
import { AGENTS_TURN_OFF_CHANNEL } from "@/settings/settingsChannels";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import {
    clearAgentPlaybackOwner,
    setAgentPlaybackOwner,
} from "../agentPlaybackStore";
import {
    recordAgentRevertEntry,
    resetAgentRevertEntries,
    RevertBlockedError,
} from "../agentRevertStore";
import { historyActionLabel, historyDoneMessage } from "../historyLabels";
import { agentDisplayName } from "../runAgentCall";
import AgentIndicator from "../AgentIndicator";

/**
 * Agent history (ADR 0022 §2, Verification "Agent history"): Undo and Redo name the step and who
 * made it, the person's steps their label alone; the list shows both, newest first, with the right
 * actor, follows undo and redo, and opens after the agent has disconnected.
 */

const t = (key: string, params?: Record<string, string | number>) =>
    tolgee.t(key, params as never);

const bounds = { oldestUndoGroup: 1, oldestRedoGroup: null };
let group = 0;
function step(
    actor: HistoryActor,
    label: string | null,
    pageId: number | null = null,
) {
    group++;
    recordNewStep(
        group,
        {
            actor,
            label,
            pageId,
            stepId: actor.kind === "agent" ? `st_${group}` : null,
            operation: "test",
            madeAt: Date.now(),
        },
        bounds,
    );
}
const claude: HistoryActor = {
    kind: "agent",
    name: agentDisplayName("Claude Desktop"),
};

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    resetHistorySteps();
    resetAgentRevertEntries();
    clearAgentPlaybackOwner();
    useIsPlayingStore.setState({ isPlaying: false });
    group = 0;
});
afterEach(cleanup);

describe("named Undo and Redo", () => {
    it("names an agent's step and who made it, and the person's step by its label alone", () => {
        step(claude, "Configure the field");
        expect(historyActionLabel("undo", t)).toBe(
            "Undo Configure the field · Claude Desktop",
        );
        step(PERSON, "Swap marchers");
        expect(historyActionLabel("undo", t)).toBe("Undo Swap marchers");
        // A step with no label leaves Undo as it was
        step(PERSON, null);
        expect(historyActionLabel("undo", t)).toBeUndefined();
    });

    it("follows undo and redo, and says what was undone", () => {
        step(PERSON, "Swap marchers");
        step(claude, "Configure the field");
        // The agent's step is undone: it is Redo's now, and the toast names it
        recordStepMoved("undo", 2, 1, {
            oldestUndoGroup: 1,
            oldestRedoGroup: 1,
        });
        expect(historyActionLabel("redo", t)).toBe(
            "Redo Configure the field · Claude Desktop",
        );
        expect(historyActionLabel("undo", t)).toBe("Undo Swap marchers");
        expect(historyDoneMessage("undo", t)).toBe(
            "Undone: Configure the field · Claude Desktop",
        );
    });

    it('shows a client named "You" as "An agent"', () => {
        step(
            { kind: "agent", name: agentDisplayName("You") },
            "Configure the field",
        );
        expect(historyActionLabel("undo", t)).toBe(
            "Undo Configure the field · An agent",
        );
    });

    it("tells listeners of every change", () => {
        const heard = vi.fn();
        const stop = subscribeHistorySteps(heard);
        step(PERSON, "a");
        recordStepMoved("undo", 1, 1, {
            oldestUndoGroup: null,
            oldestRedoGroup: 1,
        });
        resetHistorySteps();
        stop();
        step(PERSON, "b");
        expect(heard).toHaveBeenCalledTimes(3);
    });
});

describe("the recent changes list", () => {
    beforeEach(() => {
        Object.assign(window, {
            electron: {
                agents: { onActivity: () => () => {} },
                send: vi.fn(),
            },
        });
    });

    const renderIndicator = () =>
        render(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <AgentIndicator />
            </TolgeeProvider>,
        );

    it("is hidden while the show has no agent step", () => {
        step(PERSON, "Swap marchers");
        renderIndicator();
        expect(screen.queryByTestId("agent-indicator")).toBeNull();
    });

    it("stays after the agent has gone, and lists every step newest first with who made it", () => {
        step(PERSON, "Swap marchers");
        step(claude, "Configure the field");
        renderIndicator();
        // No agent is calling: the pill stays because the show has an agent step
        const pill = screen.getByTestId("agent-indicator");
        expect(pill.textContent).toContain("Claude Desktop");
        fireEvent.click(pill);
        const rows = screen.getAllByTestId("history-step");
        expect(rows.map((row) => row.textContent)).toEqual([
            expect.stringContaining("Configure the field"),
            expect.stringContaining("Swap marchers"),
        ]);
        expect(rows[0]!.textContent).toContain("Claude Desktop");
        expect(rows[1]!.textContent).toContain("You");

        // The person undoes the agent's step: it stays in the list, marked undone, above
        act(() => {
            recordStepMoved("undo", 2, 1, {
                oldestUndoGroup: 1,
                oldestRedoGroup: 1,
            });
        });
        const after = screen.getAllByTestId("history-step");
        expect(after[0]!.textContent).toContain("Undone");
        expect(after[0]!.textContent).toContain("Configure the field");
    });

    it("tells the Edit menu what Undo would do", () => {
        step(claude, "Configure the field");
        renderIndicator();
        expect(window.electron.send).toHaveBeenLastCalledWith("menu:history", {
            undo: "Undo Configure the field · Claude Desktop",
            redo: null,
        });
    });

    it("turns off agents through the one-way agents:turnOff channel", () => {
        step(claude, "Configure the field");
        renderIndicator();
        fireEvent.click(screen.getByTestId("agent-indicator"));
        fireEvent.click(screen.getByText("Turn off Agents"));
        expect(window.electron.send).toHaveBeenCalledWith(
            AGENTS_TURN_OFF_CHANNEL,
        );
        expect(window.electron.send).not.toHaveBeenCalledWith(
            "settings:set",
            expect.anything(),
        );
    });

    it("shows the Revert drawer for non-undo agent changes and reverts one or all in one click", async () => {
        const calls: string[] = [];
        recordAgentRevertEntry({
            category: "setting",
            agent: "Claude Desktop",
            madeAt: Date.now() - 1000,
            labelKey: "agents.settingNames.field_venue",
            fromValue: "off",
            toValue: "faint",
            revert: () => {
                calls.push("venue->off");
            },
        });
        recordAgentRevertEntry({
            category: "setting",
            agent: "Claude Desktop",
            madeAt: Date.now(),
            labelKey: "agents.settingNames.facing_arrows",
            fromValue: false,
            toValue: true,
            revert: () => {
                calls.push("arrows->false");
            },
        });

        // No undo history steps exist: the pill still appears because of the non-undo changes
        renderIndicator();
        const pill = screen.getByTestId("agent-indicator");
        expect(pill.textContent).toContain("Claude Desktop");
        fireEvent.click(pill);

        const rows = screen.getAllByTestId("agent-revert-row");
        expect(rows).toHaveLength(2);
        expect(rows[0]!.textContent).toContain("Facing arrows");
        expect(rows[0]!.textContent).toContain("Off → On");
        expect(rows[1]!.textContent).toContain("Venue look");
        expect(rows[1]!.textContent).toContain("off → faint");

        // Revert the first (newest) entry alone
        const buttons = screen.getAllByTestId("agent-revert-button");
        fireEvent.click(buttons[0]!);
        await waitFor(() => {
            expect(calls).toEqual(["arrows->false"]);
        });
        await waitFor(() => {
            expect(
                screen.getAllByTestId("agent-revert-row")[0],
            ).toHaveAttribute("data-reverted", "true");
        });

        // Add another entry and click Revert all
        act(() => {
            recordAgentRevertEntry({
                category: "setting",
                agent: "Claude Desktop",
                madeAt: Date.now(),
                labelKey: "agents.settingNames.field_venue",
                fromValue: "faint",
                toValue: "full",
                revert: () => {
                    calls.push("venue->faint");
                },
            });
        });
        fireEvent.click(screen.getByTestId("agent-revert-all"));
        await waitFor(() => {
            // Unwinds newest-first so stacked changes restore the original value
            expect(calls).toEqual([
                "arrows->false",
                "venue->faint",
                "venue->off",
            ]);
        });
    });

    it('shows "Playing · <agent>" in the pill while agent-started playback is running and clears when stopped', () => {
        act(() => {
            setAgentPlaybackOwner("Claude Desktop");
            useIsPlayingStore.setState({ isPlaying: true });
        });
        renderIndicator();
        const pill = screen.getByTestId("agent-indicator");
        expect(pill.textContent).toBe("Playing · Claude Desktop");
        expect(pill).toHaveAttribute("data-playing", "true");

        act(() => {
            useIsPlayingStore.setState({ isPlaying: false });
        });
        expect(screen.queryByTestId("agent-indicator")).toBeNull();
    });

    it("keeps a Revert row live with its reason when reverting is blocked, then succeeds once unblocked", async () => {
        let blocked = true;
        recordAgentRevertEntry({
            category: "selection",
            agent: "Claude Desktop",
            madeAt: Date.now(),
            labelKey: "agents.revert.selection",
            labelParams: { count: 3 },
            revert: () => {
                if (blocked) {
                    throw new RevertBlockedError("Stop playback first.");
                }
            },
        });

        renderIndicator();
        fireEvent.click(screen.getByTestId("agent-indicator"));
        fireEvent.click(screen.getByTestId("agent-revert-button"));

        await waitFor(() => {
            expect(screen.getByTestId("agent-revert-error").textContent).toBe(
                "Stop playback first.",
            );
        });
        // Row stays live (not greyed out / reverted) and button remains clickable
        expect(screen.getByTestId("agent-revert-row")).not.toHaveAttribute(
            "data-reverted",
            "true",
        );
        expect(screen.getByTestId("agent-revert-button")).toBeEnabled();

        // Once unblocked, clicking Revert again succeeds and clears the error
        blocked = false;
        fireEvent.click(screen.getByTestId("agent-revert-button"));
        await waitFor(() => {
            expect(screen.getByTestId("agent-revert-row")).toHaveAttribute(
                "data-reverted",
                "true",
            );
        });
        expect(screen.queryByTestId("agent-revert-error")).toBeNull();
    });
});
