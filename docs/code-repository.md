# Process and code in two repositories

You can keep a project's specs, plans, briefs and their approvals in a private **process repository**, and its code in a public **code repository**. phax still judges every plan against the code. This page is for the maintainer who wants that split.

## The layout

Check out the code repository inside the process repository, and keep it out of the process repository's history:

```text
billing/                  the process repository
├── .gitignore            contains /code/
├── phax.json
├── docs/
│   ├── specs/
│   └── plans/
└── code/                 the code repository, its own .git
    └── src/
```

```text
# .gitignore of the process repository
/code/
```

The process repository holds specs, plans, briefs and their approvals. The code repository holds the code and its pull requests. Where run records go depends on the code repository's configuration, as [Records](#records) explains.

If you added `code/` to the process repository before you ignored it, `git add code` recorded it as an embedded repository. Untrack it with `git rm -r --cached code`. An ignore rule alone does not untrack it, and phax refuses a code root that the process repository still tracks.

## Declaring the link

Declare the link in the process repository's `phax.json`:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "code": { "root": "code" }
}
```

`code` is accepted in `phax.json` only. When a `phax.local.json` or `~/.phax/config.json` carries it, phax refuses that file and names it. `root` is a relative path inside the repository. It is written with `/`, and it has no `.`, no `..`, no empty segment and no leading or trailing `/`. It is never the repository root itself. phax resolves it against the repository's root.

The `phax.json` that declares the link is the one that phax reads for every command. That is the nearest `phax.json` as phax walks up from the directory you run the command in to the repository's root. A refusal names that file.

`phax validate` checks the link, and when the link fails a check, it exits 2 with the reason. Each run below prints one of these refusals on stderr:

```text
$ phax validate
error: code.root "code": does not exist
  at: /home/ada/billing/phax.json
$ phax validate
error: code.root "code": not the top level of a git repository
  at: /home/ada/billing/phax.json
$ phax validate
error: code.root "code": not ignored by this repository — add /code/ to .gitignore
  at: /home/ada/billing/phax.json
$ phax validate
error: code.root "code": tracked by this repository although ignored — untrack it with git rm -r --cached code
  at: /home/ada/billing/phax.json
$ phax validate
error: "code" is accepted only in phax.json
  at: /home/ada/billing/phax.local.json
```

A project that declares no link behaves as before.

## Approving a plan

`phax artifact approve` records the code repository's HEAD as the plan's **code baseline**. It writes the baseline in the approval record and in the plan's frontmatter. The record, `docs/plans/approvals/<plan>.json`, gains a required `code` key after `baseline`:

```json
{
  "baseline": "bae802b24aed73802ec8d9292ed61df045b9c747",
  "code": { "root": "code", "baseline": "9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d" }
}
```

The frontmatter stamp shows the short commit beside the baseline:

```yaml
approved:
  date: 2026-11-20
  baseline: bae802b
  code: 9c8d7e6
```

Only a plan approval reads the configuration. It reads only the `code` key of that `phax.json`, with no overlay and none of the file's other keys, so an unrelated configuration problem does not block an approval. A spec approval reads no configuration at all. A plan approval refuses with exit 2 and writes nothing in three cases. The first is when the `phax.json` is not a JSON object. The second is when its `code` key does not decode. The third is when the link fails the checks that `phax validate` makes.

A project with no link records `"code": null` and writes no `approved.code`. The record's `root` is only informational, because verdicts use the link's root. phax records only the code repository's committed HEAD, not the uncommitted changes in the checkout.

Records written by an earlier release are read as `code: null`, and they are never rewritten.

## Staleness against the code

With a link, phax judges **ground** in the code repository. `ground-changed` lists the plan's footprint files that changed in `code/` since the code baseline. Changes elsewhere in the code do not count. `self-changed` and `spec-changed` are judged in the process repository, as before.

```text
$ phax plans status
=== Plan Staleness Report ===

docs/plans/2611190915-ledger-plan.md: STALE
  missing-record: the recorded code baseline 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b no longer exists in code/ — re-approve with "phax artifact approve docs/plans/2611190915-ledger-plan.md"
docs/plans/2611201030-billing-export-plan.md: STALE
  ground-changed: src/export/csv.ts changed in code/ since baseline 9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d
```

With `phax plans status --json`, the `ground-changed` evidence of a linked plan gains a `codeRoot` key beside `baseline` and `files`. `baseline` is then the code baseline, and `files` holds paths relative to the code root.

Three cases give `missing-record`, and in each of them the remedy is to re-approve the plan:

- `approved without a code baseline — the project now links code/`: the plan was approved before the link was declared, or its record says `code: null`.
- `the approval recorded code baseline <sha> but the project declares no code link`: the link was removed after the approval.
- `the recorded code baseline <sha> no longer exists in code/`: the code history was rewritten or the checkout replaced.

So when you declare a link, every plan approved before it becomes `missing-record`. Re-approve those plans once.

If the link itself is broken, `phax plans status` reports the reason as an error for each approved plan, and it exits 0:

```text
$ phax plans status
=== Plan Staleness Report ===

