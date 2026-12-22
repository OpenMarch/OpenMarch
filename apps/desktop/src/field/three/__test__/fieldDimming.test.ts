import { describe, expect, it, vi } from "vitest";
import {
    DIMMED_OPACITY,
    FieldDimming,
    OFF_FIELD_OPACITY,
    SHAPE_FADED_OPACITY,
    writeMarcherDimming,
} from "../fieldDimming";
import { OUTSIDE_SPOTLIGHT_OPACITY } from "@/field/fieldSpotlight";

describe("FieldDimming", () => {
    it("dims everyone but the isolated move's marchers, and nobody without one", () => {
        const dimming = new FieldDimming();
        expect(dimming.isDimmed(1)).toBe(false);
        dimming.set(new Set([1, 2]));
        expect([1, 2, 3].map((id) => dimming.isDimmed(id))).toEqual([
            false,
            false,
            true,
        ]);
        dimming.set(null);
        expect(dimming.isDimmed(3)).toBe(false);
    });

    it("changes nothing, and asks for no frame, when the members are the same", () => {
        const dimming = new FieldDimming();
        const listener = vi.fn();
        dimming.subscribe(listener);
        dimming.set(new Set([1, 2]));
        const version = dimming.version;
        // As the window moves inside the isolated move: a new set, the same members
        dimming.set(new Set([2, 1]));
        dimming.set(null);
        dimming.set(null);
        expect(listener).toHaveBeenCalledTimes(2);
        expect(dimming.version).toBe(version + 1);
    });

    it("an open shape fades everyone else, still readable, and hides its own marchers' dots once drawn (#417)", () => {
        const dimming = new FieldDimming();
        dimming.setFocus(new Set([1, 2]));
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([
            1,
            1,
            SHAPE_FADED_OPACITY,
        ]);
        // Context, not gone (owner: 12% "looks empty"): clearly secondary but visible
        expect(SHAPE_FADED_OPACITY).toBeGreaterThanOrEqual(0.35);
        expect(SHAPE_FADED_OPACITY).toBeLessThanOrEqual(0.45);
        expect(dimming.labelShown(3)).toBe(true);

        dimming.setFocus(new Set([1, 2]), { hideMembers: true });
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([
            0,
            0,
            SHAPE_FADED_OPACITY,
        ]);
        expect(dimming.labelShown(1)).toBe(false);
        // The shape's own marchers aren't dimmed for selection: they are the shape
        expect(dimming.isDimmed(1)).toBe(false);

        dimming.setFocus(null);
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([1, 1, 1]);
        expect(dimming.labelShown(3)).toBe(true);
    });

    it("isolation alone dims as before, and a hidden-members change asks for a frame", () => {
        const dimming = new FieldDimming();
        dimming.set(new Set([1]));
        expect(dimming.opacityOf(2)).toBe(DIMMED_OPACITY);
        expect(dimming.labelShown(2)).toBe(true);
        const listener = vi.fn();
        dimming.subscribe(listener);
        dimming.setFocus(new Set([1]));
        dimming.setFocus(new Set([1]), { hideMembers: true });
        dimming.setFocus(new Set([1]), { hideMembers: true });
        expect(listener).toHaveBeenCalledTimes(2);
    });

    it("hides only the shape's marchers while it's seen on its own; the faded rest keep their look (#558)", () => {
        const dimming = new FieldDimming();
        dimming.setFocus(new Set([1, 2]));
        const listener = vi.fn();
        dimming.subscribe(listener);
        dimming.setHidden(new Set([1, 2]));
        dimming.setHidden(new Set([2, 1]));
        expect(listener).toHaveBeenCalledTimes(1);
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([
            0,
            0,
            SHAPE_FADED_OPACITY,
        ]);
        expect([1, 2, 3].map((id) => dimming.isHidden(id))).toEqual([
            true,
            true,
            false,
        ]);
        expect(dimming.labelShown(1)).toBe(false);
        expect(dimming.labelShown(3)).toBe(true);
        // Unrelated marchers stay as dimmed (for selection) as they were
        expect(dimming.isDimmed(3)).toBe(true);

        dimming.setHidden(null);
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([
            1,
            1,
            SHAPE_FADED_OPACITY,
        ]);
        expect(listener).toHaveBeenCalledTimes(2);
    });

    it("a spotlight steps everyone outside it back, further than a shape's fade, and ends at once", () => {
        const dimming = new FieldDimming();
        const listener = vi.fn();
        dimming.subscribe(listener);
        // The open shape's marchers, drawn: their dots are hidden, the rest faded
        dimming.setFocus(new Set([1, 2]), { hideMembers: true });
        dimming.setSpotlight(new Set([1, 2]));
        expect([1, 2, 3].map((id) => dimming.opacityOf(id))).toEqual([
            0,
            0,
            OUTSIDE_SPOTLIGHT_OPACITY,
        ]);
        expect(OUTSIDE_SPOTLIGHT_OPACITY).toBeLessThan(SHAPE_FADED_OPACITY);
        // Outside it nobody can be picked, and the label goes with the dot
        expect(dimming.isDimmed(3)).toBe(true);
        expect(dimming.isDimmed(1)).toBe(false);
        expect(dimming.labelShown(3)).toBe(true);
        expect(dimming.spotlit).toBe(true);

        dimming.setSpotlight(null);
        expect(dimming.opacityOf(3)).toBe(SHAPE_FADED_OPACITY);
        expect(dimming.spotlit).toBe(false);
        // On, off, and the shape's fade before them: three frames asked for, no more
        dimming.setSpotlight(null);
        expect(listener).toHaveBeenCalledTimes(3);
    });

    it("a spotlight on a placed shape steps the others back with nothing else dimming them", () => {
        const dimming = new FieldDimming();
        dimming.setSpotlight(new Set([1]));
        expect([1, 2].map((id) => dimming.opacityOf(id))).toEqual([
            1,
            OUTSIDE_SPOTLIGHT_OPACITY,
        ]);
        expect(dimming.isDimmed(2)).toBe(true);
        // Its own marchers are hidden by the pick session, whatever the spotlight
        dimming.setHidden(new Set([1]));
        expect(dimming.opacityOf(1)).toBe(0);
        dimming.setSpotlight(null);
        expect(dimming.opacityOf(2)).toBe(1);
        expect(dimming.isDimmed(2)).toBe(false);
    });

    it("the marchers layer's buffers: dots fade and rings step back outside a spotlight only", () => {
        const dimming = new FieldDimming();
        const ids = [1, 2, 3];
        // 2 and 3 are selected
        const selected = Uint8Array.from([0, 1, 1]);
        const out = {
            opacity: new Float32Array(3),
            ring: new Float32Array(3),
        };
        const written = () => ({
            opacity: Array.from(out.opacity, (v) => +v.toFixed(2)),
            ring: Array.from(out.ring, (v) => +v.toFixed(2)),
        });

        // Isolation dims a dot and leaves its ring at full strength
        dimming.set(new Set([1, 2]));
        writeMarcherDimming(dimming, ids, selected, out);
        expect(written()).toEqual({
            opacity: [1, 1, DIMMED_OPACITY],
            ring: [0, 1, 1],
        });

        dimming.set(null);
        dimming.setSpotlight(new Set([1, 2]));
        writeMarcherDimming(dimming, ids, selected, out);
        expect(written()).toEqual({
            opacity: [1, 1, OUTSIDE_SPOTLIGHT_OPACITY],
            ring: [0, 1, OUTSIDE_SPOTLIGHT_OPACITY],
        });

        dimming.setSpotlight(null);
        writeMarcherDimming(dimming, ids, selected, out);
        expect(written()).toEqual({ opacity: [1, 1, 1], ring: [0, 1, 1] });
    });
});

describe("FieldDimming faint (Visible cues, fork #1245)", () => {
    it("draws a marcher off the field but shown anyway faint", () => {
        const dimming = new FieldDimming();
        dimming.setFaint(new Set([2]));
        expect(dimming.opacityOf(1)).toBe(1);
        expect(dimming.opacityOf(2)).toBe(OFF_FIELD_OPACITY);
        expect(dimming.isDimmed(2)).toBe(true);
        const version = dimming.version;
        dimming.setFaint(new Set([2]));
        expect(dimming.version).toBe(version);
        dimming.setFaint(null);
        expect(dimming.opacityOf(2)).toBe(1);
    });
});
