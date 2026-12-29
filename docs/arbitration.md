# Deciding open questions

A spec or a plan can carry questions that it could not settle, and `phax artifact decide` is how you answer them. It works in one of two modes. In interactive mode, which is the default, you decide in a Claude Code session under a written doctrine. In verdicts mode (`--verdicts`), you hand phax the decisions you already made in a file, and a headless writer records them. In both modes, phax checks and commits what comes out. Approval waits until no question is open.

## The flow

```bash
phax artifact new spec plan-prune --headless --brief brief.md
phax artifact status docs/specs/2609251400-plan-prune.md
#   Questions:         3 — open 3 (Q1, Q2, Q3) · arbitrated 0 (0 lifted)
#     • Answer the open questions with the operator. A person must agree first.
#       phax artifact decide docs/specs/2609251400-plan-prune.md
phax artifact decide docs/specs/2609251400-plan-prune.md          # framing F1–F5, then decide; accept the body diff
phax artifact approve docs/specs/2609251400-plan-prune.md --by operator
phax artifact reopen docs/specs/2609251400-plan-prune.md --by operator     # back to Draft to reconsider
phax artifact decide docs/specs/2609251400-plan-prune.md --question Q1     # re-arbitrate one question; the old verdict stays in its history
```

Interactive decide needs a terminal, and both modes need a Draft artifact. Decide runs on the main checkout. It never runs inside a phase worktree or inside a run, because a run stays autonomous and human input goes to the review notes.

## What happens in the session (interactive mode)

The agent leads the session, and you decide. phax prints which session it opened and the model:

```
decide spec plan-prune — framing F1–F5, then Q1, Q2, Q3 — interactive, resumed authoring session
```

phax resumes the artifact's headless authoring session when it kept that session's id, and starts a new session otherwise. So an artifact written by hand, or one whose local state is gone, always starts a new session.

**Framing first.** Before any question, the agent raises five framing questions and lets you correct the framing:

- `F1` — who consumes this, and what exactly does it read?
- `F2` — what persists, and how is it read in a year?
- `F3` — how is a thing identified without its location?
- `F4` — what can be removed?
- `F5` — does the cited doctrine still say what the operator intends?

**Then each question.** For each open question, the agent lays out its options, each with the loss that it abandons, and gives its recommendation. It then gathers what your verdict needs:

- the option you chose, and why;
- the strongest case for each option you abandoned;
- the doctrine principles you cite;
- how reversible the choice is;
- on a plan, the phase that the question belongs to.

When your verdict departs from the recommendation, the agent proposes the revisions to the body that the verdict implies, in the requirements, the surface, the acceptance criteria and the planning note.

When you are done, exit the session. phax then resumes it headless and asks for the revised document.

## What phax checks, and what it writes

phax does not trust the answer. Before it writes anything, it checks deterministically that:

- the answer names its format and current shape in `$schema`;
- only the questions presented moved, and every other question is as it was;
- each verdict names one of the question's options as chosen, or the reserved `other`, and names exactly the other listed options as abandoned;
- every principle cited is one that the doctrine defines;
- a verdict that departs from the recommendation names the body sections it revised, and when no verdict departs, nothing outside the questions changed.

phax itself sets on each verdict who decided and when. The person is the committer identity that git resolves, from `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL`, or else from `git config user.name` and `user.email`. The time comes from the clock. So a session cannot attribute a verdict to anyone else. A refused answer gets one corrective resume. When the answer is refused a second time, the command exits 5 and nothing is written.

phax then prints the body diff and one line for each question presented. It asks `accept the body diff?`, and the default is no:

```
Q1 arbitrated keep-10 — departs: revises requirements, acceptance criteria
Q2 arbitrated store (recommended)
Q3 open (not decided this session)
```

When you decline, phax writes nothing and exits 0. When you accept, phax writes the artifact and its sidecar, if it has one, because a hand-authored artifact has none. It commits exactly those paths in one commit, with a `Decision-Id:` trailer. If you or anything else changed the artifact while the session ran, phax writes nothing, leaves your change in place and exits 12.

A hand-authored artifact is decided in place. phax moves each decided block to the arbitrated section with its `Decision:` block, and adds to the decision log. It changes no other line outside the edits that you accepted. The question sections of a hand-authored artifact must follow the §9 format. Decide refuses one that does not, and names the first line that departs from it.

## Deciding from a verdicts file

A Draft that needs a change that no open question asks for is revised with `phax artifact revise`, not decided. See [Revising a Draft](revising-drafts.md).

Verdicts mode is for a person who already knows their verdicts, or for the agent or loop that applies them for that person. The file holds the decisions, so phax needs no interactive session. A verdicts file looks like this:

```json
{
  "$schema": "https://docs.phax.run/schemas/decide-verdicts/0.28.0.json",
  "artifact": "docs/specs/2609251400-plan-prune.md",
  "verdicts": [
    { "question": "Q1", "chosen": "keep-10", "note": "Ten is what the nightly job keeps today." },
    { "question": "Q2", "chosen": "store", "note": null },
    { "question": "Q3", "chosen": "other", "note": "Prune on size, not on count." }
  ]
}
```

Decide the artifact from the file, read the report, then approve:

```bash
phax artifact decide docs/specs/2609251400-plan-prune.md --verdicts verdicts.json --by operator
phax artifact approve docs/specs/2609251400-plan-prune.md --by operator
```

`--verdicts -` reads the file from a pipe on stdin. When stdin is a terminal, it is refused, so pipe the file or pass its path. `phax artifact schema verdicts` prints the file's JSON Schema.

**What the file holds.** `$schema` names the `decide-verdicts` format of the release that you run. A file with no `$schema`, or one stamped for another release, is refused, and phax names the URL that it reads.

`artifact` is the repo-relative path of the artifact. phax compares it with the path you gave, and it never reads the artifact from it. So an absolute path, or one that leaves the repository, names another artifact and is refused.

`verdicts` is a list of `{ question, chosen, note }` that is not empty and holds at most one entry per question. Every key is required, and an unknown key is refused. A question that the file does not name stays open. An arbitrated question that the file names is re-arbitrated, and its old verdict goes to its history, even when the new choice is the same.

**`chosen` and `other`.** `chosen` is one of the question's option ids, or the reserved id `other`. Every question has `other` implicitly, and it means none of the listed options. No option carries the id `other`, and no recommendation names it. A verdict that chooses `other` abandons every listed option.

**The note.** `note` is your reason, as a string that is not empty, or `null`. A verdict that departs from the question's recommendation, `other` included, must carry a note, because the writer revises the body from it. So a departing verdict with `note: null` is refused. A verdict that follows the recommendation may have no note, and its `why` is then the question's rationale. When a question's rationale is empty, nothing can stand in for the note, so a verdict on that question needs one. A verdict that follows the recommendation revises nothing. To ask for a change to the body, choose `other` and describe the change.

**Restoring the recommendation.** Sometimes a question's current verdict departed from its recommendation, and a new verdict chooses the recommendation. The new verdict then restores the recommendation, and the writer undoes what the departure did. If the replaced verdict named the body sections it revised, the restoring verdict names the sections it restores, so its `revised` is not empty. If the replaced verdict revised nothing, the restoring verdict revises nothing too, so its `revised` is `[]`. A hand-authored Decision block and a lifted verdict record no revised sections, so a verdict that restores one of them may revise the body or not. A restoring verdict follows the recommendation, so its note may be null.

**Who decided.** `--by operator` names you as git commits. A machine cannot give verdicts, so `--by machine:<grant>`, or any value other than `operator`, is refused. The refusal says that a verdict always comes from the operator, and its help line reads "pass `--by operator`". Without `--by`, decide takes you from the terminal. When there is no terminal and no `--by`, the call is refused.

**The writer.** One headless session writes the verdicts into the revised document, under the same doctrine as interactive mode. For each verdict, it writes the strongest case for each abandoned option, the principles that the verdict cites and its reversibility, and on a plan, the phase. For a departing verdict, it also revises the requirements, the surface and the acceptance criteria that the choice implies, and names them in `revised`. It never adds an option.

The writer's default model is `claude-sonnet-5-6` at `medium`, and `--model` and `--effort` override it. The model is routed the same way as for headless authoring, so the session runs on the provider that routing selects, not only on Claude Code. The session is read-only like the others, on Mistral Vibe too. When the model has no equivalent on that provider, the session runs on the concrete model that routing chose, and the report names it beside the model you asked for. An effort outside `low`, `medium` and `high` is refused before any session.

**The session.** The writer resumes the artifact's kept authoring session when that session ran on the same provider as the writer, in this checkout. Otherwise it starts a new session. The report's first line says which one it used.

**What phax checks.** Before any session, phax refuses a bad file. A file is bad when:

- it cannot be read, or it is not JSON;
- its `$schema` is missing or wrong;
- it breaks the format in any other way, which phax names by its path, such as `verdicts[0].note`;
- it names another artifact;
- it names an unknown question, in which case phax lists the artifact's ids;
- it names a question twice;
- a chosen id is neither listed nor `other`;
- a departing verdict has no note;
- a verdict has no note on a question whose rationale is empty.

After the session, phax checks the writer's answer against the file, deterministically:

