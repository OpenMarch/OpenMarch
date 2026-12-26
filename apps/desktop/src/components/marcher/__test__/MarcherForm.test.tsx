import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MarcherForm from "../MarcherForm";
import type { NewMarcherArgs } from "@/db-functions";
import type Marcher from "@/global/classes/Marcher";

const Providers = ({ children }: { children: React.ReactNode }) => {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return (
        <QueryClientProvider client={queryClient}>
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                {children}
            </TolgeeProvider>
        </QueryClientProvider>
    );
};

const renderForm = (
    onMarchersCreate: (m: NewMarcherArgs[]) => void,
    existingMarchers: Marcher[] = [],
) =>
    render(
        <MarcherForm
            hideInfoNote
            skipSidebarContent
            onMarchersCreate={onMarchersCreate}
            existingMarchers={existingMarchers}
            wizardMode
        />,
        { wrapper: Providers },
    );

const quantityInput = () =>
    screen.getByLabelText(/quantity/i) as HTMLInputElement;
const createButton = () => screen.getByRole("button", { name: /create/i });

describe("MarcherForm quantity", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => cleanup());

    it("creates the typed quantity of marchers", async () => {
        const user = userEvent.setup();
        const onMarchersCreate = vi.fn<(m: NewMarcherArgs[]) => void>();
        renderForm(onMarchersCreate);

        await user.tripleClick(quantityInput());
        await user.keyboard("12");

        expect(createButton()).toHaveTextContent("Create 12 Other Marchers");

        await user.click(createButton());

        expect(onMarchersCreate.mock.calls[0][0]).toHaveLength(12);
    });

    /**
     * Regression test for issue #1004.
     *
     * resetForm() calls formRef.current.reset(), which changes the input's DOM
     * value without going through React. If the quantity input is uncontrolled,
     * React's internal value tracker keeps the pre-reset value, and it then
     * suppresses the change event when the user retypes that same value — the
     * button label stays singular and only one marcher gets created.
     */
    it("creates the typed quantity again when the same number is reused after a reset", async () => {
        const user = userEvent.setup();
        const onMarchersCreate = vi.fn<(m: NewMarcherArgs[]) => void>();
        renderForm(onMarchersCreate);

        // First batch of 4 — this submit resets the form.
        await user.tripleClick(quantityInput());
        await user.keyboard("4");
        await user.click(createButton());
        expect(onMarchersCreate.mock.calls[0][0]).toHaveLength(4);

        // The form resets back to 1 after a successful create.
        expect(quantityInput().value).toBe("1");

        // Second batch, retyping the SAME quantity as before.
        await user.tripleClick(quantityInput());
        await user.keyboard("4");

        expect(createButton()).toHaveTextContent("Create 4 Other Marchers");

        await user.click(createButton());

        expect(onMarchersCreate.mock.calls[1][0]).toHaveLength(4);
    });

    it("can be cleared while typing and treats an empty field as 1", async () => {
        const user = userEvent.setup();
        const onMarchersCreate = vi.fn<(m: NewMarcherArgs[]) => void>();
        renderForm(onMarchersCreate);

        await user.clear(quantityInput());

        expect(quantityInput().value).toBe("");
        expect(createButton()).toHaveTextContent("Create Other Marcher");

        // Typing after clearing starts fresh rather than appending to a "1".
        await user.keyboard("25");
        expect(quantityInput().value).toBe("25");
        expect(createButton()).toHaveTextContent("Create 25 Other Marchers");
    });
});

