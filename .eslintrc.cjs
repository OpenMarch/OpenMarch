/* eslint-env node */
// The spell checker's unicode-escape pattern takes "udedF" out of `excludedFiles`
// cspell:ignore iles udedF

/**
 * Class names that bypass the theme's tokens (docs/conventions/ui-styling.md), as
 * no-restricted-syntax entries for string literals and template strings.
 */
function uiStyleRestrictions() {
    const checks = [
        {
            // text-[11px], text-[0.8rem]: use text-micro / text-sub / text-body / text-h*
            pattern: String.raw`(^|[\s:"'\x60])text-\[\d`,
            message:
                "Use a theme font size (text-sub, text-body, text-h5..h1; text-micro only for timeline/tempo lane labels), not text-[Npx]. See docs/conventions/ui-styling.md.",
        },
        {
            // text-xs, text-sm, text-lg: Tailwind's sizes are removed in apps/desktop/src/styles/index.css
            pattern: String.raw`(^|[\s:"'\x60])text-(xs|sm|base|lg|\d*xl)($|[\s"'\x60])`,
            message:
                "Use a theme font size (text-sub, text-body, text-h5..h1; text-micro only for timeline/tempo lane labels). Tailwind's text-xs/sm/base/lg/xl don't exist in this app. See docs/conventions/ui-styling.md.",
        },
        {
            // rounded-[3px], rounded-t-[5px]; rounded-2 / rounded-sm etc. aren't the theme's radii
            pattern: String.raw`(^|[\s:"'\x60])rounded(-(t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-(\[|(2|xs|sm|md|lg|xl|2xl|3xl)($|[\s"'\x60]))`,
            message:
                "Use a theme radius (rounded-4, rounded-6, rounded-8, ..., rounded-full), not rounded-[..] or Tailwind's default names; rounded-2 does not exist. See docs/conventions/ui-styling.md.",
        },
    ];
    return checks.flatMap(({ pattern, message }) => [
        { selector: `Literal[value=/${pattern}/]`, message },
        { selector: `TemplateElement[value.raw=/${pattern}/]`, message },
    ]);
}

/**
 * Writes on the renderer's shared connection outside its write lock, as no-restricted-syntax
 * entries. One that lands inside another edit's open transaction joins it (and is lost if that
 * rolls back), and a second transaction fails to begin. `tx` is a transaction already open.
 */
function writeLockRestrictions() {
    const message =
        "Write inside transactionWithHistory, or wrap this in withTimelineWriteLock(() => ...) (never inside either: the lock isn't re-entrant). To only read, drop the transaction and read `db` under the lock. See docs/conventions/database-transactions.md.";
    const unlocked =
        ":not(CallExpression[callee.name='withTimelineWriteLock'] *)";
    return [
        `CallExpression[callee.property.name='transaction'][callee.object.name!='tx']${unlocked}`,
        `CallExpression[callee.name='editTransaction']${unlocked}`,
        `CallExpression[callee.object.name=/^(db|database)$/][callee.property.name=/^(insert|update|delete)$/]${unlocked}`,
        `CallExpression[callee.object.property.name=/^(db|database)$/][callee.property.name=/^(insert|update|delete)$/]${unlocked}`,
        // `db!` and `(db as DbConnection)`
        `CallExpression[callee.object.expression.name=/^(db|database)$/][callee.property.name=/^(insert|update|delete)$/]${unlocked}`,
    ]
        .map((selector) => ({ selector, message }))
        .concat({
            selector:
                "CallExpression[callee.name=/^(withTimelineWriteLock|transactionWithHistory)$/] CallExpression[callee.name=/^(withTimelineWriteLock|transactionWithHistory)$/]",
            message:
                "The write lock isn't re-entrant: this would wait for itself forever. Pass `tx` to an ...InTransaction function instead. See docs/conventions/database-transactions.md.",
        });
}

