# How the release notes are written

The release cut writes the release's notes to `docs/releases/<X.Y.Z>.md`, in the release commit. They are written from what the release's runs delivered, not from the pull requests:

- `## Highlights`, one line per completed spec: its name and its guiding rule folded to one line, else the lede of its title, else its name alone;
- `## Upgrading`, the release's `### X.Y.Z` entry of `docs/upgrading.md`;
- `## What's new`, each completed spec with its lede and guiding rule, and each `cli:`, `config:` or `file:` surface of its sidecar as a bullet: its summary, its name, the current example under `Now:`, and the earlier one folded under `Before` when there was one;
- `## Also in this release`, each plan without a spec;
- `## Fixes` and `## Other`: the commits made outside any run, `fix` under Fixes, `test`, `chore`, `docs`, `refactor`, `style`, `build` and `ci` nowhere, and any other type, or a subject with no type, under Other.

### Where the notes come from

The previous release is the ledger's greatest release below the one being cut, and the range starts at its tag `v<previous>`, so the clone needs the tags (`git fetch --tags`). The runs of the range are the distinct `Short-Name` values of the non-merge commits that carry both a `Run-Id` and a `Short-Name` trailer. Each run is matched to the plan it completed: a plan archived under `docs/plans/archive/` in the range, with status `Completed`, whose run short name equals the trailer. A plan's run short name is its `# ` title slugified, as `phax run` names the run; a headless plan's sidecar may hold another `run.shortName`, written by the planner (the title "plan's" slugifies to `plan-s`, the planner may write `plans`), and a run named after it matches too. The plan's `source-spec` names the spec, and `completes-spec: true` announces that spec in full, from its sidecar (title, guiding rule, surfaces). A plan with `completes-spec: false` is not announced: the notes announce a spec only once a plan completes it. Its run's commits still belong to its run, so they are listed neither under Fixes nor under Other, and its spec is announced in full by the release that ships the plan with `completes-spec: true`.

A review fix pushed onto a run's pull request branch carries `Short-Name: <run short name>` and no `Run-Id`. It joins that run and is listed nowhere. A review fix whose trailer was forgotten is listed by its type, like any commit without a run: `fix` under Fixes, `test`, `chore`, `docs`, `refactor`, `style`, `build` and `ci` nowhere, and any other under Other.

### Refusals and warnings

The source-spec refusals (in neither folder, not a spec path), the spec-sidecar refusals (not JSON, does not decode), the spec's missing-title refusal and the no-sidecar warning concern only a spec announced in full.

The cut refuses, and writes nothing, on a sidecar that does not decode, a plan with no frontmatter or title, a source spec found nowhere, two completed plans with the same run short name, a spec announced in full twice, a surface still holding the placeholder summary, a previous release with no tag, a missing `docs/upgrading.md`, an existing `docs/releases/<version>.md` and a GitHub body over the limit. The CI rehearsal runs the same cut on every push and pull request, so one broken document turns every pull request red until it is fixed.

It only warns, on stderr, when `docs/upgrading.md` has no entry for the version (the notes then have no Upgrading section), when a spec has no sidecar, when a run names no completed plan or a completed plan is named by no run, when a `Short-Name`-only commit names no run of the range, and when a link leaves the repository. Write the `### X.Y.Z` entry of `docs/upgrading.md` before the cut, if the release asks anything of its users.

### Preview

```bash
pnpm release:notes
```

prints the notes of the opened version, and their warnings, without writing anything. Read them before cutting.

### Where the notes are published

- The GitHub Release body is the notes' short form: the file without its examples (the `Now:` blocks and the `Before` folds), with a link to the release's page on the docs site. GitHub caps a body at 125,000 characters, and the workflow fails before building anything if the short form exceeds it. `pnpm exec tsx scripts/release-notes.ts --github-body docs/releases/<X.Y.Z>.md`, run from the repository root, prints it: the file is read relative to the current directory.
- The docs site renders the full file as one page per release, at `/releases/<X-Y-Z>`, newest first under Releases. No release edits the page map.
