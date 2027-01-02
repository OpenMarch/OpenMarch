import { useMemo } from "react";
import type { UpdateState } from "@/global/updates";
import { releaseNoteSections } from "./releaseNotes";

/** What a version changes, a line each. The notes are in English in every language. */
export default function ReleaseNotesList({
    notes,
}: {
    notes: UpdateState["releaseNotes"];
}) {
    const sections = useMemo(() => releaseNoteSections(notes ?? []), [notes]);
    if (sections.length === 0) return null;
    return (
        <div
            lang="en"
            data-testid="update-release-notes"
            className="flex max-h-[15rem] flex-col gap-10 overflow-y-auto overscroll-contain"
        >
            {sections.map(({ heading, items }) => (
                <section key={heading} className="flex flex-col gap-4">
                    <h3 className="text-sub text-text-subtitle">{heading}</h3>
                    <ul className="text-body text-text marker:text-text-subtitle flex list-disc flex-col gap-2 pl-16">
                        {items.map((item) => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
