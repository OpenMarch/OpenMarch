import type { ReactNode } from "react";

/** One labelled part of the report form */
export default function Field({
    label,
    htmlFor,
    children,
}: {
    label: ReactNode;
    htmlFor?: string;
    children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-8">
            {htmlFor ? (
                <label htmlFor={htmlFor} className="text-body font-medium">
                    {label}
                </label>
            ) : (
                <span className="text-body font-medium">{label}</span>
            )}
            {children}
        </div>
    );
}
