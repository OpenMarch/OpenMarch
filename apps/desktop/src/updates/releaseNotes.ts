import type { UpdateReleaseNotes } from "@/global/updates";

export interface ReleaseNoteSection {
    readonly heading: string;
    readonly items: readonly string[];
}

/**
 * The headings whose bullets say what changed. Everything else on a release page (how to
 * update, what to test, known problems) stays there. docs/releases/beta.md tells whoever writes
 * the notes about these.
 */
const CHANGE_HEADINGS = new Map([
    ["new", "new"],
    ["what's new", "new"],
    ["changed", "changed"],
    ["fixed", "fixed"],
]);

const plain = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();

/**
 * One line for a bullet: its bold start, or its first sentence when it has none, without the
 * full stop or pull request numbers.
 */
function shortLine(item: Element): string {
    const firstIn = (parent: Element) =>
        [...parent.childNodes].find((node) => plain(node.textContent));
    const start = firstIn(item);
    // Bullets with blank lines between them come wrapped in paragraphs
    const first =
        start instanceof Element && start.tagName === "P"
            ? firstIn(start)
            : start;
    const bold = first instanceof Element && /^(STRONG|B)$/.test(first.tagName);
    let line: string;
    if (bold) line = plain(first.textContent);
    else {
        const copy = item.cloneNode(true) as Element;
        copy.querySelectorAll("ul, ol").forEach((list) => list.remove());
        const text = plain(copy.textContent).replace(
            /\s*\(#\d+(?:, #\d+)*\)/g,
            "",
        );
        line = /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
    }
    return line.replace(/[.:]$/, "");
}

/**
 * The changes in some release notes, as headings with a short line each. Several versions' notes
 * join under one heading, named as the newest names it. The HTML is only read as text.
 */
export function releaseNoteSections(
    notes: readonly UpdateReleaseNotes[],
): ReleaseNoteSection[] {
    const sections = new Map<string, { heading: string; items: Set<string> }>();
    for (const { html } of notes) {
        const { body } = new DOMParser().parseFromString(html, "text/html");
        let current: { heading: string; items: Set<string> } | undefined;
        for (const element of body.children) {
            if (/^H[1-6]$/.test(element.tagName)) {
                const heading = plain(element.textContent);
                const kind = CHANGE_HEADINGS.get(
                    heading.toLowerCase().replace("’", "'"),
                );
                current = kind ? sections.get(kind) : undefined;
                if (kind && !current) {
                    current = { heading, items: new Set() };
                    sections.set(kind, current);
                }
            } else if (current && /^[UO]L$/.test(element.tagName)) {
                for (const item of element.children) {
                    const line = shortLine(item);
                    if (line) current.items.add(line);
                }
            }
        }
    }
    return [...sections.values()].flatMap(({ heading, items }) =>
        items.size > 0 ? [{ heading, items: [...items] }] : [],
    );
}
