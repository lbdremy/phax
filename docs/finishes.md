# Finishes

phax.json decides, for the whole project, what phax does once a run's last gate is green. It can run the compliance review, run the headless code review, and publish the run, and every run gets the same steps. A finish is a named set of changes to those three steps, which a single `phax run` or `phax do` call applies with `--finish <id>`. This page is for an operator or an orchestrating agent who wants small tasks to skip a costly review or not to publish, without changing what the project's runs do by default.

## The gate and the finish

A gate profile and a finish answer two different questions. The [gate profile](gate-profiles.md) says what must be green before a phase is committed. The finish says what phax does once the run's last gate is green. So a finish never touches the gate, and it never touches the protected paths, the security mode or the commands the agent may run either. Those come from the same sources whether a call names a finish or not.

The steps that run after the gate fall into two groups. The reconciliation of what was touched against what was planned, the phase handoff and the run's records cost no model call, so they run under every finish, exactly as they do without one. The compliance review, the code review and the publication are optional, and they are the only steps a finish can change.

A call without `--finish` applies the project settings unchanged, and it behaves exactly as it did before finishes existed. Neither command picks a finish by itself, and `phax do` has no default of its own.

## Name the finishes in phax.json

`finishes` maps a finish id to the settings that the finish changes. A finish can hold three keys, and it must hold at least one of them:

| Key                | Value                                    | Replaces, for one call            |
| ------------------ | ---------------------------------------- | --------------------------------- |
| `complianceReview` | `true` or `false`                        | `review.compliance.enabled`       |
| `codeReview`       | `true` or `false`                        | `review.code.enabled`             |
| `publish`          | `"none"`, `"push"` or `"pull-request"`   | how far `publish` goes            |

A key that the finish leaves out keeps the project's setting. In this phax.json, both reviews are on and `publish.auto` opens a pull request. The `light` finish turns the compliance review off and publishes nothing, and the `push-only` finish turns the code review off and pushes the branch without a pull request:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.54.0.json",
  "review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
  "publish": { "auto": true, "remote": "origin", "baseBranch": "main", "pushBranch": true, "createPullRequest": true },
  "finishes": {
    "light": { "complianceReview": false, "publish": "none" },
    "push-only": { "codeReview": false, "publish": "push" }
  }
}
```

The publication level says how far a run's publication goes. Under `none`, nothing leaves the machine. Under `push`, phax pushes the final branch and opens no pull request. Under `pull-request`, phax pushes the branch and opens a pull request. Each level keeps the project's remote, provider, base branch and title. When a finish does not set `publish`, the run publishes with the project's `publish` settings exactly as they are.

phax also derives a level from the project's own settings, so that the dry run and the record can name one. The project's level is `none` when `publish.auto` is off, or when `pushBranch` and `createPullRequest` are both off. It is `push` when `pushBranch` is on and `createPullRequest` is off, and `pull-request` when `publish.auto` is on with `createPullRequest`. A project with `pushBranch` off and `createPullRequest` on is therefore recorded as `pull-request`, even though such a run pushes nothing itself.

Only phax.json declares finishes, because a finish is a decision the project commits. When `phax.local.json` or `~/.phax/config.json` declares `finishes`, every command refuses the configuration with exit 2 and names the file. A finish that holds any other key, such as `security` or a gate key, is refused with exit 2 too, and so is a finish that holds no key at all:

```text
/work/acme/phax.local.json: "finishes" is accepted only in phax.json
finishes.light: "security" is not a finish setting; a finish sets only complianceReview, codeReview and publish
finishes.light sets nothing; a finish sets complianceReview, codeReview or publish
```

phax.json takes `finishes` only at the `phax-config` stamp 0.54.0. If your phax.json carries an older stamp, run `phax schema upgrade` before you add `finishes`, and commit the result. A phax.json with an older stamp that carries `finishes` is refused with exit 2, and the refusal names that command. See [Upgrading](upgrading.md#0540).

## Run a task under a finish

`--finish <id>` works the same way on `phax do` and on `phax run`. Start with a dry run, which resolves the finish and prints what the run would apply, and creates nothing:

```text
$ phax do --task task.json --finish light --by operator --dry-run
Would run: acme.export-invoices-as-csv (phax do, 1 phase, from a task file)
task: Export invoices as CSV from the billing page
gate standard: typecheck, test, lint (every phase) · check:full (terminal)
finish: light
  compliance review: off (finish light) · code review: on (phax.json review.code.enabled)
  publish: none (finish light)
files: create src/app/exportInvoices.ts, src/app/exportInvoices.test.ts · edit docs/export.md · optional src/app/index.ts (4 of 8 allowed, the default bound, as phax.json do.maxFiles is unset)
model: claude-sonnet-5-6 (routing catalog default) · effort: medium (routing catalog default)
security: secure (from phax.json security.profile)
provider priority: claude-code → codex-cli (from model-routing.json)
requester: operator (Ada Lovelace)
```

The two lines under `finish:` give each applied setting with its source. The source is `finish light` when the finish sets the value, even when it restates the project's own value. Otherwise, the source is the phax.json key that the value comes from. A call without `--finish` prints `finish: none`, and every value then comes from phax.json. `phax run --plan <plan> --finish light --dry-run` prints the same two lines under its `Finish:` line.

Then run the task without `--dry-run`. A run under a finish names it in its first lines, together with each step that the finish leaves out:

```text
$ phax do --task task.json --finish light --by operator
[phax] finish: light — skipping the compliance review, publishing nothing
```

A run without a finish prints no such line.

## Read what the finish left out

A step is left out by the finish when the project settings turn it on and the finish turns it off. In the example, the project runs the compliance review and opens a pull request, and `light` turns both off, so the compliance review and the pull request are left out. The code review still runs, because `light` does not set it.

When the run reaches review, its final report names the finish and the steps it left out:

```markdown
- **Finish**: light
- **Left out by the finish**: compliance review · pull request
```

The text that the run prints at review names them too, and its next steps include the command that runs each step by hand:

```text
In review: acme.export-invoices-as-csv (finish light)
  left out by the finish: compliance review · pull request

