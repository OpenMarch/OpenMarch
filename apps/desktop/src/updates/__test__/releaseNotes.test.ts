import { describe, expect, it } from "vitest";
import { releaseNoteSections } from "../releaseNotes";

const notes = (html: string, version = "0.2.1") => ({ version, html });

describe("releaseNoteSections", () => {
    it("keeps the bold start of each change and leaves the rest of the page out", () => {
        // From the 0.2.1 release, as GitHub's feed renders it
        expect(
            releaseNoteSections([
                notes(`<p>OpenMarch 0.2.1 fixes problems people ran into in 0.2.0.</p>
<h2>Fixed</h2>
<ul>
<li><strong>MusicXML import when you make a new show.</strong> Importing a score failed. It works again.</li>
<li><strong>The field in the Linux Snap.</strong> It now draws the field.</li>
</ul>
<h2>New</h2>
<ul>
<li><strong>A back arrow in Settings</strong> takes you out of Settings.</li>
</ul>
<h2>Updating</h2>
<ul>
<li><strong>From 0.2.0:</strong> OpenMarch downloads and installs updates itself.</li>
</ul>`),
            ]),
        ).toEqual([
            {
                heading: "Fixed",
                items: [
                    "MusicXML import when you make a new show",
                    "The field in the Linux Snap",
                ],
            },
            { heading: "New", items: ["A back arrow in Settings"] },
        ]);
    });

    it("uses the first sentence of a change with no bold start", () => {
        expect(
            releaseNoteSections([
                notes(
                    `<h2>Fixed</h2><ul>
<li>Opening 0.1.7 shows works again. It failed on Windows. (<a href="#">#1363</a>)</li>
<li>The trombone slide points <strong>straight</strong> ahead (#1362, #1140)<ul><li>More</li></ul></li>
</ul>`,
                ),
            ]),
        ).toEqual([
            {
                heading: "Fixed",
                items: [
                    "Opening 0.1.7 shows works again",
                    "The trombone slide points straight ahead",
                ],
            },
        ]);
    });

    it("reads bullets wrapped in paragraphs the same way", () => {
        expect(
            releaseNoteSections([
                notes(
                    `<h2>New</h2><ul>
<li>
<p><strong>Add field options</strong> to the toolbar.</p>
</li>
<li>
<p>Export faster. Much faster.</p>
<p>More.</p>
</li>
</ul>`,
                ),
            ]),
        ).toEqual([
            { heading: "New", items: ["Add field options", "Export faster"] },
        ]);
    });

    it("joins skipped versions under one heading, newest first", () => {
        expect(
            releaseNoteSections([
                notes("<h2>New</h2><ul><li>Newest</li></ul>", "0.2.3"),
                notes(
                    "<h2>What’s new</h2><ul><li>Older</li><li>Newest</li></ul>",
                    "0.2.2",
                ),
            ]),
        ).toEqual([{ heading: "New", items: ["Newest", "Older"] }]);
    });

    it("finds nothing in notes without changes", () => {
        expect(releaseNoteSections([])).toEqual([]);
        expect(releaseNoteSections([notes("<p>Hello</p>")])).toEqual([]);
        expect(releaseNoteSections([notes("<h2>Fixed</h2>")])).toEqual([]);
        expect(
            releaseNoteSections([
                notes("<h2>constructor</h2><ul><li>Hi</li></ul>"),
            ]),
        ).toEqual([]);
    });
});
