/**
 * Builds the full venue settings the overlay sends with
 * `window.view3d.requestVenueChange` (ui.md UI-2). The editor validates them
 * again and saves them with undo.
 */
import type {
    LightingPreset,
    VenueKitId,
    VenueParams,
} from "@/view3d/core/types";
import {
    brassFinishOf,
    lightingForKit,
    paramsForKitSwitch,
    parseVenueSettings,
    tubaModelOf,
    type FieldLines,
    type VenueSettings,
} from "@/view3d/core/venueSettings";
import type { Finish, TubaModelId } from "@/view3d/core/instruments/catalog";
import { silkShapeOf, type SilkShapeId } from "@/view3d/core/sizes/silkShapes";
import {
    guardUniformPresetOf,
    uniformPresetOf,
    type GuardUniformPresetId,
    type UniformPresetId,
} from "@/view3d/core/marchers/uniformPresets";
import {
    HAIR_GROUPS,
    hairChoiceOf,
    type HairChoice,
    type HairGroup,
} from "@/view3d/core/marchers/hair";
import type { FlatsArtworkKey } from "@/view3d/core/marchers/uniformArtwork";

export type VenueChange =
    | { kind: "kit"; kit: VenueKitId }
    | { kind: "lighting"; lighting: LightingPreset }
    | { kind: "crowd"; crowd: boolean }
    | { kind: "params"; params: Partial<VenueParams> }
    | { kind: "uniforms"; uniforms: UniformPresetId }
    | { kind: "uniformArtwork"; uniformArtwork: FlatsArtworkKey }
    | { kind: "uniformMode"; uniformMode: string }
    | { kind: "guardUniforms"; guardUniforms: GuardUniformPresetId }
    | { kind: "brassFinish"; brassFinish: Finish }
    | { kind: "tuba"; tuba: TubaModelId }
    | { kind: "silkShape"; silkShape: SilkShapeId }
    | { kind: "fieldLines"; fieldLines: FieldLines }
    | { kind: "hair"; group: HairGroup; hair: HairChoice };

/**
 * Applies one change to the current settings and validates the result.
 * Switching kits keeps the lighting when the new kit supports it, and
 * otherwise uses the new kit's default. Params are kept, unless they are
 * still the old kit's starting params: then the new kit's take their place.
 *
 * @throws a ZodError if the result isn't valid venue settings
 */
export function applyVenueChange(
    current: VenueSettings,
    change: VenueChange,
): VenueSettings {
    switch (change.kind) {
        case "kit":
            return parseVenueSettings({
                ...current,
                kit: change.kit,
                lighting: lightingForKit(change.kit, current.lighting),
                params: paramsForKitSwitch(
                    current.kit,
                    change.kit,
                    current.params,
                ),
            });
        case "lighting":
            return parseVenueSettings({
                ...current,
                lighting: change.lighting,
            });
        case "crowd":
            return parseVenueSettings({ ...current, crowd: change.crowd });
        case "fieldLines":
            return parseVenueSettings({
                ...current,
                fieldLines: change.fieldLines,
            });
        case "uniforms": {
            // a preset takes the band out of any flats uniform, and its mode
            // eslint-disable-next-line @typescript-eslint/no-unused-vars -- left out
            const { uniformArtwork, uniformMode, ...rest } = current;
            return parseVenueSettings({ ...rest, uniforms: change.uniforms });
        }
        case "uniformArtwork": {
            // another uniform starts in its default mode
            // eslint-disable-next-line @typescript-eslint/no-unused-vars -- left out
            const { uniformMode, ...rest } = current;
            return parseVenueSettings({
                ...rest,
                uniformArtwork: change.uniformArtwork,
            });
        }
        case "uniformMode":
            return parseVenueSettings({
                ...current,
                uniformMode: change.uniformMode,
            });
        case "guardUniforms":
            return parseVenueSettings({
                ...current,
                guardUniforms: change.guardUniforms,
            });
        case "brassFinish":
            return parseVenueSettings({
                ...current,
                brassFinish: change.brassFinish,
            });
        case "tuba":
            return parseVenueSettings({ ...current, tuba: change.tuba });
        case "silkShape":
            return parseVenueSettings({
                ...current,
                silkShape: change.silkShape,
            });
        case "hair":
            return parseVenueSettings({
                ...current,
                hair: { ...current.hair, [change.group]: change.hair },
            });
        case "params":
            return parseVenueSettings({
                ...current,
                params: { ...current.params, ...change.params },
            });
    }
}

/** True when the settings differ in anything the overlay can change. */
export function venueChanged(a: VenueSettings, b: VenueSettings): boolean {
    return (
        a.kit !== b.kit ||
        a.lighting !== b.lighting ||
        a.crowd !== b.crowd ||
        uniformPresetOf(a.uniforms) !== uniformPresetOf(b.uniforms) ||
        (a.uniformArtwork ?? null) !== (b.uniformArtwork ?? null) ||
        (a.uniformMode ?? null) !== (b.uniformMode ?? null) ||
        guardUniformPresetOf(a.guardUniforms) !==
            guardUniformPresetOf(b.guardUniforms) ||
        brassFinishOf(a.brassFinish) !== brassFinishOf(b.brassFinish) ||
        tubaModelOf(a.tuba) !== tubaModelOf(b.tuba) ||
        silkShapeOf(a.silkShape) !== silkShapeOf(b.silkShape) ||
        HAIR_GROUPS.some(
            (g) => hairChoiceOf(a.hair?.[g]) !== hairChoiceOf(b.hair?.[g]),
        ) ||
        (a.fieldLines ?? "show") !== (b.fieldLines ?? "show") ||
        a.params.homeColor !== b.params.homeColor ||
        a.params.awayColor !== b.params.awayColor ||
        a.params.endZoneText !== b.params.endZoneText ||
        a.params.endZoneColor !== b.params.endZoneColor
    );
}
