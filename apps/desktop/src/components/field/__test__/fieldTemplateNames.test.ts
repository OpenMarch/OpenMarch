// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FIELD_TEMPLATE_IDS } from "@/field/edits";

// The template names are looked up by a key built from the id, which `check:i18n` can't see
const read = (file: string) =>
    JSON.parse(
        readFileSync(path.resolve(__dirname, "../../../..", file), "utf8"),
    );

describe("template names", () => {
    it("every template id has an English name and translator context", () => {
        const english = read("i18n/en.json").fieldProperties.fieldTemplate
            .names as Record<string, string>;
        const context = read("i18n-meta/context.json") as Record<
            string,
            string
        >;
        for (const id of FIELD_TEMPLATE_IDS) {
            expect(english[id], id).toBeTruthy();
            expect(
                context[`fieldProperties.fieldTemplate.names.${id}`],
                id,
            ).toBeTruthy();
        }
    });
});
