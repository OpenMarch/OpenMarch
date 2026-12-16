import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import FieldPropertiesSelector from "../FieldPropertiesSelector";

const college = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;

const show = (currentTemplate: FieldProperties) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <FieldPropertiesSelector
                currentTemplate={currentTemplate}
                onTemplateChange={vi.fn()}
            />
        </QueryClientProvider>,
    );

afterEach(cleanup);

describe("the new show field picker", () => {
    it("shows the template's translated name, found by its id", () => {
        show(
            new FieldProperties({
                ...college,
                name: "Lincoln High field",
                templateId: "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
            }),
        );
        expect(screen.getByRole("combobox").textContent).toContain(
            "College football field (no end zones)",
        );
    });

    it("finds an old template by its name", () => {
        show(college);
        expect(screen.getByRole("combobox").textContent).toContain(
            "College football field (no end zones)",
        );
    });
});