module.exports = {
    extends: [
        "eslint:recommended",
        "react-app",
        "plugin:astro/recommended",
        "plugin:@tanstack/query/recommended",
    ],
    ignorePatterns: [
        "**/node_modules/*",
        "**/dist/*",
        "**/dist-electron/*",
        "**/dist-browser/*",
        "**/dist-browser-host/*",
        "**/dist-web/**",
        "**/build/*",
        "**/src/styles/**/*.css",
        ".eslintrc.cjs",
        "**/astro.d.ts",
    ],
    parser: "@typescript-eslint/parser",
    parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: __dirname,
    },
    root: true,
    globals: {
        console: "readonly",
        exports: "readonly",
    },
    env: {
        node: true,
        es6: true,
    },
    plugins: ["eslint-plugin-react"],
    rules: {
        "no-console": [
            "warn",
            {
                allow: ["error", "warn", "debug"],
            },
        ],
        "@typescript-eslint/no-var-requires": "off",
        "@typescript-eslint/no-floating-promises": "error",
        "react/prop-types": "warn",
        "react/no-unescaped-entities": "warn",
        "react/jsx-key": "warn",
        "react-hooks/rules-of-hooks": "error",
        "react-hooks/exhaustive-deps": "warn",
        "max-lines-per-function": [
            "warn",
            {
                max: 80,
                skipBlankLines: true,
                skipComments: true,
            },
        ],
    },
    overrides: [
        {
            // The root tsconfig has no `include`, so its program is the whole
            // monorepo; type-checking the UI package against it took over 4 GB.
            // The package's own tsconfig covers every file it lints.
            files: ["packages/ui/**"],
            parserOptions: {
                project: "./packages/ui/tsconfig.json",
            },
        },
        {
            // UI style tokens (docs/conventions/ui-styling.md): font sizes and corner radii
            // come from the theme in packages/ui/src/tailwind.css, never one-off values
            files: [
                "apps/desktop/src/**/*.{ts,tsx}",
                "packages/ui/src/**/*.{ts,tsx}",
            ],
            excludedFiles: ["**/__test__/**", "**/*.test.*", "**/*.stories.*"],
            rules: {
                "no-restricted-syntax": [
                    "error",
                    "WithStatement",
                    ...uiStyleRestrictions(),
                ],
            },
        },
        {
            // The write lock (docs/conventions/database-transactions.md). A later override
            // replaces the rule's options, so the style tokens are repeated. history.ts is the
            // lock itself and takes it by its inner name
            files: ["apps/desktop/src/**/*.{ts,tsx}"],
            excludedFiles: [
                "**/__test__/**",
                "**/*.test.*",
                "**/*.stories.*",
                "apps/desktop/src/test/**",
                "apps/desktop/src/db-functions/history.ts",
            ],
            rules: {
                "no-restricted-syntax": [
                    "error",
                    "WithStatement",
                    ...uiStyleRestrictions(),
                    ...writeLockRestrictions(),
                ],
            },
        },
        {
            // Disable for tests and React components
            files: ["*.test.ts*", "**/*.tsx"],
            rules: {
                "max-lines-per-function": "off",
            },
        },
        {
            // Define the configuration for `.astro` file.
            files: ["*.astro"],
            // Allows Astro components to be parsed.
            parser: "astro-eslint-parser",
            // Parse the script in `.astro` as TypeScript by adding the following configuration.
            // It's the setting you need when using TypeScript.
            parserOptions: {
                parser: "@typescript-eslint/parser",
                extraFileExtensions: [".astro"],
                // Without type information: building it for an .astro file runs ESLint out of
                // memory (over 8 GB for packages/ui's few components), which fails CI's lint
                project: null,
            },
            rules: {
                ...Object.keys(require("eslint-plugin-react").rules).reduce(
                    (acc, rule) => {
                        acc[`react/${rule}`] = "off";
                        return acc;
                    },
                    {},
                ),
                // Needs type information
                "@typescript-eslint/no-floating-promises": "off",
            },
        },
    ],
    settings: {
        react: {
            version: "detect",
        },
    },
};
