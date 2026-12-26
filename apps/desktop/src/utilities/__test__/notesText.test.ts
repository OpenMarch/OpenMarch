import { describe, expect, it } from "vitest";
import { plainTextToNotesHtml, truncateHtmlNotes } from "../notesText";

const cut = (html: string, lines = 4, chars = 800) =>
    truncateHtmlNotes(html, lines, chars);

describe("truncateHtmlNotes", () => {
    it.each([
        ["line breaks", "<p>1<br>2<br>3</p>", "<p>1<br>2</p>..."],
        ["paragraphs", "<p>1</p><p>2</p><p>3</p>", "<p>1</p><p>2</p>..."],
        [
            "nested list items",
            "<ul><li><p>1</p><ul><li><p>2</p></li><li><p>3</p></li></ul></li></ul>",
            "<ul><li><p>1</p><ul><li><p>2</p></li></ul></li></ul>...",
        ],
        [
            "breaks inside a list item",
            "<ul><li><p>1<br>2<br>3</p></li></ul>",
            "<ul><li><p>1<br>2</p></li></ul>...",
        ],
        [
            "list items, with the paragraph in each",
            "<ul><li><p>1</p></li><li><p>2</p></li><li><p>3</p></li></ul>",
            "<ul><li><p>1</p></li><li><p>2</p></li></ul>...",
        ],
        ["a heading", "<h1>1</h1><p>2<br>3</p>", "<h1>1</h1><p>2</p>..."],
        ["plain text from older imports", "1\n2\n3", "1\n2..."],
        [
            "formatting around the cut",
            "<p>1<br><strong>2<br>3</strong> 4</p>",
            "<p>1<br><strong>2</strong></p>...",
        ],
    ])("counts %s as lines", (_, html, expected) => {
        expect(cut(html, 2)).toBe(expected);
    });

    it("leaves notes within the limits as they are", () => {
        const html =
            "<h2>Set 4</h2><p>Horns <strong>up</strong> &lt;fast&gt; &amp; go</p>";
        expect(cut(html)).toBe(html);
        expect(cut("<p>1<br>2</p>", 2)).toBe("<p>1<br>2</p>");
    });

    it("doesn't count blank lines", () => {
        const spaced = "<p>1<br><br>2</p><p></p><p> </p>";
        expect(cut(spaced, 2)).toBe(spaced);
        expect(cut("<p>1<br><br>2<br><br>3</p>", 2)).toBe(
            "<p>1<br><br>2</p>...",
        );
        const indented = "<ul>\n  <li>1</li>\n  <li>2</li>\n</ul>";
        expect(cut(indented, 2)).toBe(indented);
    });

    it("gives nothing for empty notes", () => {
        expect(cut("")).toBe("");
        expect(cut("<script>a</script>")).toBe("");
    });

    it("cuts at the character limit, an escaped character counting once", () => {
        expect(cut("<p>ab&lt;<em>cd</em></p><p>e</p>", 4, 4)).toBe(
            "<p>ab&lt;<em>c</em></p>...",
        );
        expect(cut("<p>abcd</p>", 4, 4)).toBe("<p>abcd</p>");
        // no empty bullet is left behind
        expect(cut("<ul><li>abcd</li><li>e</li></ul>", 4, 4)).toBe(
            "<ul><li>abcd</li></ul>...",
        );
    });

    it("cuts an imported page's notes to the lines a chart has room for", () => {
        const lines = Array.from({ length: 12 }, (_, i) => `T${i}: March`);
        expect(cut(plainTextToNotesHtml(lines.join("\n")))).toBe(
            "<p>T0: March<br>T1: March<br>T2: March<br>T3: March</p>...",
        );
    });

    it("drops tags it doesn't allow", () => {
        expect(cut("<p>a<script>b</script><u>c</u></p>")).toBe("<p>ac</p>");
    });
});