describe("MarcherForm drill numbers", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => cleanup());

    /** Marchers in the show, by drill prefix and order */
    const inShow = (...numbers: [prefix: string, order: number][]) =>
        numbers.map(
            ([drill_prefix, drill_order], id) =>
                ({
                    id,
                    drill_prefix,
                    drill_order,
                    drill_number: `${drill_prefix}${drill_order}`,
                }) as Marcher,
        );
    const prefixInput = () => screen.getByLabelText(/drill prefix/i);
    const orderInput = () =>
        screen.getByLabelText(/drill number/i) as HTMLInputElement;

    async function openForm(existing: Marcher[]) {
        const user = userEvent.setup();
        const onMarchersCreate = vi.fn<(m: NewMarcherArgs[]) => void>();
        renderForm(onMarchersCreate, existing);
        const type = async (input: HTMLElement, text: string) => {
            await user.tripleClick(input);
            await user.keyboard(text);
        };
        await type(prefixInput(), "T");
        const created = () =>
            onMarchersCreate.mock.calls.map(([marchers]) =>
                marchers.map((m) => `${m.drill_prefix}${m.drill_order}`),
            );
        return { user, type, created };
    }

    it("skips the numbers already taken", async () => {
        const { user, type, created } = await openForm(
            inShow(["T", 1], ["T", 3], ["T", 6]),
        );
        expect(orderInput().value).toBe("2");
        await type(quantityInput(), "5");
        await user.click(createButton());
        expect(created()).toEqual([["T2", "T4", "T5", "T7", "T8"]]);
    });

    it("gives a hundred marchers a hundred free numbers", async () => {
        const taken = [2, 3, 50, 99, 100, 101].map(
            (order): [string, number] => ["T", order],
        );
        const { user, type, created } = await openForm(inShow(...taken));
        await type(quantityInput(), "100");
        await user.click(createButton());
        const [numbers] = created();
        expect(new Set(numbers).size).toBe(100);
        for (const [prefix, order] of taken)
            expect(numbers).not.toContain(`${prefix}${order}`);
        expect(numbers![0]).toBe("T1");
        expect(numbers!.at(-1)).toBe("T106");
    });

    it("doesn't count another prefix's numbers", async () => {
        const { user, type, created } = await openForm(
            inShow(["B", 1], ["B", 2]),
        );
        await type(quantityInput(), "2");
        await user.click(createButton());
        expect(created()).toEqual([["T1", "T2"]]);
    });

    it("won't start on a number that's taken", async () => {
        const { user, type, created } = await openForm(
            inShow(["T", 1], ["T", 7]),
        );
        await type(orderInput(), "7");
        expect(
            await screen.findByText(
                tolgee.t("marchers.drillOrderError.exists"),
            ),
        ).toBeVisible();
        expect(createButton()).toBeDisabled();
        expect(orderInput()).toBeInvalid();
        expect(orderInput()).toHaveAccessibleDescription(
            tolgee.t("marchers.drillOrderError.exists"),
        );

        await type(orderInput(), "8");
        expect(screen.queryByRole("alert")).toBeNull();
        await user.click(createButton());
        expect(created()).toEqual([["T8"]]);
    });

    it("keeps the drill number typed when the quantity is changed after it", async () => {
        const { user, type, created } = await openForm([]);
        await type(orderInput(), "21");
        await type(quantityInput(), "3");
        await user.click(createButton());
        expect(created()).toEqual([["T21", "T22", "T23"]]);
    });

    it("starts on a number typed after the quantity, skipping taken ones", async () => {
        const { user, type, created } = await openForm(inShow(["T", 22]));
        await type(quantityInput(), "3");
        await type(orderInput(), "21");
        await user.click(createButton());
        expect(created()).toEqual([["T21", "T23", "T24"]]);
    });

    it("numbers automatically again once the typed number is emptied", async () => {
        const { user, type, created } = await openForm(inShow(["T", 1]));
        await type(orderInput(), "21");
        await user.clear(orderInput());
        await type(quantityInput(), "2");
        await user.click(createButton());
        expect(created()).toEqual([["T2", "T3"]]);
    });

    it("still won't start on a taken number after the quantity changes", async () => {
        const { type } = await openForm(inShow(["T", 7]));
        await type(orderInput(), "7");
        await type(quantityInput(), "3");
        expect(orderInput().value).toBe("7");
        expect(orderInput()).toHaveAccessibleDescription(
            tolgee.t("marchers.drillOrderError.exists"),
        );
        expect(createButton()).toBeDisabled();
    });

    it("picks a free number for another prefix, dropping the typed one", async () => {
        const { user, type, created } = await openForm(
            inShow(["T", 7], ["B", 1]),
        );
        await type(orderInput(), "7");
        await type(prefixInput(), "B");
        expect(orderInput().value).toBe("2");
        expect(screen.queryByRole("alert")).toBeNull();
        await user.click(createButton());
        expect(created()).toEqual([["B2"]]);
    });

    it("picks a new section's free numbers, typed number or not", async () => {
        const { user, type, created } = await openForm(inShow(["T", 1]));
        // jsdom has no layout, so it lacks what the Select calls to open
        Element.prototype.scrollIntoView ??= () => {};
        const choose = async (section: string) => {
            screen.getByRole("combobox").focus();
            await user.keyboard("{Enter}");
            screen.getByRole("option", { name: section }).focus();
            await user.keyboard("{Enter}");
        };
        await type(orderInput(), "21");
        await choose("Trumpet");
        expect(orderInput().value).toBe("2");
        await type(quantityInput(), "2");
        await user.click(createButton());
        expect(created()).toEqual([["T2", "T3"]]);
    });

    it("numbers the next batch automatically after creating a typed one", async () => {
        const { user, type, created } = await openForm([]);
        await type(orderInput(), "21");
        await user.click(createButton());
        await type(quantityInput(), "2");
        await user.click(createButton());
        expect(created()).toEqual([["T21"], ["T1", "T2"]]);
    });

    it("keeps the typed number when another marcher takes it, and says so", async () => {
        const user = userEvent.setup();
        const form = (existing: Marcher[]) => (
            <MarcherForm existingMarchers={existing} wizardMode />
        );
        const { rerender } = render(form([]), { wrapper: Providers });
        await user.tripleClick(orderInput());
        await user.keyboard("5");

        // As when an agent adds one while the form is open
        rerender(form(inShow(["-", 5])));

        expect(orderInput().value).toBe("5");
        expect(orderInput()).toBeInvalid();
        expect(createButton()).toBeDisabled();
    });

    it.each(["99999999999999999999", "10000", "0", "-5", "1.5"])(
        "refuses %s, before and after the quantity changes",
        async (typed) => {
            const { user, type } = await openForm([]);
            // Pasted, not typed: a lone "-" or "1." reads as an empty field
            await user.tripleClick(orderInput());
            await user.paste(typed);
            expect(orderInput()).toHaveAccessibleDescription(
                tolgee.t("marchers.drillOrderError.range"),
            );
            expect(createButton()).toBeDisabled();

            await type(quantityInput(), "3");
            expect(orderInput()).toHaveValue(Number(typed));
            expect(orderInput()).toHaveAccessibleDescription(
                tolgee.t("marchers.drillOrderError.range"),
            );
            expect(createButton()).toBeDisabled();
        },
    );

    it("takes 9999, the highest drill number", async () => {
        const { user, type, created } = await openForm([]);
        await type(orderInput(), "9999");
        await type(quantityInput(), "2");
        await user.click(createButton());
        expect(created()).toEqual([["T9999", "T10000"]]);
    });

    it("asks for a prefix once it's emptied, and not before", async () => {
        const { user, type } = await openForm([]);
        expect(screen.queryByRole("alert")).toBeNull();
        await user.clear(prefixInput());
        await user.tab();
        expect(screen.getByRole("alert")).toHaveTextContent(
            tolgee.t("formField.valueMissing"),
        );
        expect(createButton()).toBeDisabled();

        await type(prefixInput(), "B");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(createButton()).toBeEnabled();
    });
});