The run reached review — 1 phase(s) complete.

Next steps:
  • Publish a pull request for review. A person must agree first.
    phax publish-pr export-invoices-as-csv
  …
  • Run the compliance review, which the run's finish left out.
    phax review-compliance export-invoices-as-csv
```

A run that has no pull request already offers `phax publish-pr <run>`, so a publication that the finish left out adds no step of its own. A review that the finish left out adds `phax review-compliance <run>` or `phax review-code <run> --headless`. Under `--json`, the `review_open` outcome carries the same steps in `next`, and it carries the applied settings in `finish` (see [Machine answers](json-output.md#answers-on-stdout)).

A finish announces and offers only the steps that it left out. When the project settings turn a step off themselves, the finish does not announce that step at start or in the final report, and it does not offer it as a next step, even if the finish turns it off too. For a step that the project turns off, a run under a finish suggests what a run without one suggests.

When a run under a finish opens a pull request and the finish left a review out, the description says which review and how to run it. A pull request that you open later with `phax publish-pr` carries the same note, because that command reads the run's recorded finish:

```markdown
> Not reviewed: code review (finish `push-only` turned it off). Run `phax review-code export-invoices-as-csv --headless` to review it.
```

## Run a left-out step by hand

Every step that a finish leaves out can still be run once the run is in review. Run the commands that the next steps name:

```bash
phax review-compliance export-invoices-as-csv
phax review-code export-invoices-as-csv --headless
phax publish-pr export-invoices-as-csv
```

Once a review has run by hand, `phax resume <run>` no longer offers it, and a pull request that you open afterwards does not say that the review is missing. A review that you run by hand never updates an open pull request.

## Findings on a pull request that a finish opened

`phax finding fix`, `dismiss` and `defer` decide whether to update the run's pull request from the project's `publish.auto`, and not from the run's finish. So a finish changes nothing for a project with `publish.auto` on. On a project with `publish.auto` off, a pull request that a finish opened is treated like one that you opened by hand with `phax publish-pr`. These commands then record the fate of each finding but do not update that pull request, so post the comments yourself:

```bash
phax finding post export-invoices-as-csv F2 F3
```

[Review findings](findings.md#fate-records) describes `phax finding post`.

## A finish that phax.json does not define

`--finish` with an id that `finishes` does not define is refused with exit 2, with or without `--dry-run`. The refusal names the id and the finishes that are defined, and it comes before any run folder, branch or worktree exists:

```text
$ phax do --task task.json --finish tiny --by operator
phax do refused: finish "tiny" is not defined in phax.json (defined: light, push-only)
  no worktree was created
$? = 2
```

Add the finish to phax.json, or name one of the finishes that are defined.

## Resume keeps the recorded finish

A run records its finish when it starts, and `phax resume` applies that recorded finish. Resume takes no `--finish`, and a plain resume never reads the finish from phax.json again. When the run was started under a finish, resume says so:

```text
$ phax resume export-invoices-as-csv --yes
finish: light (recorded at start)
```

`phax resume <run> --yes --reload-config` reloads phax.json from the main checkout, as for any run (see [Resume keeps the configuration](gate-profiles.md#resume-keeps-the-configuration)). It then applies the recorded finish again over the reloaded settings, so a change to the finish's keys or to the project settings takes effect, and the record is rewritten. Because those settings may differ from the ones the run started with, the resume prints each of them, and `--dry-run` prints them too without resuming:

```text
$ phax resume export-invoices-as-csv --dry-run --reload-config
finish: light (as the reloaded phax.json defines it)
  compliance review: off (finish light) · code review: on (phax.json review.code.enabled)
  publish: none (finish light)
```

When the reloaded phax.json no longer defines the recorded finish, the reload is refused with exit 2, and the run's configuration snapshot stays as it was:

```text
the run was started under finish "light", which the reloaded phax.json no longer defines (defined: push-only)
  the run's configuration snapshot is unchanged
help: restore finish "light" in `phax.json`, or run `phax resume export-invoices-as-csv --yes` to resume with the run's snapshot
```

## Where the finish is recorded

The run's `run-status.json` holds the applied finish in its `finish` field. That field holds the finish id, or `null` for a run without `--finish`, and each of the three settings with its value and its source. It also holds the steps that the finish left out, in `leftOut`:

```json
"finish": {
  "id": "light",
  "complianceReview": { "value": false, "source": "finish" },
  "codeReview": { "value": true, "source": "project" },
  "publish": { "value": "none", "source": "finish" },
  "leftOut": ["compliance-review", "pull-request"]
}
```

The final report, the next steps, the pull request description, `phax publish-pr` and `phax resume` read this record, and none of them compares phax.json with the finish again. Each phase record also holds the finish id. `phax records explain` prints it on a `finish` line below the gate profile's `profile` line, and it prints `none` for a run without a finish and `(not recorded)` for a record that an earlier release wrote. Its `--json` answer holds the same value in `finish`.
