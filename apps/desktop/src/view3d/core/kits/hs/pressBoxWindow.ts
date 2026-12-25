import { ft } from "../../environment/units";

/** Shared by the opening camera and the detailed press box, before any meshes load. */
export function pressBoxWindow(storyHeight: number) {
    const glassHeight = storyHeight * 0.62;
    const shutterHeight = glassHeight * 0.7;
    const angle = 0.7;
    const hingeOut = 0.18;
    const swing = Math.sin(angle) * shutterHeight;
    return {
        glassHeight,
        shutterHeight,
        angle,
        shutterOut: hingeOut + swing / 2,
        // Keep a sideways pan clear of the open shutter's lower edge.
        eyeOut: Math.max(ft(2), hingeOut + swing + 0.3),
    };
}
