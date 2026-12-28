import type { ReactNode } from "react";
import { SealWarningIcon } from "@phosphor-icons/react";

/** What stops the new show from being saved, and what to do about it */
export default function NewShowProblem({ children }: { children: ReactNode }) {
    return (
        <div
            role="alert"
            className="bg-red/10 border-red/30 rounded-6 text-body flex items-start gap-8 border px-12 py-8 leading-tight"
        >
            <SealWarningIcon size={16} className="text-red mt-[2px] shrink-0" />
            <p className="min-w-0 break-words">{children}</p>
        </div>
    );
}
