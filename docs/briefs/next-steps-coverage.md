Which command naturally follows each phax command. The spec `docs/specs/2612221348-next-steps-as-data.md` gives next
steps to every refusal, but only to six answers. This page walks through all 65 commands of the CLI reference, as
`phax --json-schema` lists them on 0.52.0, and says for each one what its answer should suggest.

Asked by the operator on 2026-12-28, before approving the spec.

## Summary

| | Commands |
| --- | --- |
| Already in the spec | 6 |
| To add: something naturally follows | 34 |
| Nothing follows, with the reason | 25 |

A refusal is not counted here, because the spec already covers every refusal of every command.

## Rules used to fill the tables

- **State first.** A step is suggested only when the answer's own state calls for it. An answer that leaves nothing to
  do carries `[]`.
- **One owner per state.** Several commands can report the same state, such as a run in review. They suggest the same
  steps, built once. The inbox (`docs/specs/2612221352-inbox.md`) reuses them too.
- **`null` when a value is missing.** `<…>` below marks a value that phax does not know. That step has `argv` null, and
  its `why` names the value.
- **Never a step that loses work.** No step carries `--force`.
- **A step says when a person must agree first.** Each step carries `approval`, which is `operator` or `none`. With
  `operator`, an agent asks the person before it runs the step. The marked steps are listed below.
- **Both variants when who decides changes the meaning.** An approval by the operator and an approval by a machine are
  two different acts, so `artifact approve` always gives two steps. The first is `--by operator`, marked `operator`.
  The second is `--by machine:<grant>`, marked `none`, with `argv` null because phax does not know the grant. When the
  call itself was given `--by machine:<grant>`, that variant is filled in and comes first.
- **The same steps in every format.** The text and `--json` give the same steps in the same order, with the same marks.

### The steps marked `operator`

| Step | Why a person decides |
| --- | --- |
| `artifact approve <path> --by operator` | it is recorded as the operator's own decision |
| `finding dismiss`, `finding defer` | phax already refuses a machine for both |
| `publish-pr <run>` | it makes the work visible to others |
| `resume <run> --yes` that closes a review stop | the stop exists for a person to review |
| `resume <run> --yes --skip-acceptance` | it sets aside a test that judges the code |
| `reset-phase <run> <phase> --yes` | it discards the work of a phase |
| `prune <runs> --yes` | it deletes runs for good |
| `agent setup providers --yes` | it rewrites the person's own configuration |

Every other step is marked `none`, `run --plan <path>` of an approved plan and a plain `resume` included, as `q-whom`
of the inbox spec decided. The mark tells an honest agent when to ask. It is not a lock, because phax cannot check
that the person agreed.

## Specs and plans

| Command | When | Suggests | |
| --- | --- | --- | --- |
| `artifact new spec` | open questions | `artifact decide <path>` | add |
| | no open question | `artifact approve <path>`, once it is written and read | |
| `artifact new plan` | open questions | `artifact decide <path>` | add |
| | no open question | `plans lint <path>`, then `artifact approve <path>` | |
| `artifact revise` | as for `artifact new`, by kind and open questions | the same steps | add |
| `artifact decide` | questions left open | `artifact decide <path>` | in the spec, to widen |
| | none left | `artifact approve <path>` | |
| `artifact approve` | a spec | `artifact new plan`, null: the plan's brief, and whether it is the spec's last | add |
| | a plan | `run --plan <path>`, or `plans estimate <path>` first | |
| `artifact reopen` | headless artifact | `artifact revise <path>`, null: the amendment | add |
| | always | `artifact approve <path>`, once it is revised | |
| `artifact stale` | always | `artifact reopen <path>` to revise it, or `artifact approve <path>` if it still holds | add |
| `artifact status` | by status | what the command that reached that status suggests | add |
| `artifact migrate-documents` | an approval no longer matches | `artifact approve <path>`, one per artifact | add |
| `plans lint` | no error, Draft | `artifact approve <path>` | add |
| | no error, Approved | `run --plan <path>` | |
| | errors, headless plan | `artifact revise <path>`, null: the amendment | |
| `plans status` | a stale plan | `adjust-plan <path>`, null: the landed run; or `artifact approve <path>` if it still holds | add |
| `plans estimate` | fits or risky, Approved | `run --plan <path>` | add |
| | wait | nothing: the `why` of waiting is the verdict | |
| `artifact abandon` | | the artifact is finished | none |
| `artifact complete` | | the artifact is finished | none |
| `artifact schema` | | prints a schema | none |
| `artifact migrate-approvals` | | done once, nothing follows | none |
| `plans overlap` | | informs a choice of order that is the caller's | none |
| `plans overview` | | a view of the plan, whose state `artifact status` owns | none |

## Runs

