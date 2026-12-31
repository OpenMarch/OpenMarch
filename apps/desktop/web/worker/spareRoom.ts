import { dropHalfUpdate } from "../offline/appCache";
import { drop3dFiles } from "../offline/threeD";

type Deps = Parameters<typeof dropHalfUpdate>[0];

/** Whether `drop` had anything to give. One that fails must not stop the save. */
const gave = (what: string, drop: () => Promise<boolean>) =>
    drop().catch((error) => {
        console.warn(`Couldn't give up ${what}:`, error);
        return false;
    });

/**
 * What's a download away goes before any of a show's versions (ADR 0028): a half-downloaded
 * update, which is no use yet, then the 3D View's files. One at a time: whether this gave any
 * room. `onDropped3d` hears when the 3D files went.
 */
export async function dropDownloads(
    deps: Deps,
    onDropped3d: () => void,
): Promise<boolean> {
    if (await gave("a half-downloaded update", () => dropHalfUpdate(deps)))
        return true;
    return gave("the 3D View's files", async () => {
        const dropped = await drop3dFiles(deps, deps.now?.());
        if (dropped) onDropped3d();
        return dropped;
    });
}
