import { afterEach, describe, expect, it } from "vitest";
import { version } from "../../../package.json";
import { BUILD_META_NAME } from "../../../web/offline/protocol";
import { reportContext } from "../ReportBody";

/** What `vite.webOffline.mts` puts in a web build's page */
function buildStamp(buildVersion: string) {
    const meta = document.createElement("meta");
    meta.name = BUILD_META_NAME;
    meta.content = "0123456789abcdef";
    meta.dataset.version = buildVersion;
    document.head.append(meta);
}

afterEach(() => {
    document.head.innerHTML = "";
});

describe("reportContext", () => {
    it("sends the version the web editor's page was built as, which names its commit", () => {
        buildStamp("0.2.1-nightly.20261228.6b9705a33");

        expect(reportContext().appVersion).toBe(
            "0.2.1-nightly.20261228.6b9705a33",
        );
    });

    it("sends the app's version where the page has no build stamp", () => {
        expect(reportContext().appVersion).toBe(version);
    });
});
