/**
 * The picture part of a transition between two cuts (fork #1524), as the camera rig works it out
 * each frame and `TransitionDraw.tsx` draws it: a crossfade's incoming camera and how far it is
 * in, or how dark a dip to black is. Read every frame without React; the store only says whether
 * one is running, so the draw is mounted while it is.
 */
import { create } from "zustand";
import type { TransitionPose } from "./transitionPose";

export type PictureTransition =
    | {
          readonly kind: "crossfade";
          readonly amount: number;
          readonly pose: TransitionPose;
          /** The incoming camera's Human eye width, drawn through its lens; null for a plain camera */
          readonly eyeWidthDeg: number | null;
          /** The incoming camera focuses, so once in, the post pass draws it (`PostFx.tsx`) */
          readonly focuses: boolean;
      }
    | { readonly kind: "dip"; readonly amount: number };

let current: PictureTransition | null = null;

export const usePictureTransitionStore = create<{
    running: "crossfade" | "dip" | null;
}>(() => ({ running: null }));

/** Sets this frame's picture transition, or none. */
export function setPictureTransition(next: PictureTransition | null): void {
    current = next;
    const running = next?.kind ?? null;
    if (usePictureTransitionStore.getState().running !== running)
        usePictureTransitionStore.setState({ running });
}

/** This frame's picture transition, or null. */
export const pictureTransition = (): PictureTransition | null => current;
