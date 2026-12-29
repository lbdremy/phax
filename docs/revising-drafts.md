# Revising a Draft

Use `phax artifact revise` when a Draft spec or plan needs a change that no open question asks for. It may be a requirement that the review found missing, a phase to split, or a constraint that arrived after the artifact was written. The command takes that change as an amendment written in prose. One headless writer session then returns the whole revised document, which phax checks and commits. The artifact stays Draft.

## When to revise

- **Revise** when the artifact was authored headlessly, so that its JSON sidecar sits beside the `.md`, and when it is Draft. The change must be a change request, which is something to carry into the document wherever it applies.
- **[Decide](arbitration.md)** when the artifact already holds an open question for the change. A verdict answers a question, and an amendment does not.
- **Re-author** (`phax artifact new … --headless`) when the change rethinks how the artifact is broken down. Revise makes a minimal edit and leaves the structure as it is.
- **Edit by hand** when the artifact was hand-authored. Such an artifact has no sidecar, so revise refuses it.

## The flow

Here is a sample amendment, `amendment.md`:

```
The identity store must also expose a purge operation for a user's records,
for the right-to-erasure requirement. Cover it in the store's phase and in
its acceptance tests; leave the other phases as they are.
```

Revise the plan, then read the report:

```bash
phax artifact revise docs/plans/2610271402-identity-store-plan.md --amendment amendment.md --by machine:plan-loop
```

```
revise plan identity-store — amendment from amendment.md — headless, resumed authoring session
model      claude-sonnet-5-5 / medium (authoring.plan) on claude-code
questions  1 new open: Q4 — Should purge be a soft or a hard delete?
--- body diff ---
@@ …
commit     3f9c2ab — docs(plans): revise identity-store
status     Draft — read the diff above; Q4 open
record     revision/2610271402-identity-store/01
  • Answer the open questions with the operator. A person must agree first.
    phax artifact decide docs/plans/2610271402-identity-store-plan.md
  • Or, once the operator has answered, record their answers with `phax artifact decide docs/plans/2610271402-identity-store-plan.md --verdicts <verdicts> --by operator`: the verdicts. A person must agree first.
```

Read the diff first. Then decide every question that is still open with `phax artifact decide`. The status line names those questions, with the new ones first, and the report ends with the next steps. Then approve the artifact:

```bash
phax artifact approve docs/plans/2610271402-identity-store-plan.md --by operator
```

`--amendment <file|->` reads the amendment from a file, or from stdin when you pass `-`. phax refuses an empty amendment or an unreadable file with exit 64 before anything runs. It also refuses `-` with exit 64 when stdin is a terminal.

## The writer session

One headless writer session returns the whole revised document. The session carries the amendment wherever it applies and leaves everything else as it is.

- It **resumes the kept authoring session** when that session ran on the writer's provider in this checkout. Otherwise it starts a **new session**. The report says which one it used, as `resumed-authoring` or `new`.
- A new session also gets the kept brief. Whether the session is new or resumed, its first turn carries phax's contract for the kind, which is the `phax-spec` or `phax-planning` skill, and then the doctrine in force. The doctrine is your `.phax/doctrine/spec.md` or `.phax/doctrine/plan.md` when the working tree holds one, and phax's default doctrine otherwise. A resumed session therefore hears these instructions again. It still remembers the doctrine that it was sent when it wrote the artifact, and that text differs when you changed the doctrine since. So phax tells the session that the doctrine it now receives replaces the earlier one, and the revision record names only the one it now receives. `--doctrine <file>` adds a file of the repository after the doctrine in force, for this revision only. phax refuses before any session a doctrine that is empty, not a regular file, reached through a symbolic link or unreadable, and a `--doctrine` file outside the repository, all with exit 12. [Make the doctrine yours](your-doctrine.md) covers the files.
- The model comes from `--model` and `--effort`. Without them, it comes from phax.json's `authoring.<kind>`, which carries the catalog default when phax.json sets none. phax routes the model to a provider the same way as for headless authoring. When the model has no equivalent on the selected provider, the session runs on the concrete model that routing chose, and the report names that model beside the one you asked for. The effort is `low`, `medium` or `high`.
- The writer runs **read-only** on whatever provider routing selects, Mistral Vibe included. No model is refused because of its provider.

## What phax checks

phax checks the answer before it writes anything:

