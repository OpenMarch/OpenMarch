import { describe, expect, it } from "vitest";
import en from "../../../i18n/en.json";
import { FILE_ERROR_FALLBACK_KEY, fileErrorKey } from "../shortcutsFileErrors";

describe("fileErrorKey", () => {
    it.each([
        ["EACCES", "permission"],
        ["EPERM", "permission"],
        ["ENOENT", "missing"],
        ["ENOSPC", "diskFull"],
        ["EROFS", "readOnly"],
        ["EISDIR", "folder"],
    ])("%s has its own sentence", (code, name) => {
        expect(fileErrorKey(code)).toBe(`settings.shortcuts.fileError.${name}`);
    });

    it("falls back to the generic sentence for anything else", () => {
        for (const reason of ["unknown", "AbortError", "E_OTHER", "toString"])
            expect(fileErrorKey(reason)).toBe(FILE_ERROR_FALLBACK_KEY);
    });

    it("has a translated sentence for every key it returns, none of them a bare code", () => {
        const strings = en.settings as Record<string, string>;
        const keys = new Set(
            [
                "EACCES",
                "EPERM",
                "ENOENT",
                "ENOTDIR",
                "ENOSPC",
                "EDQUOT",
                "EROFS",
                "EISDIR",
                "EBUSY",
                "ETXTBSY",
                "EMFILE",
                "ENFILE",
                "ENAMETOOLONG",
                "EIO",
                "x",
            ].map(fileErrorKey),
        );
        for (const key of keys) {
            const text = strings[key.replace(/^settings\./, "")];
            expect(text, key).toBeTruthy();
            expect(text).not.toMatch(/\bE[A-Z]{3,}\b/);
        }
    });
});
