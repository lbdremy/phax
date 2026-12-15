# How the release notes are written

The release cut writes the release's notes to `docs/releases/<X.Y.Z>.md`, in the release commit. It writes them from what the release's runs delivered, not from the pull requests. The notes have these sections:

- `## Highlights` has one line per completed spec. The line gives the spec's name with its guiding rule, folded to one line. When the spec has no guiding rule, the name comes with the lede of its title instead. When it has neither, the line gives its name alone.
- `## Upgrading` is the release's `### X.Y.Z` entry of `docs/upgrading.md`.
- `## What's new` gives each completed spec with its lede and its guiding rule. Each `cli:`, `config:` or `file:` surface of the spec's sidecar becomes a bullet. The bullet holds the surface's summary, its name and the current example under `Now:`. When the surface had an earlier example, the bullet also folds it under `Before`.
- `## Also in this release` lists each plan that has no spec.
- `## Fixes` and `## Other` list the commits made outside any run. A `fix` commit goes under Fixes. A `test`, `chore`, `docs`, `refactor`, `style`, `build` or `ci` commit goes nowhere. A commit of any other type, or one whose subject has no type, goes under Other.

### Where the notes come from

The previous release is the greatest release in the ledger that is below the one being cut. The range starts at its tag `v<previous>`, so the clone needs the tags, which `git fetch --tags` fetches. The runs of the range are the distinct `Short-Name` values of the non-merge commits that carry both a `Run-Id` trailer and a `Short-Name` trailer.

Each run is matched to the plan that it completed. That plan is archived under `docs/plans/archive/` in the range, with the status `Completed`, and its run short name equals the trailer. A plan's run short name is its `# ` title slugified, which is how `phax run` names the run. However, the sidecar of a headless plan may hold another `run.shortName`, which the planner wrote, and a run named after that name matches too. For example, the title "plan's" slugifies to `plan-s`, while the planner may write `plans`.

The plan's `source-spec` names the spec. When the plan has `completes-spec: true`, the notes announce that spec in full, from its sidecar, which gives the title, the guiding rule and the surfaces. A plan with `completes-spec: false` is not announced: the notes announce a spec only once a plan completes it. Its run's commits still belong to its run, so they are listed neither under Fixes nor under Other, and its spec is announced in full by the release that ships the plan with `completes-spec: true`.

A review fix that is pushed onto the branch of a run's pull request carries `Short-Name: <run short name>` and no `Run-Id`. So it joins that run, and the notes list it nowhere. A review fix whose trailer was forgotten is listed by its type, like any commit without a run: `fix` under Fixes, `test`, `chore`, `docs`, `refactor`, `style`, `build` and `ci` nowhere, and any other under Other.

### Refusals and warnings

Some refusals and one warning concern only a spec that is announced in full:

- The source-spec refusals, for a spec in neither folder and for a path that is not a spec.
- The spec-sidecar refusals, for a sidecar that is not JSON and for one that does not decode.
- The refusal of a spec that has no title.
- The warning for a spec that has no sidecar.

The cut refuses in the cases below, and when it refuses it writes nothing:

- A sidecar that does not decode.
- A plan with no frontmatter or no title.
- A source spec that is found nowhere.
- Two completed plans with the same run short name.
- A spec that is announced in full twice.
- A surface that still holds the placeholder summary.
- A previous release that has no tag.
- A missing `docs/upgrading.md`.
- A `docs/releases/<version>.md` that already exists.
- A GitHub body over the limit.

The CI rehearsal runs the same cut on every push and every pull request. So one broken document turns every pull request red until someone fixes it.

The cut only warns, on stderr, in the cases below:

- `docs/upgrading.md` has no entry for the version. The notes then have no Upgrading section.
- A spec has no sidecar.
- A run names no completed plan, or a completed plan is named by no run.
- A commit that carries only `Short-Name` names no run of the range.
- A link leaves the repository.

If the release asks anything of its users, write the `### X.Y.Z` entry of `docs/upgrading.md` before the cut.

### Preview

```bash
pnpm release:notes
```

This command prints the notes of the opened version and their warnings, and it writes nothing. Read the notes before you cut the release.

### Where the notes are published

- The body of the GitHub Release is the short form of the notes. The short form is the file without its examples, which are the `Now:` blocks and the `Before` folds, and it comes with a link to the release's page on the docs site. GitHub caps a body at 125,000 characters. When the short form exceeds that cap, the workflow fails before it builds anything. To print the short form, run `pnpm exec tsx scripts/release-notes.ts --github-body docs/releases/<X.Y.Z>.md` from the repository root, because the command reads the file relative to the current directory.
- The docs site renders the full file as one page per release, at `/releases/<X-Y-Z>`. The pages are listed under Releases, newest first. No release edits the page map.
