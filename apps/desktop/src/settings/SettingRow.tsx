import type { ReactNode } from "react";
import { clsx } from "clsx";

/**
 * A setting: label (and optional help) left, control right. A control too wide to sit beside
 * its label wraps onto its own line, so switches stay beside their labels in a narrow window;
 * `stacked` always puts the control under the label.
 */
export default function SettingRow({
    label,
    htmlFor,
    description,
    stacked = false,
    children,
}: {
    label: ReactNode;
    htmlFor?: string;
    description?: ReactNode;
    stacked?: boolean;
    children: ReactNode;
}) {
    return (
        <div
            className={clsx(
                "flex min-h-40 py-4",
                stacked
                    ? "flex-col gap-8"
                    : "flex-wrap items-center justify-between gap-x-16 gap-y-8",
            )}
        >
            <div
                className={clsx(
                    "flex min-w-0 flex-col gap-2",
                    !stacked && "grow basis-160",
                )}
            >
                <label htmlFor={htmlFor} className="text-body text-text">
                    {label}
                </label>
                {description && (
                    <p className="text-sub text-text-subtitle">{description}</p>
                )}
            </div>
            <div className="max-w-full shrink-0">{children}</div>
        </div>
    );
}
