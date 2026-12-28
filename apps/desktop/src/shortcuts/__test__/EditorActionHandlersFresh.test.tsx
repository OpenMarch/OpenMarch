import { act, cleanup, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    selectPageAndMarchers,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import { ACTIONS, type ActionId } from "@/shortcuts/definitions";
import {
    actionDisabledReason,
    actionLabelNow,
    hasActionHandler,
    isActionChecked,
    isActionEnabled,
} from "@/shortcuts/registry";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { cancelOrderSweep, openOrderSweep } from "@/pathways/marcherOrderStore";

/**
 * Each set of the editor's handlers renders on its own (`EDITOR_HANDLERS`), so what it says has to
 * follow whatever it reads. After each change, every action must say what the handlers would say
 * were they all mounted again.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(async () => {
    cancelOrderSweep();
    cleanup();
    stopTimelineResolver();
    await tolgee.changeLanguage("en");
    vi.restoreAllMocks();
});

let mountAgain = () => {};
function Handlers() {
    const [mounted, setMounted] = useState(0);
    mountAgain = () => setMounted(mounted + 1);
    return <EditorActionHandlers key={mounted} />;
}

/** What every action says now, as the palette and the buttons read it */
const said = () =>
    Object.fromEntries(
        (Object.keys(ACTIONS) as ActionId[])
            .filter(hasActionHandler)
            .map((id) => [
                id,
                {
                    enabled: isActionEnabled(id),
                    checked: isActionChecked(id),
                    reason: actionDisabledReason(id),
                    label: actionLabelNow(id),
                },
            ]),
    );
const settle = () => act(async () => {});
const expectFresh = async () => {
    await settle();
    const now = said();
    act(() => mountAgain());
    await settle();
    expect(now).toEqual(said());
    return now;
};

const PAGE = 3;

describeDbTests("the editor's handlers", (it) => {
    it("say everything in the language just picked", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<Handlers />, PAGE, []);
        const english = await expectFresh();
        expect(english.setMarcherOrder!.reason).toBe(
            tolgee.t("pathways.order.refuseTwo"),
        );
        await act(() => tolgee.changeLanguage("es"));
        const spanish = await expectFresh();
        expect(spanish.setMarcherOrder!.reason).toBe(
            tolgee.t("pathways.order.refuseTwo"),
        );
        expect(spanish.setMarcherOrder!.reason).not.toBe(
            english.setMarcherOrder!.reason,
        );
    });

    it("say the keys of an open tool in the language just picked", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<Handlers />, PAGE, [1, 2]);
        act(() => {
            openOrderSweep({
                ids: [1, 2],
                at: new Map([
                    [1, { x: 0, y: 0 }],
                    [2, { x: 10, y: 0 }],
                ]),
                beat: 0,
                before: null,
                beforeGuessed: true,
            });
        });
        const english = said().applyShape!.label;
        expect(english).toBe(tolgee.t("pathways.order.done"));
        await act(() => tolgee.changeLanguage("es"));
        expect(said().applyShape!.label).toBe(tolgee.t("pathways.order.done"));
        expect(said().applyShape!.label).not.toBe(english);
    });

    it("follow the settings, the editor mode and the selection", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        const { page } = await setUpFeature(<Handlers />, PAGE, []);
        const before = await expectFresh();
        const setting = async (
            change: Partial<
                ReturnType<typeof useUiSettingsStore.getState>["uiSettings"]
            >,
        ) => {
            act(() => {
                useUiSettingsStore.setState(({ uiSettings }) => ({
                    uiSettings: { ...uiSettings, ...change },
                }));
            });
            return expectFresh();
        };
        const off = await setting({ equipmentIcons: "off" });
        expect(off.equipmentIconsOnDot).not.toEqual(before.equipmentIconsOnDot);
        await setting({ equipmentIcons: "everyone", facingArrows: true });
        await setting({ showHiddenOnField: true, view3dCameraOnField: true });
        await setting({ nextPaths: true, previousPaths: true });
        for (const mode of ["basic", "expert"] as const) {
            act(() => {
                useEditorModeStore.setState({ mode, loaded: true });
            });
            await expectFresh();
        }
        await selectPageAndMarchers(page, [1, 2, 3]);
        await waitFor(() =>
            expect(isActionEnabled("setMarcherOrder")).toBe(true),
        );
        await expectFresh();
        await act(() => tolgee.changeLanguage("es"));
        await expectFresh();
    });
});
