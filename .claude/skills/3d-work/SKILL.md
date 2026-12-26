---
name: 3d-work
description: Pick up, resume or finish a 3D View work package (P<phase>.<n>, or C<track>.<n> for the customization track) from docs/3d. Use when asked to work on 3D View, continue 3D work, or run a 3D View work package.
argument-hint: "[P<phase>.<n> | C<track>.<n>]"
---

**Paused:** `docs/3d/WORKER.md` coordinates through the fork's `main`, which no longer
takes new work (development moved to `OpenMarch/OpenMarch` with 0.2.0). Tell
the user, and don't start or resume a package unless they say how to adapt
it. Work goes through issues on `OpenMarch/OpenMarch` instead
(`docs/agents/work-tracking.md`).

Once the user has said how to adapt it, follow `docs/3d/WORKER.md` for work
package `$ARGUMENTS`, with their changes in place of the steps they replace.
If no ID was given, choose one as that file's step 2 describes.

That file is the source of truth; this skill only points to it, so every tool
and person runs the same procedure. Checkpoint as it says, and end with its
`VIEW3D-STATUS:` line.

Don't run the full test suite yourself (`pnpm test`, `pnpm check:full`, all of
`test:history` or e2e): the PR checks run it. Run the type check and focused
tests for the files you change, push, then read the PR checks.

UI must match the app's existing look: read `docs/conventions/ui-styling.md`
(theme radii and font sizes, shared popover and menu classes, `Button`) before
building or restyling any surface.