docs/plans/2611201030-billing-export-plan.md: ERROR — code.root "code": not ignored by this repository — add /code/ to .gitignore
```

## Running from the code repository

Run the plan from the code repository, and point at the plan in the process repository:

```bash
cd code
phax run --plan ../docs/plans/2611201030-billing-export-plan.md
```

phax finds the process repository from the plan's path, as the plan's own git top level. The plan must sit where plans live, in `docs/plans/`. phax reads the nearest `phax.json` as it walks up from the plan's directory to that top level, and of that file it reads only the `code` key. None of the process repository's commands, gates or providers applies, because the run uses the code repository's configuration.

When that `code.root` is exactly the repository you ran in, the run is gated as the process repository's artifact. It refuses a plan that is not approved, that has no approval record, or that is stale against the code. It refuses with exit 12 and gives the same reasons that a plan living with its code gets. `phax artifact approve` finds the plan only from the process repository, so the `help:` lines give that repository's path beside the command, and under `--json` the step's `argv` is `null`. A stale plan's refusal carries the evidence that `phax plans status` gives:

```text
$ phax run --plan ../docs/plans/2611201030-billing-export-plan.md
docs/plans/2611201030-billing-export-plan.md is stale (ground-changed: src/export/csv.ts changed in code/ since baseline 9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d)
help: Approve it, once the operator has read it and agrees. Run it from /home/ada/billing: `phax artifact approve docs/plans/2611201030-billing-export-plan.md --by operator`. A person must agree first.
help: Or approve it as a machine that was granted approvals, with `phax artifact approve docs/plans/2611201030-billing-export-plan.md --by machine:<grant>`: the grant. Run it from /home/ada/billing.
```

In the following cases the run is loose, exactly as it is without this feature, and with no warning:

- the plan is not under `docs/plans/` of its own repository;
- that repository has no `phax.json`;
- its `phax.json` has no `code` key, whatever else the file holds, even keys that would not decode;
- its `code.root` resolves to another repository than the one you ran in, or to nothing, whatever else the file holds.

In two cases the run refuses with exit 2, before anything is named:

- phax cannot tell whether the plan is linked. This happens when the `phax.json` is not JSON, is not a JSON object, or has a `code` key with no `root` string. The refusal says so:

  ```text
  phax run refused: cannot tell whether `docs/plans/2611201030-billing-export-plan.md` is linked to this repository
    /home/ada/billing/phax.json: not valid JSON (Expected property name or '}' in JSON at position 2 (line 1 column 3))
  ```

- The link names the repository you ran in, but it cannot be used. Its `code` key does not decode, or its root is not written canonically, or it fails a check of `phax validate`. That check fails when the root is not exactly that repository's top level, or when the process repository does not ignore it or still tracks it.

At review, phax completes nothing. Instead it prints the command to run in the process repository once the pull request is merged:

```text
The plan lives in the process repository: once merged, run there
  phax artifact complete docs/plans/2611201030-billing-export-plan.md
```

`phax resume` derives the link again from the recorded plan path.

## What the code repository receives

- **The pull request names neither plan nor spec.** Its footer keeps the phax line, the agents and the run, and it omits **Plan** and **Spec**. If phax cannot read the link at publish, the footer omits them too.
- **Commits name nothing outside the code repository.** Their trailers carry no path of a plan or a spec of the process repository.
- **Records, if the code repository's configuration sends them there.** They carry plan text, as the next section explains.

## Records

Records are written as they are for any run, by the code repository's `records` configuration, and the link changes nothing about them. Without a `records` key, no record is written. With `"destination": { "kind": "in-repo" }`, each phase's record is committed on the `phax/records/v1` branch of the code repository itself. With `"autoPush": true`, that branch is also pushed to the code repository's remote.

A phase's record carries the files of its phase folder. One of them is `prompt.md`, the prompt that phax gave the agent. It holds the plan's preamble and the phase's full text, with the source spec's path. The record also carries the phase handoff, the diff and the gate reports.

With `"transcript": true`, the record also carries the agent session's transcript, and the gate, setup and agent error logs. The transcript's first turn is that same prompt. With `"transcript": false`, the record carries none of those logs, whatever its shape. phax refuses to write transcripts to an in-repo destination of a repository that it sees is public. But it writes a record with `"transcript": false` there whatever the visibility, and that record still carries `prompt.md`.

So to keep the process private, send the records to the process repository. In the code repository's `phax.json`, set the destination to the process repository's remote:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "records": {
    "transcript": false,
    "destination": { "kind": "repo", "remote": "git@github.com:acme/billing-process.git" },
    "autoPush": true
  }
}
```

The `remote` must be an `https://`, `ssh://` or `git@host:path` URL. phax then commits the records in a local clone of that remote, on its `phax/records/v1` branch, and pushes them to the remote when `autoPush` is true. The code repository receives none of them.

## plans lint

When you run `phax plans lint` in the process repository, it checks the files that a plan creates and edits against `code/`, not against the process repository. When all of a plan's files exist in `code/`, it reports nothing for them. The plan below is Approved, so the lint then suggests running it:

```text
$ phax plans lint docs/plans/2611201030-billing-export-plan.md
docs/plans/2611201030-billing-export-plan.md: no findings

  • Run the approved plan.
    phax run --plan docs/plans/2611201030-billing-export-plan.md
```

A planned file that is missing from `code/` is an error, which lint finds in the code repository's tree:

```text
$ phax plans lint docs/plans/2611201030-billing-export-plan.md
docs/plans/2611201030-billing-export-plan.md: 1 error, 0 warnings
error    files        phase-01  `src/export/pdf.ts` is listed to edit but does not exist, and no earlier phase creates it
```

When the link is broken, lint refuses with exit 2 instead of reporting a finding.

## Limits

- The code root is inside the process repository. A sibling checkout is not supported, and neither are submodules or subtrees.
- phax moves no files between the two repositories.
- `phax run` runs in the repository that you invoke it in. Completing the plan stays a manual step in the process repository.
- The same code checked out elsewhere runs loose, without the gate. That includes a second clone, or a worktree outside the process repository.
- When a process repository moved or changed its link between a run's start and its publish, phax judges it as it stands at publish.
- Spec approvals carry no code baseline, because a spec has no footprint.
