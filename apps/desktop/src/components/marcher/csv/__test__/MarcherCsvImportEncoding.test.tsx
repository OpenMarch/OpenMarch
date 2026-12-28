// cspell:words José Núñez
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import MarcherCsvImportForm from "../MarcherCsvImportForm";

const CSV = "section,name\nFlute,José Núñez\n";

/** Imports a file with these bytes and returns the names the show would get */
const importedNames = async (bytes: Uint8Array<ArrayBuffer>) => {
    const onImport = vi.fn();
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <MarcherCsvImportForm existing={[]} onImport={onImport} />
        </TolgeeProvider>,
    );
    await userEvent.upload(
        screen.getByLabelText("Marcher CSV file"),
        new File([bytes], "band.csv", { type: "text/csv" }),
    );
    await waitFor(() => expect(screen.getByText(/band\.csv/)).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: /^Import/ }));
    return onImport.mock.calls[0][0].map((m: { name?: string }) => m.name);
};

describe("accented names in an imported marcher CSV", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("keeps them in a UTF-8 file", async () => {
        expect(await importedNames(new TextEncoder().encode(CSV))).toEqual([
            "José Núñez",
        ]);
    });

    it("keeps them in a file Excel on Windows saves as plain CSV", async () => {
        // "CSV (Comma delimited)" is written in Windows-1252, where each of these letters is one byte
        const bytes = Uint8Array.from(CSV, (c) => c.charCodeAt(0));
        expect(await importedNames(bytes)).toEqual(["José Núñez"]);
    });
});