- Every question keeps its options. phax checks this first, and refuses an answer that breaks it by naming the question and its options.
- The set of questions is unchanged, and every question that the file does not name is as it was.
- Each named question is arbitrated with your `chosen`, with exactly the other listed options abandoned.
- Each question keeps its id, its question, its options, its recommendation and its rationale.
- A re-arbitrated question keeps its earlier verdicts in its history.
- Every principle cited is one that the doctrine defines.
- A departing verdict names the body sections it revised. A restoring verdict names the sections it restores when the verdict it replaces revised some, and names none when that verdict revised none. Any other following verdict names none. When no verdict names a revised section, nothing outside the questions changed.

A refused answer gets one corrective resume. When the answer is refused a second time, the command exits 5 and nothing is written.

**`why`, `by` and `at`.** phax sets these itself, never the writer. `why` is your note word for word, or the question's rationale when the note is null. `by` is the operator, and `at` comes from the clock.

**The report.** phax writes and commits without asking. It then prints what to read before you approve:

- a header that names the session;
- the model line;
- one line per verdict, in the artifact's order, with the choice, whether it follows the recommendation or departs from it, and which sections it revised, then its `why`;
- the questions left open;
- the body diff;
- the commit and the status.

```
decide spec plan-prune — verdicts from verdicts.json: Q1, Q2, Q3 — headless, resumed authoring session
model      claude-sonnet-5-6 / medium (built-in default) on claude-code
Q1 keep-10 departs from keep-5 — revised: requirements, acceptance criteria
   why: Ten is what the nightly job keeps today.
Q2 store (recommended)
   why: Storing is cheaper to undo than recomputing.
Q3 other departs from by-count — revised: requirements
   why: Prune on size, not on count.
…
commit     3f9a1c2 — docs(specs): decide plan-prune Q1, Q2, Q3
status     Draft — read the verdicts and the diff above, then `phax artifact approve docs/specs/2609251400-plan-prune.md --by operator`
```

`--json` prints the same report on stdout as one JSON object. Its fields are `artifact`, `status`, `session`, `provider`, `model`, `requestedModel`, `effort`, `verdicts`, `open`, `diff`, `commit` and `decisionId`. `model` is the concrete model that the writer ran. Each entry of `verdicts` has `question`, `chosen`, `recommendation`, `departs`, `why`, `revised` and `by`, and `commit` has `hash` and `subject`. Progress, warnings and record lines go to stderr.

**The artifact stays Draft.** Nothing approves it. The writer revised the body, so read the verdicts and the diff before you run `phax artifact approve`.

**The commit.** The subject is the same as the interactive one, `docs(specs|plans): decide <slug> <ids>`, with the ids joined by `, `. The body says that the verdicts were transcribed in a headless session, and gives the model, the effort and the provider. The trailers are `Artifact`, `Decided-By: operator (<name>)`, `Decided-Via: verdicts` and `Decision-Id`. An interactive decide commit has no `Decided-Via`.

**Undoing a decision.** If you approved, run `phax artifact reopen <path> --by operator`, then decide again, either from a corrected file or interactively. A re-arbitrated question keeps the earlier verdict in its history.

**Where it refuses.** Verdicts mode refuses in the same places as interactive mode, with nothing written and exit 12, except for the terminal and the Claude Code model. Its own refusals come before any session:

- `--question` with `--verdicts`;
- `--json` or `--by` without `--verdicts`;
- `--verdicts -` with a terminal on stdin;
- a file that cannot be read or parsed;
- a file that does not bind to the artifact;
- a `--by` other than `operator`;
- no `--by` and no terminal;
- an effort outside `low`, `medium` and `high`.

## Re-arbitrating a question

`--question <id>` presents that question alone, whether it is open or already arbitrated. A new verdict on an arbitrated question keeps the previous verdict in its history. To reconsider an Approved artifact, reopen it first:

```bash
phax artifact reopen docs/specs/2609251400-plan-prune.md --by operator
phax artifact decide docs/specs/2609251400-plan-prune.md --question Q1
```

An unknown id exits 12 and lists the ids that the artifact has. A re-arbitration session cannot also decide the other open questions, so deciding them takes a second decide.

## The approval lock

`phax artifact approve` refuses while a question is open, whether the artifact is headless or hand-authored, and it names the ids:

```
Approval refused: docs/specs/2609251400-plan-prune.md has open questions — Q2, Q3. Answer them with `phax artifact decide docs/specs/2609251400-plan-prune.md`.
```

Approve also refuses a hand-authored section 9 that does not parse, and names its first line that departs from the format. It refuses a section 9 that lists an option, or a recommendation, with the reserved id `other` as well. A `Decision: other — …` line is accepted. An artifact with no question section is approved as before. While a question is open, `phax artifact status` points at decide, and it lists `Approved (once no question is open)` among the legal transitions.

