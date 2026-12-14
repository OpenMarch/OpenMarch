import { describe, expect, it } from "vitest";
import { ORDER_CHOICES } from "../../assign";
import { collisions } from "../../geometry/segments";
import { leastTravel } from "../../leastTravel";
import {
    animationCrossings,
    animationSequence,
    ORDER_ANIMATION_SIZE,
    ORDER_ANIMATION_STEP,
    orderAnimation,
} from "../orderAnimations";

/**
 * Who goes where's walking pictures in each option's tip (09-who-goes-where.md, change log rows
 * 12 and 16): seven marchers walk to a new form in a scene that shows why you'd pick the option,
 * who goes where worked out by the real assignment
 */

const sequence = (choice: (typeof ORDER_CHOICES)[number]) =>
    animationSequence(orderAnimation(choice));

describe("who goes where's walking pictures", () => {
    it("shows each option's rule on the new line, read left to right", () => {
        // A ring opened in order around it; a line turned around
        expect(sequence("keep")).toBe("1 2 3 4 5 6 7");
        expect(sequence("reverse")).toBe("7 6 5 4 3 2 1");
        // Each half flipped: the middle of the line at the ends, its ends meeting in the middle
        expect(sequence("inside")).toBe("3 2 1 4 7 6 5");
        // Two lines taking turns, the longer one's last at the end
        expect(sequence("zipper")).toBe("1 1b 2 2b 3 3b 4");
    });

    it("keeps each section on one run of spots, where Least travel mixes them", () => {
        // One section in front, one behind: side by side on the arc
        expect(sequence("sections")).toBe("1 2 3 4 5b 6b 7b");
        const sections = orderAnimation("sections");
        const groups = [...sections.marchers]
            .sort((a, b) => a.to.x - b.to.x)
            .map((m) => m.group)
            .join("");
        expect(groups).toMatch(/^0+1+$|^1+0+$/);
        // Least travel starts from the same block, and interleaves the two sections' spots
        const nearest = orderAnimation("nearest");
        expect(nearest.marchers.map((m) => m.from)).toEqual(
            sections.marchers.map((m) => m.from),
        );
        expect(sequence("nearest")).not.toBe(sequence("sections"));
        expect(animationCrossings(nearest)).toBe(0);
    });

    it("turns a line a quarter turn in order for Best fit, where Least travel would fold it", () => {
        const fit = orderAnimation("fit");
        // The front of the line comes out at the new line's left, the rest in order behind it
        expect(sequence("fit")).toBe("1 2 3 4 5 6 7");
        expect(animationCrossings(fit)).toBe(0);
        expect(collisions(fit.marchers, ORDER_ANIMATION_STEP)).toBe(0);
        // It starts as a line at a right angle to the new one
        expect(new Set(fit.marchers.map((m) => m.from.x)).size).toBe(1);
        expect(new Set(fit.spots.map((p) => p.y)).size).toBe(1);
        // Least travel on the same line: every answer travels the same, and its one isn't in order
        const least = leastTravel(
            fit.marchers.map((m) => m.from),
            fit.spots,
        );
        expect(least).not.toEqual(
            fit.marchers.map((m) => fit.spots.indexOf(m.to)),
        );
        expect(least).not.toEqual([6, 5, 4, 3, 2, 1, 0]);
    });

    it("tells every option apart", () => {
        // By where the marchers start and who ends where: Best fit's line turned in order reads
        // as Keep order's ring does on the new form, from another start
        const all = ORDER_CHOICES.map((choice) => {
            const starts = orderAnimation(choice)
                .marchers.map((m) => `${m.from.x},${m.from.y}`)
                .join(" ");
            return `${starts} > ${sequence(choice)}`;
        });
        expect(new Set(all).size).toBe(ORDER_CHOICES.length);
        // Each option's own start, but for Least travel and Within sections, which share one
        expect(new Set(all.map((a) => a.split(" > ")[0])).size).toBe(
            ORDER_CHOICES.length - 1,
        );
        // Reverse order's walks all cross; Keep order's none
        expect(animationCrossings(orderAnimation("keep"))).toBe(0);
        expect(animationCrossings(orderAnimation("reverse"))).toBe(21);
    });

    it("rings the leader where order matters, and Inside out's two ends", () => {
        const leads = (choice: (typeof ORDER_CHOICES)[number]) => {
            const picture = orderAnimation(choice);
            return picture.marchers
                .filter((m) => m.lead)
                .map((m) => picture.spots.indexOf(m.to));
        };
        // The leader opens the ring at the arc's first spot, and turns around to its last
        expect(leads("keep")).toEqual([0]);
        // Best fit's front end takes the new line's first spot
        expect(leads("fit")).toEqual([0]);
        expect(leads("reverse")).toEqual([6]);
        // The ends meet either side of the middle
        expect(leads("inside")).toEqual([2, 4]);
        for (const choice of ["nearest", "zipper", "sections"] as const)
            expect(leads(choice)).toEqual([]);
    });

    it("gives every marcher their own spot, all inside the picture", () => {
        const { width, height } = ORDER_ANIMATION_SIZE;
        for (const choice of ORDER_CHOICES) {
            const { marchers, spots } = orderAnimation(choice);
            expect(marchers).toHaveLength(7);
            const taken = new Set(marchers.map((m) => `${m.to.x},${m.to.y}`));
            expect(taken.size).toBe(spots.length);
            for (const { from, to } of marchers)
                for (const p of [from, to]) {
                    expect(p.x).toBeGreaterThan(6);
                    expect(p.x).toBeLessThan(width - 6);
                    expect(p.y).toBeGreaterThan(6);
                    expect(p.y).toBeLessThan(height - 6);
                }
        }
    });
});
