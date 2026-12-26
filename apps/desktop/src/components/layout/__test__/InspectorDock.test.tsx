import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { InspectorPresentation } from "@/utilities/inspectorLayout";
import InspectorDock from "../InspectorDock";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import {
    actionDisabledReason,
    actionLabelNow,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";

function Harness({
    presentation,
    initiallyOpen,
}: {
    presentation: InspectorPresentation;
    initiallyOpen: boolean;
}) {
    const [open, setOpen] = useState(initiallyOpen);
    return (
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <div style={{ position: "relative" }}>
                <InspectorDock
                    layout={{
                        presentation,
                        open: presentation === "fixed" || open,
                    }}
                    onOpenChange={setOpen}
                >
                    <p>Inspector contents</p>
                </InspectorDock>
            </div>
        </TolgeeProvider>
    );
}

const panel = () => document.getElementById("inspector-panel")!;
const isShown = () => !panel().classList.contains("hidden");

describe("InspectorDock", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("has no tab or shade in the desktop layout", () => {
        render(<Harness presentation="fixed" initiallyOpen />);
        expect(screen.queryByTestId("inspector-tab")).toBeNull();
        expect(screen.queryByTestId("inspector-scrim")).toBeNull();
        expect(isShown()).toBe(true);
    });

    it("opens the drawer from the tab and closes it from the shade", () => {
        render(<Harness presentation="drawer" initiallyOpen={false} />);
        expect(isShown()).toBe(false);
        expect(screen.queryByTestId("inspector-scrim")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Show inspector" }));
        expect(isShown()).toBe(true);
        expect(screen.getByText("Inspector contents")).toBeTruthy();

        fireEvent.click(screen.getByTestId("inspector-scrim"));
        expect(isShown()).toBe(false);
        expect(screen.queryByTestId("inspector-scrim")).toBeNull();
    });

    it("closes the drawer with its tab and with Escape", () => {
        render(<Harness presentation="drawer" initiallyOpen />);
        fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
        expect(isShown()).toBe(false);

        fireEvent.click(screen.getByRole("button", { name: "Show inspector" }));
        fireEvent.keyDown(window, { key: "Escape" });
        expect(isShown()).toBe(false);
    });

    it("hides the side panel without a shade, keeping its contents mounted", () => {
        render(<Harness presentation="side" initiallyOpen />);
        fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
        expect(isShown()).toBe(false);
        expect(screen.queryByTestId("inspector-scrim")).toBeNull();
        expect(screen.getByText("Inspector contents")).toBeTruthy();
    });
});

describe("InspectorDock dimming", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("puts the dimming class on an element with a box in every layout", () => {
        for (const presentation of ["fixed", "side", "drawer"] as const) {
            render(
                <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                    <div style={{ position: "relative" }}>
                        <InspectorDock
                            layout={{ presentation, open: true }}
                            onOpenChange={() => {}}
                            className="opacity-30"
                        >
                            <p>Inspector contents</p>
                        </InspectorDock>
                    </div>
                </TolgeeProvider>,
            );
            const dimmed = document.querySelector(".opacity-30");
            expect(dimmed, presentation).not.toBeNull();
            expect(dimmed!.classList.contains("contents"), presentation).toBe(
                false,
            );
            expect(
                dimmed!.contains(screen.getByText("Inspector contents")),
            ).toBe(true);
            cleanup();
        }
    });
});

describe("the Inspector's command (#1500)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("shows and hides the Inspector as the tab does, named for what it would do", () => {
        render(<Harness presentation="side" initiallyOpen />);
        expect(isActionEnabled("toggleInspector")).toBe(true);
        expect(actionLabelNow("toggleInspector")).toBe("Hide inspector");

        act(() => {
            expect(runAction("toggleInspector")).toBe(true);
        });
        expect(isShown()).toBe(false);
        expect(actionLabelNow("toggleInspector")).toBe("Show inspector");

        fireEvent.click(screen.getByRole("button", { name: "Show inspector" }));
        expect(isShown()).toBe(true);
        act(() => {
            runAction("toggleInspector");
        });
        expect(isShown()).toBe(false);
    });

    it("opens and closes the drawer", () => {
        render(<Harness presentation="drawer" initiallyOpen={false} />);
        act(() => {
            runAction("toggleInspector");
        });
        expect(isShown()).toBe(true);
        expect(screen.getByTestId("inspector-scrim")).toBeTruthy();
        act(() => {
            runAction("toggleInspector");
        });
        expect(isShown()).toBe(false);
    });

    it("is off in the desktop layout, which has no tab, and says why", () => {
        render(<Harness presentation="fixed" initiallyOpen />);
        expect(isActionEnabled("toggleInspector")).toBe(false);
        expect(actionDisabledReason("toggleInspector")).toBe(
            "The inspector always shows in the desktop layout",
        );
        act(() => {
            expect(runAction("toggleInspector")).toBe(false);
        });
        expect(isShown()).toBe(true);
    });

    it("is off in Record mode, which makes the Inspector inert, and says why", () => {
        render(<Harness presentation="side" initiallyOpen />);
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            expect(isActionEnabled("toggleInspector")).toBe(false);
            expect(actionDisabledReason("toggleInspector")).toBe(
                "Not in Record mode — select Done to go back",
            );
            act(() => {
                expect(runAction("toggleInspector")).toBe(false);
            });
            expect(isShown()).toBe(true);
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
        expect(isActionEnabled("toggleInspector")).toBe(true);
    });
});
