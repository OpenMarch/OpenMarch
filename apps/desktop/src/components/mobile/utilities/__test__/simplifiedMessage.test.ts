import { beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { simplifiedOnPhonesMessage } from "../simplifiedMessage";

const prop = (name: string, removed?: boolean) => ({
    kind: "prop" as const,
    id: name,
    name,
    ...(removed && { removed }),
});
const performer = (name: string) => ({
    kind: "performer" as const,
    id: name,
    name,
});

describe("simplifiedOnPhonesMessage", () => {
    beforeAll(async () => {
        await tolgee.run();
    });

    it("says nothing when nothing was left out", () => {
        expect(simplifiedOnPhonesMessage(undefined)).toBeNull();
        expect(
            simplifiedOnPhonesMessage({ simplified: [], partLeftOut: false }),
        ).toBeNull();
    });

    it("says whose drill will look simpler", () => {
        expect(
            simplifiedOnPhonesMessage({
                simplified: [prop("Tarp"), performer("T2")],
            }),
        ).toBe(
            "Uploaded, but Tarp and T2 will look simpler on phones because part of their drill couldn't be sent.",
        );
    });

    it("says a prop left out entirely won't show", () => {
        expect(
            simplifiedOnPhonesMessage({ simplified: [prop("Tarp", true)] }),
        ).toBe(
            "Uploaded, but Tarp won't show on phones because part of the show couldn't be sent.",
        );
    });

    it("says both in one sentence", () => {
        expect(
            simplifiedOnPhonesMessage({
                simplified: [
                    prop("Tarp", true),
                    performer("T1"),
                    performer("T2"),
                    performer("T3"),
                    performer("T4"),
                    performer("T5"),
                ],
            }),
        ).toBe(
            "Uploaded, but Tarp won't show on phones and T1, T2, T3 and 2 more will look simpler, because part of the show couldn't be sent.",
        );
    });

    it("still warns when what was left out has no name", () => {
        expect(
            simplifiedOnPhonesMessage({ simplified: [], partLeftOut: true }),
        ).toBe(
            "Uploaded, but part of the show couldn't be sent, so it will look simpler on phones.",
        );
    });
});