## Who approved

An approval record names its approver:

- `--by operator` is a human at a terminal, named as git commits.
- `--by machine:<grant>` is a loop or a script that acts under a grant.
- A record written before phax named approvers reads as `unattributed`.

A verdict decided in a session or from a verdicts file is attributed to the operator who committed it. A verdict that `phax artifact migrate-documents` lifted from an older artifact stays `lifted` and unattributed. `phax artifact status` names the approver.

## The doctrine

Every decide session follows two texts that phax chooses by the artifact's kind. The first is phax's contract, which says what a question and its verdict hold and what phax checks, and it applies over everything after it. The second is the doctrine, which says how to decide. The doctrine is your project's file when the working tree holds one, and phax's default doctrine otherwise:

| Artifact | Contract           | Your doctrine                   | Default doctrine            |
| -------- | ------------------ | ------------------------------- | --------------------------- |
| spec     | `phax-decide-spec` | `.phax/doctrine/decide-spec.md` | `phax-decide-spec-doctrine` |
| plan     | `phax-decide-plan` | `.phax/doctrine/decide-plan.md` | `phax-decide-plan-doctrine` |

A file of yours replaces the default doctrine whole. To add rules for one session without replacing the doctrine in force, pass `--doctrine <file>`, and phax appends the file after it under its own heading. That file must be inside the repository. `phax skills install` installs the contract skills and the default doctrine skills together with `phax-decide-review`, the doctrine for turning a code review's findings into a plan, and it never writes a doctrine of yours. A copy of a skill under `.claude/skills/` is no longer read, and [Upgrading phax](upgrading.md) says how to move one. [Make the doctrine yours](your-doctrine.md) covers the doctrine files in full.

A verdict may cite only the ids that open a list item in the doctrines the session was sent, such as `` - `S1` **Adopt the recommendation** ``, so a doctrine that defines no id lets a verdict cite none. An id is a letter followed by letters and digits, so phax does not read `` `no-shim` `` as one. Before any session starts, phax refuses a doctrine or a `--doctrine` file that is empty, is not a regular file, has a symbolic link on its path or cannot be read. It also refuses a `--doctrine` file that is outside the repository, that defines no id, or that redefines an id the doctrine in force defines. The decision record lists each doctrine the session followed, as a `default`, `project` or `file` source with the `sha256` of its text.

## Models

Interactive decide runs on Claude Code only, whatever your project's provider priority. Its default is `claude-opus-5-6` at `high`, and `--model` and `--effort` override it. A model outside the Claude Code catalog exits 12 before any session.

Verdicts mode is routed. Its default is `claude-sonnet-5-6` at `medium`, and the session runs on the provider that routing selects. When the model has no equivalent there, the writer runs on the concrete model that routing chose. The report's model line and the `model` field of `--json` name that model, beside `requested <model>` and `requestedModel`.

## The decision record

When records are enabled, every decide session that started leaves a record on `phax/records/v1`, whether it committed, was declined, arbitrated nothing or failed. A run in verdicts mode leaves one too, with `mode: verdicts` and an outcome of committed or failed. That record holds `verdicts.json`, which is your file exactly as given, the writer's prompt and answer, the accepted document and the body diff. It has no handback prompt, because the writer answers in its first turn. It names both `model`, which is the concrete model that the writer ran, and `requestedModel`.

A record holds the prompt, the doctrine sources with their fingerprints, the questions presented, the accepted document and the body diff. It also holds the transcript, as your `records.transcript` setting asks, and the model, the effort and the usage. It never holds a session id. `phax records explain <commit>` finds the record of a decide commit through the `Decision-Id` trailer.

## Exit codes

| Code | When                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------- |
| 0    | Decided and committed, a declined diff, nothing decided, or no open question                                  |
| 1    | Run inside a phase worktree                                                                                   |
| 5    | No document, not JSON, a wrong `$schema`, or a document the checks refuse, after one retry; nothing written |
| 8    | A provider rate or usage limit; nothing written                                                               |
| 12   | An artifact or verdicts-mode refusal, a change during the session, or a failed commit                         |

The refusals before the session starts are exit 12:

- an artifact that is not Draft, where an Approved one names `phax artifact reopen`;
- a sidecar that has diverged, or one that `phax artifact migrate-documents` has not lifted;
- uncommitted changes on the artifact;
- an unknown `--question`;
- a bad doctrine file;
- no committing git identity.

Interactive mode also refuses when there is no terminal, and a model outside Claude Code. The refusals of verdicts mode alone are listed under [Deciding from a verdicts file](#deciding-from-a-verdicts-file).
