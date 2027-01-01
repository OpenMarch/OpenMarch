/** How many times each toast has closed, by its name */
const closed = new Map<string, number>();

/**
 * The id for a toast that replaces itself when it's raised again, such as why an edit was refused.
 * Spread it into the toast's options.
 *
 * Sonner takes a toast away 200 ms after it starts closing, and one raised under the same id in
 * that time goes with it, hardly seen. So once a toast's time is up, the next gets a new id. (Sonner
 * doesn't say when `toast.dismiss()` closes one, so a toast dismissed by its id needs a fixed one.)
 */
export function repeatableToast(name: string) {
    const turn = closed.get(name) ?? 0;
    const onClose = () => void closed.set(name, turn + 1);
    return {
        id: turn === 0 ? name : `${name}-${turn}`,
        onAutoClose: onClose,
        onDismiss: onClose,
    };
}
