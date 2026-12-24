import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * What the views keep between edits is for drawing. An edit decides and checks from the database,
 * inside its own transaction, so nothing that writes may reach the modules that keep it, however
 * many imports lie between.
 */

const SRC = path.resolve(__dirname, "../..");
const WRITERS = ["db-functions", "commands", "agents", "drillImport"];
const VIEW_STATE = [
    "timeline/useTimelineTracks.ts",
    "timeline/useTimelineSelectionHost.ts",
    "timeline/timelineRowsEpoch.ts",
    "timeline/timelineViewsCheck.ts",
    "hooks/queries/useBasicRows.ts",
];
/**
 * The one way through. Basic's commands leave out the marchers its locks show before they ask for
 * an edit, so what's written matches what the person sees locked, and those locks are drawn from
 * Basic's rows. The edit itself checks the locks again, from the database, inside its transaction
 * (`setPositionsAtBeatInTransaction`, `refuseLockedArrivals`).
 */
const ALLOWED = "timeline/basicLocks.ts";

const filesIn = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory())
            return entry.name === "__test__" ? [] : filesIn(file);
        return /\.tsx?$/.test(entry.name) ? [file] : [];
    });

/** The source file `specifier` means in `file`; null for a package or another kind of file */
const resolveImport = (file: string, specifier: string): string | null => {
    const base = specifier.startsWith("@/")
        ? path.join(SRC, specifier.slice(2))
        : specifier.startsWith(".")
          ? path.resolve(path.dirname(file), specifier)
          : null;
    if (base === null) return null;
    const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
        .map((end) => base + end)
        .find((name) => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
    return found && /\.tsx?$/.test(found) ? found : null;
};

const loads = new Map<string, readonly string[]>();
/** What `file` loads as it runs: imports, re-exports and `import()`, not type-only ones */
const loadedBy = (file: string): readonly string[] => {
    const known = loads.get(file);
    if (known) return known;
    const loaded: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) {
            const { importClause: clause, moduleSpecifier } = node;
            const names =
                clause?.namedBindings && ts.isNamedImports(clause.namedBindings)
                    ? clause.namedBindings.elements
                    : [];
            const onlyTypes =
                clause?.isTypeOnly ||
                (!clause?.name &&
                    names.length > 0 &&
                    names.every((name) => name.isTypeOnly));
            if (!onlyTypes)
                loaded.push((moduleSpecifier as ts.StringLiteral).text);
        } else if (ts.isExportDeclaration(node)) {
            if (node.moduleSpecifier && !node.isTypeOnly)
                loaded.push((node.moduleSpecifier as ts.StringLiteral).text);
        } else if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            node.arguments[0] &&
            ts.isStringLiteralLike(node.arguments[0])
        )
            loaded.push(node.arguments[0].text);
        ts.forEachChild(node, visit);
    };
    const text = fs.readFileSync(file, "utf8");
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
    loads.set(file, loaded);
    return loaded;
};

/**
 * The shortest chain of imports from a file of `from` to each of `targets` it reaches, as paths
 * under `src`, without going through `closed`.
 */
const chainsTo = (
    from: readonly string[],
    targets: readonly string[],
    closed: readonly string[] = [],
): { chains: string[][]; reached: number } => {
    const cameFrom = new Map<string, string | null>(
        from.map((file) => [file, null]),
    );
    const name = (file: string) => path.relative(SRC, file);
    // A Map's iteration takes in what is added on the way
    for (const file of cameFrom.keys()) {
        if (closed.includes(name(file))) continue;
        for (const specifier of loadedBy(file)) {
            const next = resolveImport(file, specifier);
            if (next && !cameFrom.has(next)) cameFrom.set(next, file);
        }
    }
    const chains = targets
        .map((target) => path.join(SRC, target))
        .filter((target) => cameFrom.has(target))
        .map((target) => {
            const chain: string[] = [];
            for (
                let file: string | null = target;
                file;
                file = cameFrom.get(file) ?? null
            )
                chain.unshift(name(file));
            return chain;
        });
    return { chains, reached: cameFrom.size };
};

describe("the rows and tracks the views keep", { timeout: 30_000 }, () => {
    const writers = WRITERS.flatMap((dir) => filesIn(path.join(SRC, dir)));

    it("are where this test looks for them", () => {
        for (const file of [...VIEW_STATE, ALLOWED])
            expect(fs.existsSync(path.join(SRC, file)), file).toBe(true);
    });

    it("are reached by nothing that writes, directly or through other modules", () => {
        const { chains, reached } = chainsTo(writers, VIEW_STATE, [ALLOWED]);
        expect(chains.map((chain) => chain.join(" -> "))).toEqual([]);
        // Not for want of following the imports
        expect(writers.length).toBeGreaterThan(100);
        expect(reached).toBeGreaterThan(writers.length * 2);
    });

    it("are found through other modules when they are reached", () => {
        const { chains } = chainsTo(writers, ["hooks/queries/useBasicRows.ts"]);
        expect(chains).toHaveLength(1);
        // Take the exception out once nothing needs it
        expect(chains[0]!.at(-2)).toBe(ALLOWED);
    });

    it("aren't asked for by the database functions through Basic's locks either", () => {
        // They load that module through a barrel (`page.ts`), and use nothing of it
        const asking = filesIn(path.join(SRC, "db-functions")).filter((file) =>
            loadedBy(file).some(
                (specifier) =>
                    resolveImport(file, specifier) === path.join(SRC, ALLOWED),
            ),
        );
        expect(asking.map((file) => path.relative(SRC, file))).toEqual([]);
    });
});
