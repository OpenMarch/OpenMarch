/**
 * The looks this user's new shows start with: the built-in uniforms, the
 * brass finish, the tubas and how each group wears its hair. Saved on this
 * computer from a show's 3D View settings, and copied into each new show when it is made (`newShowCompletion.ts`), so changing
 * them never changes a show that exists. What lives inside one show, an
 * imported uniform or silk Artwork, isn't among them.
 */
import { useSyncExternalStore } from "react";
import * as z from "zod";
import {
    brassFinishOf,
    tubaModelOf,
    venueSettingsSchema,
    type VenueSettings,
} from "@/view3d/core/venueSettings";
import {
    guardUniformPresetOf,
    uniformPresetOf,
} from "@/view3d/core/marchers/uniformPresets";
import {
    groupLooksSchema,
    sameHair,
    type GroupLooks,
} from "@/view3d/core/marchers/groupLooks";

const shape = venueSettingsSchema.shape;
// field by field, so a uniform only a later build has doesn't lose the rest
const looksSchema = z.object({
    uniforms: shape.uniforms.catch(undefined),
    guardUniforms: shape.guardUniforms.catch(undefined),
    brassFinish: shape.brassFinish.catch(undefined),
    tuba: shape.tuba.catch(undefined),
    hair: groupLooksSchema.shape.hair,
});
export type Looks = z.infer<typeof looksSchema>;

export const LOOK_DEFAULTS_STORAGE_KEY = "view3d.lookDefaults";

/** A show's looks, as new ones would start with them. */
export const looksOf = (
    { uniforms, guardUniforms, brassFinish, tuba }: VenueSettings,
    { hair }: GroupLooks,
): Looks => ({ uniforms, guardUniforms, brassFinish, tuba, hair });

export const sameLooks = (a: Looks, b: Looks): boolean =>
    uniformPresetOf(a.uniforms) === uniformPresetOf(b.uniforms) &&
    guardUniformPresetOf(a.guardUniforms) ===
        guardUniformPresetOf(b.guardUniforms) &&
    brassFinishOf(a.brassFinish) === brassFinishOf(b.brassFinish) &&
    tubaModelOf(a.tuba) === tubaModelOf(b.tuba) &&
    sameHair(a.hair, b.hair);

/** The text saved, or null with none or storage blocked. */
function read(): string | null {
    try {
        return window.localStorage.getItem(LOOK_DEFAULTS_STORAGE_KEY);
    } catch {
        return null;
    }
}

function parse(text: string | null): Looks | null {
    if (!text) return null;
    try {
        return looksSchema.parse(JSON.parse(text));
    } catch {
        return null;
    }
}

/** The saved looks, or null when new shows start with OpenMarch's own. */
export const loadLookDefaults = (): Looks | null => parse(read());

const listeners = new Set<() => void>();

/** Saves `looks` for new shows; null forgets them. */
export function saveLookDefaults(looks: Looks | null): void {
    try {
        if (looks)
            window.localStorage.setItem(
                LOOK_DEFAULTS_STORAGE_KEY,
                JSON.stringify(looks),
            );
        else window.localStorage.removeItem(LOOK_DEFAULTS_STORAGE_KEY);
    } catch (error) {
        console.warn("3D View: couldn't save the looks for new shows", error);
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
}

/** The saved looks, kept up with changes in any window. */
export function useLookDefaults(): Looks | null {
    return parse(useSyncExternalStore(subscribe, read));
}
