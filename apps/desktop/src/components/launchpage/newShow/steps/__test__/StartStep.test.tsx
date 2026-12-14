import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import StartStep from "../StartStep";
import type { NewShowStartData } from "../../../newShowTypes";

const renderStep = (
    start: NewShowStartData | null,
    handlers: Partial<{
        onStartBlank: () => void;
        onImportPrevious: () => Promise<boolean>;
        onImportDrill: () => Promise<boolean>;
        onContinue: () => void;
    }> = {},
) => {
    const props = {
        onStartBlank: vi.fn(),
        onImportPrevious: vi.fn(async () => true),
        onImportDrill: vi.fn(async () => false),
        onContinue: vi.fn(),
        ...handlers,
    };
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <StartStep start={start} {...props} />
        </TolgeeProvider>,
    );
    return props;
};

const cards = () => screen.getAllByRole("radio");

describe("StartStep keys", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("moves between the cards with the arrow keys", async () => {
        const user = userEvent.setup();
        renderStep(null);
        const [blank, previous, drill] = cards();
        blank!.focus();
        await user.keyboard("{ArrowDown}");
        expect(previous).toHaveFocus();
        await user.keyboard("{ArrowDown}{ArrowDown}");
        expect(drill).toHaveFocus();
        await user.keyboard("{Home}");
        expect(blank).toHaveFocus();
    });

    it("Enter chooses a blank show and goes on; Space only chooses", async () => {
        const user = userEvent.setup();
        const props = renderStep(null);
        cards()[0]!.focus();
        await user.keyboard(" ");
        expect(props.onStartBlank).toHaveBeenCalledTimes(1);
        expect(props.onContinue).not.toHaveBeenCalled();
        await user.keyboard("{Enter}");
        expect(props.onStartBlank).toHaveBeenCalledTimes(2);
        expect(props.onContinue).toHaveBeenCalledTimes(1);
    });

    it("Enter on an import goes on once a file is picked, not when it's cancelled", async () => {
        const user = userEvent.setup();
        const props = renderStep(null);
        cards()[1]!.focus();
        await user.keyboard("{Enter}");
        await waitFor(() => expect(props.onContinue).toHaveBeenCalledTimes(1));

        cards()[2]!.focus();
        await user.keyboard("{Enter}");
        expect(props.onImportDrill).toHaveBeenCalledTimes(1);
        await Promise.resolve();
        expect(props.onContinue).toHaveBeenCalledTimes(1);
    });

    it("Enter on the import already chosen goes on without asking for the file again", async () => {
        const user = userEvent.setup();
        const props = renderStep({ mode: "importPrevious" });
        cards()[1]!.focus();
        await user.keyboard("{Enter}");
        expect(props.onImportPrevious).not.toHaveBeenCalled();
        expect(props.onContinue).toHaveBeenCalledTimes(1);
    });

    it("is one radio group with one tab stop, the chosen card", async () => {
        renderStep({ mode: "importDrill" });
        expect(
            screen.getByRole("radiogroup", { name: "Start setup" }),
        ).toBeTruthy();
        const [blank, previous, drill] = cards();
        expect(drill).toHaveAttribute("aria-checked", "true");
        expect(blank).toHaveAttribute("aria-checked", "false");
        expect(previous).toHaveAttribute("aria-checked", "false");
        expect(cards().map((card) => card.tabIndex)).toEqual([-1, -1, 0]);
    });

    it("keeps its Enter from reaching the dialog, which would go on a second time", async () => {
        const user = userEvent.setup();
        const outer = vi.fn();
        const props = {
            onStartBlank: vi.fn(),
            onImportPrevious: vi.fn(async () => true),
            onImportDrill: vi.fn(async () => true),
            onContinue: vi.fn(),
        };
        render(
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                <div onKeyDown={outer}>
                    <StartStep start={null} {...props} />
                </div>
            </TolgeeProvider>,
        );
        cards()[0]!.focus();
        await user.keyboard("{Enter}");
        expect(props.onContinue).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
    });
});
