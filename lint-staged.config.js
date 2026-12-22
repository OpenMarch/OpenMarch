// ESLint type-checks staged desktop files against the whole repo TypeScript program, which can
// outgrow Node's default heap on a large commit. Same limit as the desktop lint scripts; see
// docs/conventions/troubleshooting.md.
process.env.NODE_OPTIONS = [
    process.env.NODE_OPTIONS,
    "--max-old-space-size=8192",
]
    .filter(Boolean)
    .join(" ");

module.exports = {
    "*.{js,jsx,ts,tsx,astro}": [
        "cspell --no-must-find-files",
        "eslint --fix",
        "prettier --write --ignore-unknown",
    ],
    // Module scripts and specs (e2e specs, docs-media shots): CI's format:check covers them
    "*.{mjs,cjs,mts,cts}": [
        "cspell --no-must-find-files",
        "prettier --write --ignore-unknown",
    ],
    // Styles and pages: CI's format:check covers them too
    "*.{css,scss,html}": "prettier --write --ignore-unknown",
    "*.{json,yml,yaml,json5,md,mdx,mdc}": [
        "cspell --no-must-find-files",
        "prettier --write --ignore-unknown",
    ],
    // Checks the whole desktop app once, whichever of these files changed.
    "apps/desktop/{src/**/*.{ts,tsx},i18n/en.json,i18n-meta/*.json}": () =>
        "pnpm check:i18n",
};
