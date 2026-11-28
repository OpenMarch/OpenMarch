import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { getSectionObjectByName, FAMILIES } from "@/global/classes/Sections";
import type { ActionId } from "@/shortcuts/definitions";
import { registerActionHandler } from "@/shortcuts/registry";
import { getPaletteItems } from "@/shortcuts/palette/sources";
import type { SelectBy } from "../useSelectBy";
import { useSelectByPaletteSource } from "../useSelectByPaletteSource";

/**
 * The command palette reaches Select section, family and tag (#1384): one branch per action,
 * listing the groups someone is in, each running the action with its group.
 */
const t = (key: string, params?: Record<string, unknown>) =>
    tolgee.t(key, params as never);

const unregister: (() => void)[] = [];
function handle(id: ActionId, enabled = true) {
    const run = vi.fn();
    unregister.push(
        registerActionHandler(id, {
            run,
            isEnabled: () => enabled,
            label: () => undefined,
            checked: () => false,
            disabledReason: () => undefined,
        }),
    );
    return run;
}

const by = (tags: SelectBy["tags"]) =>
    ({
        sections: [
            getSectionObjectByName("Flute"),
            getSectionObjectByName("Trumpet"),
        ],
        families: [FAMILIES.Woodwind!, FAMILIES.Brass!],
        tags,
    }) as unknown as SelectBy;

describe("useSelectByPaletteSource", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        unregister.splice(0).forEach((off) => off());
    });

    it("lists Select section, family and tag as branches of the groups, each running its action", () => {
        const section = handle("selectSection");
        handle("selectFamily");
        const tag = handle("selectTag");
        renderHook(() =>
            useSelectByPaletteSource(
                by([{ id: 7, name: "Soloists" }] as never),
            ),
        );
        const items = getPaletteItems({ t });
        const branch = (id: ActionId) =>
            items.find((item) => item.id === `action:${id}`)!;
        expect(branch("selectSection").label).toBe("Select section");
        expect(branch("selectSection").children!().map((c) => c.label)).toEqual(
            ["Flute", "Trumpet"],
        );
        expect(branch("selectFamily").children!().map((c) => c.label)).toEqual([
            "Woodwind",
            "Brass",
        ]);

        branch("selectSection").children!().find((c) => c.label === "Trumpet")!
            .run!();
        expect(section).toHaveBeenLastCalledWith({ section: "Trumpet" });
        branch("selectTag").children!()[0]!.run!();
        expect(tag).toHaveBeenLastCalledWith({ tag: 7 });
    });

    it("leaves out a branch with no group, or one that can't run and can't say why", () => {
        handle("selectSection");
        handle("selectFamily", false);
        handle("selectTag");
        renderHook(() => useSelectByPaletteSource(by([])));
        expect(
            getPaletteItems({ t })
                .map((item) => item.id)
                .filter((id) => id.startsWith("action:select")),
        ).toEqual(["action:selectSection"]);
    });
});
