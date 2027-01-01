import { expect, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describeDbTests } from "@/test/base";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import {
    utilityKeys,
    getUtilityQueryOptions,
} from "@/hooks/queries/useUtility";
import { relayInvalidations } from "../useView3dPublisher";

describeDbTests("the 3D View after a page edit in the editor", (it) => {
    it("is told to read the last page's length again", async ({
        db: _,
        marchersAndPages: __,
    }) => {
        const editor = new QueryClient();
        // Shown in the editor, so a page edit puts the new length straight in its cache
        const stop = new QueryObserver(
            editor,
            getUtilityQueryOptions(),
        ).subscribe(() => {});
        const send = vi.fn();
        const stopRelay = relayInvalidations(editor, send);

        await invalidatePageQueries(editor);

        expect(send.mock.calls.flat(2)).toContainEqual(utilityKeys.all());
        stopRelay();
        stop();
        editor.clear();
    });
});
