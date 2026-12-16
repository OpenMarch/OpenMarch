import {
    mutationOptions,
    queryOptions,
    type QueryClient,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import {
    addCameraCut,
    deleteCameraCut,
    getCameraCuts,
    moveCameraCut,
    setCameraCutCamera,
    setCameraCutTransition,
    type CameraCut,
    type CutTransition,
} from "@/db-functions/cameraCuts";
import { DEFAULT_STALE_TIME } from "./constants";

/**
 * Matches the table name, so undo and redo (which invalidate by table name) refresh it, and the
 * editor relays it to the 3D View, which reads the cuts through its own read-only SQL.
 * `cinema_sequences` maps here too (`utils.ts`). Deleting or replacing beats carries cuts, so
 * those write paths invalidate this key as they do the cues'.
 */
export const cameraCutKeys = {
    all: () => ["cinema_shots"] as const,
};

/** The camera lane's cuts, in show order (ADR 0021). */
export const cameraCutsQueryOptions = () =>
    queryOptions<CameraCut[]>({
        queryKey: cameraCutKeys.all(),
        queryFn: async () => await getCameraCuts({ db }),
        staleTime: DEFAULT_STALE_TIME,
    });

/** One edit to the camera lane, each one undo step. */
export type CameraCutEdit =
    | { kind: "add"; beatId: number; cameraId: string }
    | { kind: "move"; cutId: number; beatId: number }
    | { kind: "setCamera"; cutId: number; cameraId: string }
    | {
          kind: "setTransition";
          cutId: number;
          transition: CutTransition;
          counts?: number;
      }
    | { kind: "delete"; cutId: number };

async function applyCameraCutEdit(edit: CameraCutEdit): Promise<void> {
    switch (edit.kind) {
        case "add":
            await addCameraCut({ db, ...edit });
            return;
        case "move":
            await moveCameraCut({ db, ...edit });
            return;
        case "setCamera":
            await setCameraCutCamera({ db, ...edit });
            return;
        case "setTransition":
            await setCameraCutTransition({ db, ...edit });
            return;
        case "delete":
            await deleteCameraCut({ db, ...edit });
            return;
    }
}

export const editCameraCutsMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: applyCameraCutEdit,
        onSettled: async () => {
            await qc.invalidateQueries({ queryKey: cameraCutKeys.all() });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("cameraLane.errors.edit"), e, variables);
        },
    });
