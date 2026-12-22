# Work tracking

New work happens on the main repository, `OpenMarch/OpenMarch`: issues, branches and pull requests. Until 0.2.0 shipped (December 2026), development ran on the fork `AlexDumo/OpenMarch-timeline`, with its own project board, milestones, `epic` and `area:` labels and `scripts/om-claim`. Those stay on the fork as history and aren't used for new work.

## Working on an issue

1. **Before you start**, check the issue isn't assigned to someone else or linked to an open pull request. If it is, talk to that person first.
2. **Claim it**: `gh issue edit <n> -R OpenMarch/OpenMarch --add-assignee @me`.
3. **Branch from `origin/main`** and push to `origin` (`git push -u origin HEAD`). Don't name a branch `*-site-preview`: the repository's rules reserve that pattern.
4. **Open the pull request** into `main` with `gh pr create -R OpenMarch/OpenMarch --base main`, using `.github/pull_request_template.md`, and put `Closes #n` in the body. The repository only allows squash merges, and `main` needs every required check to pass.
5. **Stopping without finishing**: unassign yourself and say why in a comment on the issue.

An integration branch for a large feature (such as `shapes/host`) also lives on `origin`. Sub-pull requests target it, and it reaches `main` in one pull request. GitHub only closes issues from pull requests into the default branch, so `Closes #n` in a sub-pull request does nothing: write `Part of #n` there, and put the `Closes #n` lines in the final pull request into `main`.

## Issues filed on the fork

The fork's open issues aren't copied over. To pick one up, open an issue here that links to it, and work from that. Refer to fork issues and pull requests by their full name, `AlexDumo/OpenMarch-timeline#n`, everywhere: a bare `#n` on this repository is a different issue, and `Closes #n` would close it.

## Filing issues

- File on `OpenMarch/OpenMarch` (`gh issue create -R OpenMarch/OpenMarch`).
- Apply a triage label from [triage-labels.md](triage-labels.md).
- Leave the milestone empty unless Alex has said which version it belongs to.

## Handy queries

- Your open work: `gh issue list -R OpenMarch/OpenMarch --assignee @me`
- Open pull requests: `gh pr list -R OpenMarch/OpenMarch`
