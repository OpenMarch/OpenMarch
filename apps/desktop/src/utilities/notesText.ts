import DOMPurify from "dompurify";

const LINE_TAGS = new Set([
    "P",
    "DIV",
    "LI",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
]);

/** A place in the notes: before `node`, or `offset` characters into it when it is text */
type Cut = { node: Node; offset?: number };

/** Removes everything from the cut on, and the parents that removing `node` leaves empty */
function cutNotes(root: Node, { node, offset }: Cut) {
    let emptied = offset === undefined;
    if (!emptied) node.textContent = node.textContent!.slice(0, offset);
    for (let at = node; at !== root; ) {
        const parent = at.parentNode!;
        while (at.nextSibling) parent.removeChild(at.nextSibling);
        if (emptied) parent.removeChild(at);
        emptied &&= !parent.hasChildNodes();
        at = parent;
    }
}

/**
 * Notes cut to `maxLines` lines and `maxChars` characters of text, with "..." after a cut. The
 * formatting stays. Only lines with text count: a paragraph, a list item, a heading or a line break
 * starts one, and a line that wraps on the page is still one.
 */
export function truncateHtmlNotes(
    html: string,
    maxLines: number,
    maxChars: number,
): string {
    if (!html) return "";
    const root = DOMPurify.sanitize(html, {
        ALLOWED_TAGS: [
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
            "p",
            "div",
            "br",
            "strong",
            "b",
            "em",
            "i",
            "ul",
            "ol",
            "li",
        ],
        ALLOWED_ATTR: [],
        RETURN_DOM: true,
    });
    if (!root) return "";

    let lines = 0;
    let chars = 0;
    // No text on this line yet, and the first break since the last text: where a cut goes
    let blank = true;
    let firstBreak: Cut | undefined;
    const breakLine = (at: Cut) => {
        blank = true;
        firstBreak ??= at;
    };

    /** The cut to make, once text passes a limit */
    const findCut = (node: Node): Cut | undefined => {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent!;
            for (let offset = 0; offset < text.length; offset++, chars++) {
                // Notes imported before they were stored as HTML have line breaks of their own
                if (text[offset] === "\n") breakLine({ node, offset });
                if (!text[offset]!.trim()) continue;
                if (chars >= maxChars || (blank && lines === maxLines))
                    return firstBreak ?? { node, offset };
                if (blank) lines++;
                blank = false;
                firstBreak = undefined;
            }
            return undefined;
        }
        const startsLine = LINE_TAGS.has(node.nodeName);
        if (startsLine || node.nodeName === "BR") breakLine({ node });
        for (const child of node.childNodes) {
            const cut = findCut(child);
            if (cut) return cut;
        }
        if (startsLine) blank = true;
        return undefined;
    };
    const cut = findCut(root);
    if (cut) cutNotes(root, cut);
    return cut ? `${root.innerHTML}...` : root.innerHTML;
}

export function notesHtmlToPlainText(html: string): string {
    if (!html) return "";

    // Sanitize HTML to remove unsafe tags and get text
    // We strip all tags here to get plain text
    let text = DOMPurify.sanitize(html, {
        ALLOWED_TAGS: [],
        ALLOWED_ATTR: [],
    });

    // Decode HTML entities
    const entityMap: Record<string, string> = {
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&#39;": "'",
        "&apos;": "'",
        "&amp;": "&",
    };
    // Decode entities - handling &amp; last to avoid double-unescaping
    text = text.replace(
        /&(?:lt|gt|quot|#39|apos|amp);/g,
        (match) => entityMap[match] || match,
    );
    text = text.replace(/&#(\d{1,6});/g, (match, num) => {
        const code = parseInt(num, 10);
        if (code >= 0 && code <= 0x10ffff) {
            try {
                return String.fromCodePoint(code);
            } catch {
                return match;
            }
        }
        return match;
    });
    text = text.replace(/&#x([0-9a-fA-F]{1,6});/g, (match, hex) => {
        const code = parseInt(hex, 16);
        if (code >= 0 && code <= 0x10ffff) {
            try {
                return String.fromCodePoint(code);
            } catch {
                return match;
            }
        }
        return match;
    });

    return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** Plain text as the notes editor stores it: every character kept as text, and its line breaks */
export function plainTextToNotesHtml(text: string): string {
    const escaped = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    return `<p>${escaped.replace(/\r\n?|\n/g, "<br>")}</p>`;
}