- The document carries its kind's current `$schema`, and it decodes.
- Every existing question is unchanged and in its place. An arbitrated question keeps its verdict and its history, and every open question stays as it was.
- New open questions only come after the existing ones, and each one has an id that is new to the artifact.

When a check fails, phax asks once more and resumes the same session to do so. If the second answer fails too, the command exits 5 and nothing is written.

Existing questions are frozen. You decide a new open question later with `phax artifact decide`. When a writer inserts a new question between existing ones, phax refuses the answer and asks for a correction once, even though no existing question changed.

## What it writes

- The **frontmatter is kept byte for byte**.
- **No change, no commit.** When the revised body renders the same as the current one, phax writes nothing and exits 0. The report then says that the amendment changed nothing.
- Otherwise phax writes the `.md` and its sidecar, and for a plan it re-seeds the extraction cache. It then commits both files in **one commit, without asking**.
- The commit body holds the amendment word for word, followed by the trailers `Artifact`, `Revised-By` and `Revision-Id`. The `Revision-Id` is `<authoringId>/<NN>`.

## Who asked: `--by`

`--by operator` or `--by machine:<grant>` names who asked for the revision. Without the flag, phax assumes the operator when stdin is a terminal, so a call without a terminal needs `--by`. The revision makes a commit, so a committing git identity (`user.name`) is required in every case.

## `--json`

`--json` prints the report on stdout as one indented JSON object. Its fields are `artifact`, `status`, `session`, `provider`, `model`, `requestedModel`, `effort`, `newQuestions`, `openQuestions`, `diff`, `commit`, `revisionId`, `written` and `record`:

- `openQuestions` holds the ids of every question that is open after the revision.
- `commit` is `null` when nothing changed.
- `written` lists the files that the commit holds.
- `record` is the outcome of the revision record.

Progress and warnings go to stderr as note lines.

## Refusals before any session

These refusals exit 12 and write nothing:

| Refusal                                                | Remedy                                                                                                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The artifact is Approved or Stale                      | `phax artifact reopen <path>`, then revise                                                                                                                                                   |
| The sidecar is not yet migrated                        | `phax artifact migrate-documents`                                                                                                                                                            |
| The artifact is hand-authored                          | Edit it by hand                                                                                                                                                                              |
| The sidecar has diverged from the `.md`, or is invalid | Re-author it headless (remove the artifact and its sidecar, then `phax artifact new <kind> <slug> --headless --brief <file>`), or delete the sidecar to demote the artifact to hand-authored |
| Uncommitted changes on the artifact or its sidecar     | Commit or discard them                                                                                                                                                                       |
| An unusable `--by`                                     | `operator` or `machine:<grant>`                                                                                                                                                              |
| No committing git identity                             | Set `user.name`                                                                                                                                                                              |
| A model or effort it cannot use                        | Pass a catalog model, and `low`, `medium` or `high`                                                                                                                                          |

A bad amendment exits 64 instead, before anything runs. An amendment is bad when it cannot be read, when it is empty, or when you pass `-` and stdin is a terminal.

## Exit codes

| Code | When                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Revised and committed, or nothing changed                                                                                             |
| 1    | Run inside a phase worktree                                                                                                           |
| 5    | No document, not JSON, a wrong `$schema`, an answer the checks refuse after one retry, or a failed agent session; nothing written     |
| 8    | A provider rate or usage limit; nothing written                                                                                       |
| 12   | A refusal, a change to the artifact during the session (left in place), or a failed commit (files left written but uncommitted)       |
| 14   | The provider is unreachable; nothing written                                                                                          |
| 64   | An amendment that cannot be read or is empty, before anything runs                                                                    |

## The session folder

phax keeps the amendment, the prompts, the answer, the body diff and the transcripts under `revise/<authoringId>/<NN>/` in the state root.

## The revision record

When records are enabled, every writer session that ran leaves one revision record on `phax/records/v1`, whether it committed, changed nothing or failed. The record's key is `revision/<authoringId>/<NN>`. It holds the amendment, the prompts, the accepted document and the body diff. It also holds the transcripts, as your `records.transcript` setting asks, and the model, the effort and the usage. Its `doctrine` array names each doctrine source the writer followed, with the `sha256` of the text that phax sent. It never holds a session id.

`phax records explain <commit>` finds the record of a revise commit through the `Revision-Id` trailer, which sits in the last paragraph of the commit message. A line of the amendment that looks like a trailer never points to another record.