| Command | When | Suggests | |
| --- | --- | --- | --- |
| `run` | paused, stopped, in review | the outcome's steps | in the spec |
| `do` | same outcomes | the same steps | in the spec |
| `resume` | same outcomes | the same steps | in the spec |
| `run`, `do`, `resume` with `--dry-run` | the preview is good | the same call without `--dry-run` | to add |
| `reset-phase` | a preview | `reset-phase <run> <phase> --yes` | add |
| | reset | `resume <run> --yes` | |
| `session-info` | by run state | what the command that reached that state suggests | add |
| `unlock` | a lock was removed | `session-info <run>` | add |
| `enter-phase` | the session ends, at a stop or on a paused run | `resume <run> --yes` | add |
| `archive` | archived | `prune <run> --dry-run` | add |
| `prune` | a dry run that would delete | `prune <runs> --yes`, never `--force` | add |
| `ls` | | what waits across runs is the inbox's job | none |
| `enter` | | phax does not know what was done in the session | none |
| `shell` | | same reason | none |
| `open` | | opens an editor | none |
| `path` | | prints a path for a script | none |
| `cost backfill` | | upkeep, nothing follows | none |

## Review

| Command | When | Suggests | |
| --- | --- | --- | --- |
| `review-code` | findings | `finding fix <run> <id>`, null: the paths, one per finding | in the spec |
| `review-compliance` | findings | `finding list <run>` | add |
| `finding list` | open code review findings | the same finding steps as `review-code` | add |
| | open compliance findings | one step for all, null: fix, dismiss or defer | |
| | a fix not found or ambiguous | `finding fix <run> <id> --commit`, null: the commit | |
| `finding fix` | a commit that a rebase could lose | `finding fix <run> <id> --commit`, null: the new commit | in the spec, to widen |
| | code review findings still open | `finding list <run>` | |
| | none open, no pull request | `publish-pr <run>` | |
| `finding dismiss` | as the last two lines of `finding fix` | the same steps | add |
| `finding defer` | as the last two lines of `finding fix` | the same steps | add |
| `publish-pr` | code review findings still open | `finding list <run>` | add |
| | always | `archive <run>`, once the pull request is merged | |
| `adjust-plan` | the session ends | `plans lint <plan>`, then `artifact approve <plan>` | add |
| `finding post` | | the comments are posted | none |
| `review-handoff` | | rewrites a file | none |

## Inside a phase

These commands are for the agent that runs a phase, so a good next step here saves a fix round.

| Command | When | Suggests | |
| --- | --- | --- | --- |
| `handoff deviations` | deviations without a justification | `handoff justify <paths>`, null: the reason | add |
| `handoff justify` | some remain | `handoff justify <paths>`, null: the reason | add |
| | none remain | `handoff check` | |
| `handoff add` | always | `handoff check` | add |
| `handoff check` | uncovered deviations | `handoff justify <paths>`, null: the reason | add |
| `brief` | | the report says what to follow | none |
| `architecture` | | the report says what to follow | none |

## Setup and records

| Command | When | Suggests | |
| --- | --- | --- | --- |
| `init` | created | `validate` | add |
| `schema upgrade` | upgraded | `validate` | add |
| `agent probe` | enabled providers differ from the ones installed | `agent setup providers --dry-run` | add |
| `agent setup providers` | a preview with changes | `agent setup providers --yes` | add |
| `records init` | the sync was refused | `records sync`, once its cause is fixed | add |
| `records sync` | records not pushed | null: no phax command pushes them | add |
| `records status` | no local copy of the records branch | `records sync` | add |
| | split from the remote | `records sync --replay` | |
| | records not pushed | null: no phax command pushes them | |
| `validate` | | the configuration is valid | none |
| `skills install` | | the skills are there | none |
| `security status` | | informs | none |
| `agent models` | | informs | none |
| `agent resolve` | | informs | none |
| `records list` | | informs | none |
| `records explain` | | informs | none |
| `report` | | the issue is open | none |
| `completions` | | prints a script | none |

## Keeping it covered

The tables go stale with the next command unless something checks them. In the contracts that `phax --json-schema`
prints, every command would either carry `next` in its answer or be named in a short list of the commands that suggest
nothing, each with its reason. A test reads all the commands and fails when one is in neither place, or in both. It
also checks that every suggested command exists and accepts the options given, so a renamed option cannot leave a dead
suggestion behind.

## Found on the way

- **No phax command pushes the records.** `phax records sync` only brings the remote's records in, and `phax records
  status` names a `git push`. The inbox spec suggests `phax records sync` for records not pushed, which would not move
  them. Either `sync` learns to push, or the inbox's step changes.
- **The inbox spec writes `--by operator` in its approval steps, with no mark.** An agent that runs such a step as is
  approves in the operator's name. The inbox reuses these steps, so it gets the mark and the second variant.
- **The spec's own examples write `phax run <plan>`.** A plan is given with `--plan`, and the bare operand is a run's
  short name. The examples should say `phax run --plan <plan>`.
