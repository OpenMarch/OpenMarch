import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import CastMappingTable from "../CastMappingTable";
import type { CastGroup } from "../castMapping";

const group = (key: string, more: Partial<CastGroup>): CastGroup => ({
    key,
    performerIds: [`${key}1`, `${key}2`],
    labels: [`${key}1`, `${key}2`],
    suggested: null,
    varied: [],
    confidence: "sure",
    holds: [],
    emptyHanded: false,
    named: 0,
    ...more,
});

const mount = (groups: CastGroup[], picks = {}) =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <CastMappingTable
                groups={groups}
                picks={picks}
                onChange={vi.fn()}
            />
        </TolgeeProvider>,
    );

afterEach(cleanup);

describe("CastMappingTable", () => {
    it("says how many performers the file names, when it names any", () => {
        mount([group("T", { suggested: "Trumpet", named: 2 })]);
        expect(screen.getByText(/The file names 2 performers/)).toBeVisible();
        cleanup();
        mount([group("T", { suggested: "Trumpet" })]);
        expect(screen.queryByText(/The file names/)).toBeNull();
    });

    it("lists the labels that need a pick first", () => {
        mount([
            group("T", { suggested: "Trumpet", holds: ["trumpet"] }),
            group("TB", { suggested: "Baritone", confidence: "check" }),
            group("G", { suggested: "Color Guard", emptyHanded: true }),
            group("FRONT", { confidence: "ask" }),
        ]);
        expect(
            screen.getAllByRole("listitem").map((r) => r.dataset.testid),
        ).toEqual([
            "cast-group-G",
            "cast-group-FRONT",
            "cast-group-TB",
            "cast-group-T",
        ]);
    });

    it("asks what a guard with no equipment starts with, and no one else", () => {
        mount([
            group("G", { suggested: "Color Guard", emptyHanded: true }),
            group("T", { suggested: "Trumpet", holds: ["trumpet"] }),
        ]);
        const row = (key: string) =>
            within(screen.getByTestId(`cast-group-${key}`));
        expect(row("G").getAllByRole("combobox")).toHaveLength(2);
        expect(row("G").getByText("No equipment in the file")).toBeVisible();
        expect(row("T").getAllByRole("combobox")).toHaveLength(1);
        expect(row("T").getByText("In the file: Trumpet")).toBeVisible();
    });

    it("shows nothing chosen on a row that asks until it's answered, each own included", () => {
        const asks = group("-", {
            confidence: "ask",
            varied: ["Trumpet", "Tuba", "Other"],
        });
        mount([asks]);
        expect(screen.queryByText("By what each one holds")).toBeNull();
        cleanup();
        mount([asks], { "-": { eachOwn: true } });
        expect(screen.getByText("By what each one holds")).toBeVisible();
        expect(
            screen.getByRole("combobox", {
                name: "Section for -1–-2: By what each one holds",
            }),
        ).toBeVisible();
    });

    it("tells a screen reader which performers an unanswered menu is for", () => {
        mount([
            group("X", { confidence: "ask" }),
            group("G", { suggested: "Color Guard", emptyHanded: true }),
        ]);
        expect(
            screen.getByRole("combobox", { name: "Pick a section" }),
        ).toHaveAccessibleDescription("X1–X2");
        expect(
            screen.getByRole("combobox", { name: "Starts with…" }),
        ).toHaveAccessibleDescription("G1–G2");
    });

    it("drops the warning once the section is picked", () => {
        mount([group("TB", { suggested: "Baritone", confidence: "check" })], {
            TB: { section: "Trombone" },
        });
        expect(
            screen.queryByText("We aren't sure about this one"),
        ).not.toBeInTheDocument();
    });
});
