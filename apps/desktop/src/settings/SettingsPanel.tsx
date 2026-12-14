import type { ReactNode } from "react";

/**
 * A group of setting rows under an optional heading, drawn like the Inspector's groups: a
 * `text-h5` heading and flat rows on the panel, with space between groups instead of boxes
 * and rules.
 */
export default function SettingsPanel({
    heading,
    children,
}: {
    heading?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="flex flex-col gap-4">
            {heading && <h2 className="text-h5 text-text mb-4">{heading}</h2>}
            <div className="flex flex-col gap-4">{children}</div>
        </section>
    );
}
