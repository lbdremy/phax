Which command naturally follows each phax command. The answer is data, in `tests/fixtures/nextSteps/coverage.json`, and
this page explains how to read it. The spec `docs/specs/2612221348-next-steps-as-data.md` makes that file the oracle of
its acceptance test.

Asked by the operator on 2026-12-28, before approving the spec.

## What the file holds

It has one entry for each of the 65 commands that `phax --json-schema` lists on 0.52.0, under the command's own name.

- `answers` lists every way a successful answer can end, 196 in all, each with an `id` and the condition in `when`. An
  answer holds its steps in `next`. When `next` is empty, `because` says why nothing follows. When another command ends
  in the same state, `sameAs` names that command's answer instead of copying its steps.
- `suggestedByRefusals` names refusals that already lead to this command. It is not a full inventory of the refusals.
- `neverSuggested` is null when an answer or a refusal suggests the command. Otherwise it says why nothing does.

| | Commands |
| --- | --- |
| At least one answer suggests a step | 43 |
| No answer suggests anything, with the reason | 22 |
| Never suggested by another command, with the reason | 20 |

## Rules used to fill the file

- **State first.** A step is suggested only when the answer's own state calls for it. An answer that leaves nothing to
  do carries `[]`.
- **One owner per state.** Several commands can report the same state, such as a run in review. They suggest the same
  steps, built once. The inbox (`docs/specs/2612221352-inbox.md`) reuses them too.
- **`null` when a value is missing.** A name in braces, such as `{run}`, stands for a value. When the step's `missing`
  lists that name, phax does not know the value, so the step it answers has `argv` null and its `why` names the value.
- **Never a step that loses work.** No step carries `--force`.
- **A step says when a person must agree first.** Each step carries `approval`, which is `operator` or `none`. With
  `operator`, an agent asks the person before it runs the step. The marked steps are listed below.
- **Both variants when who decides changes the meaning.** `artifact approve`, `artifact reopen` and `artifact decide`
  each give two steps. The operator's comes first and is marked `operator`. The machine's is marked `none`, and its
  grant is missing. When the call itself was given `--by machine:<grant>`, the grant is filled in and the machine's step
  comes first.
- **The same steps in every format.** The text and `--json` give the same steps in the same order, with the same marks.

### The steps marked `operator`

| Step | Why a person decides |
| --- | --- |
| `artifact approve <path> --by operator` | it is recorded as the operator's own decision |
| `artifact decide <path>`, `artifact reopen <path> --by operator` | the questions and the approval are the operator's |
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

## Found on the way

- **No phax command pushes the records.** `phax records sync` only brings the remote's records in, and `phax records
  status` names a `git push`. The inbox spec suggests `phax records sync` for records not pushed, which would not move
  them. Either `sync` learns to push, or the inbox's step changes.
- **The inbox spec writes `--by operator` in its approval steps, with no mark.** An agent that runs such a step as is
  approves in the operator's name. The inbox reuses these steps, so it gets the mark and the second variant.
- **The spec's own examples write `phax run <plan>`.** A plan is given with `--plan`, and the bare operand is a run's
  short name. The examples should say `phax run --plan <plan>`.
