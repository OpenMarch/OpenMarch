# Pre-commit Hook Troubleshooting

If formatting issues are getting through to CI despite lint-staged being configured:

1. **Check if pre-commit hook is executable:**

   ```bash

   ls -la .husky/pre-commit
   ```

2. **If not executable (`-rw-r--r--` instead of `-rwxr-xr-x`):**

   ```bash

   chmod +x .husky/pre-commit
   ```

3. **Reinstall husky hooks:**

   ```bash

   pnpm exec husky
   ```

The hook is tracked as executable in git (100755), but local filesystems can sometimes strip the permission.

## Lint runs out of memory

`eslint` in `apps/desktop` uses type information from the repo-root `tsconfig.json`, which has
no `include`, so it builds a TypeScript program for the whole monorepo (about 15,000 files) and
type-checks all 2,900 files the desktop lint covers. Its live heap peaks near 4 GB, right at
Node's default heap limit (about 4 GB on machines with 16 GB of memory or more), so the run
can die with `JavaScript heap out of memory` (exit 134).

The desktop `lint`, `lint:check`, and `fix` scripts and the pre-commit hook set
`--max-old-space-size=8192`, so `pnpm lint`, `pnpm check:quick`, and commits don't depend on
Node's default. When running ESLint on desktop files any other way, set it yourself:

```bash
NODE_OPTIONS=--max-old-space-size=8192 pnpm exec eslint apps/desktop/src
```
