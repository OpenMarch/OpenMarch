import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@openmarch/ui";
import Toaster from "../Toaster";

function Harness({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
    return (
        <>
            <Dialog open onOpenChange={onOpenChange}>
                <DialogContent aria-describedby={undefined}>
                    <DialogTitle>Settings</DialogTitle>
                </DialogContent>
            </Dialog>
            <Toaster />
        </>
    );
}

describe("a toast over a modal (fork #1497)", () => {
    beforeAll(() => {
        // jsdom has no pointer capture, which sonner's swipe handling calls on press
        Element.prototype.setPointerCapture = () => {};
        Element.prototype.releasePointerCapture = () => {};
    });

    afterEach(() => {
        act(() => {
            toast.dismiss();
        });
        cleanup();
    });

    it("leaves the toaster clickable while Radix sets pointer-events: none on the body", async () => {
        render(<Harness onOpenChange={() => {}} />);
        act(() => {
            toast("Saved", { duration: Infinity });
        });
        await screen.findByText("Saved");
        // What Radix does for a modal
        expect(document.body.style.pointerEvents).toBe("none");
        const toaster = document.body.querySelector("[data-sonner-toaster]");
        expect(toaster).not.toBeNull();
        expect((toaster as HTMLElement).style.pointerEvents).toBe("auto");
    });

    it("keeps the modal open when a toast's action is pressed, and closes it for another outside press", async () => {
        const onOpenChange = vi.fn();
        const onAction = vi.fn();
        render(<Harness onOpenChange={onOpenChange} />);
        act(() => {
            toast("Saved", {
                duration: Infinity,
                action: { label: "Save file", onClick: onAction },
            });
        });
        const action = await screen.findByRole("button", { name: "Save file" });

        fireEvent.pointerDown(action);
        fireEvent.pointerUp(action);
        fireEvent.click(action);
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onOpenChange).not.toHaveBeenCalled();

        fireEvent.pointerDown(document.body);
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });
});
