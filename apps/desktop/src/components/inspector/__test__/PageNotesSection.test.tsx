import { waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { describeDbTests } from "@/test/base";
import { probed, setUpFeature } from "@/test/featureHarness";
import { InspectorPageProvider } from "../InspectorPageContext";
import { PageNotesSection } from "../PageNotesSection";

/**
 * Page notes still being typed are saved when the window goes away (a reload or quit), not only
 * when the box loses focus, the page changes or playback starts.
 */
describeDbTests("page notes", (it) => {
    it("saves unsaved page notes on pagehide", async ({
        db: _,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers.map((m) => m.id);
        const { result, page } = await setUpFeature(
            <InspectorPageProvider>
                <PageNotesSection />
            </InspectorPageProvider>,
            1,
            [ids[0]!],
        );

        const editor = await waitFor(() => {
            const el = result.container.querySelector(".ProseMirror");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        const user = userEvent.setup();
        await user.click(editor);
        await user.keyboard("Unsaved words");

        // Reload or quit: no blur, no page change, no playback
        window.dispatchEvent(new Event("pagehide"));

        await waitFor(() => {
            const saved = probed().pages.find((p) => p.id === page.id);
            expect(saved?.notes ?? "").toContain("Unsaved words");
        });
    });
});
