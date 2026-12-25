import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render as renderBare, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { TemplateSection } from "../panel/TemplateSection";

const college = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const renamed = (templateId?: string) =>
    new FieldProperties({ ...college, name: "Lincoln High field", templateId });

const render = (section: ReactElement) =>
    renderBare(
        <QueryClientProvider client={new QueryClient()}>
            {section}
        </QueryClientProvider>,
    );

afterEach(cleanup);

describe("the template section of the Field panel", () => {
    it("says a renamed field is still based on its template", () => {
        render(
            <TemplateSection
                fp={renamed("COLLEGE_FOOTBALL_FIELD_NO_END_ZONES")}
            />,
        );
        expect(screen.getByTestId("field-edit-changes").textContent).not.toBe(
            "fieldEditMode.panel.custom",
        );
        expect(screen.getByTestId("field-template-reset")).toBeTruthy();
    });

    it("finds an old file's template by its name", () => {
        render(<TemplateSection fp={college} />);
        expect(screen.getByTestId("field-template-reset")).toBeTruthy();
    });

    it("calls an old file with another name a custom field", () => {
        render(<TemplateSection fp={renamed()} />);
        expect(screen.queryByTestId("field-template-reset")).toBeNull();
    });
});
