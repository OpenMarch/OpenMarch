import assert from "node:assert/strict";
import { test } from "node:test";
import {
    computeStatus,
    findStaleKeys,
    selectBatchKeys,
    shapeLike,
} from "../ai-translate.mjs";

await test("findStaleKeys detects in-place English edits since the snapshot", () => {
    const english = {
        "a.same": "Same",
        "a.changed": "3D View",
        "a.added": "Brand new",
    };
    const snapshot = {
        "a.same": "Same",
        "a.changed": "One camera",
        "a.removed": "Gone",
    };
    assert.deepEqual(findStaleKeys(english, snapshot), ["a.changed"]);
    assert.deepEqual(findStaleKeys(english, null), []);
});

await test("computeStatus reports missing, stale, and orphan keys per language", () => {
    const english = {
        "a.ok": "OK",
        "a.changed": "3D View",
        "a.new": "New feature",
    };
    const snapshot = {
        "a.ok": "OK",
        "a.changed": "One camera",
    };
    const status = computeStatus(english, snapshot, {
        es: { "a.ok": "Aceptar", "a.changed": "Una cámara", "a.old": "Viejo" },
        fr: { "a.ok": "OK", "a.changed": "Une caméra", "a.new": "Nouveau" },
    });

    assert.equal(status.englishCount, 3);
    assert.equal(status.hasSnapshot, true);
    assert.deepEqual(status.staleKeys, ["a.changed"]);
    assert.deepEqual(status.languages.es, {
        translated: 2,
        missing: ["a.new"],
        stale: ["a.changed"],
        orphans: ["a.old"],
    });
    assert.deepEqual(status.languages.fr, {
        translated: 3,
        missing: [],
        stale: ["a.changed"],
        orphans: [],
    });
});

await test("selectBatchKeys selects missing and stale keys by default, and respects flags", () => {
    const english = {
        "a.ok": "OK",
        "a.changed": "3D View",
        "a.new": "New feature",
    };
    const current = {
        "a.ok": "Aceptar",
        "a.changed": "Una cámara",
    };
    const snapshot = {
        "a.ok": "OK",
        "a.changed": "One camera",
    };

    assert.deepEqual(selectBatchKeys(english, current, snapshot), [
        "a.changed",
        "a.new",
    ]);
    assert.deepEqual(
        selectBatchKeys(english, current, snapshot, { missingOnly: true }),
        ["a.new"],
    );
    assert.deepEqual(
        selectBatchKeys(english, current, snapshot, { all: true }),
        ["a.ok", "a.changed", "a.new"],
    );
});

await test("shapeLike drops orphan keys and preserves English key order", () => {
    const englishTree = {
        b: { first: "One", second: "Two" },
        a: "Alpha",
    };
    const shaped = shapeLike(englishTree, {
        a: "Alfa",
        "b.second": "Dos",
        "b.first": "Uno",
        "c.orphan": "Dropped",
    });
    assert.deepEqual(Object.keys(shaped), ["b", "a"]);
    assert.deepEqual(Object.keys(shaped.b), ["first", "second"]);
    assert.deepEqual(shaped, {
        b: { first: "Uno", second: "Dos" },
        a: "Alfa",
    });
});
