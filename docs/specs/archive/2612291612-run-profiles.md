---
status: Completed
date: 2026-12-29
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-29
  baseline: c338001
---
# Finishes: named overrides for what follows a green gate

## 1. Context

phax.json decides, for the whole project, what happens once a run's last gate is green. Three model-free steps always follow: the reconciliation of what was touched against what was stated, the phase handoff, and the run's records. Then three optional steps follow, in this order: the compliance review (`review.compliance.enabled`), the headless code review (`review.code.enabled`) and the publication (`publish.auto`, which pushes the final branch when `publish.pushBranch` is on and opens a pull request when `publish.createPullRequest` is on). phax.local.json and ~/.phax/config.json can override `publish.pushBranch` and `publish.createPullRequest`. Each optional step can also be run by hand afterwards: `phax review-compliance <run>`, `phax review-code <run> --headless` and `phax publish-pr <run>`.

`phax run` and `phax do` both read these settings, and nothing in a call can change them. For the checks of the gate, phax already has named variants: `gateProfiles` maps an id to a set of steps, a plan or a do-task names one, an undefined id is refused with exit 2 before any worktree exists, the dry run names the profile, and a resumed run keeps the profile and the configuration snapshot it started with unless `--reload-config` is given.

Ground read:

- `src/schemas/phaxConfigFormat.ts` — publish is { auto (required), remote, provider, pushBranch, createPullRequest, baseBranch, title }; review.compliance is { enabled (required), model, effort }; review.code is { enabled (false when absent), model, effort }; gateProfiles is a top-level map.
- `src/app/executePlan.ts` — At the end of a run, in order: the compliance review when complianceReview.enabled, the headless code review when codeReview.enabled, then auto-publish when publish.auto and the handoff was not refused. Each review is non-fatal and names its rerun command on failure.
- `src/app/publishRun.ts` — Publishing pushes the final branch only when publish.pushBranch, and stops after the push (prStatus not_attempted) when publish.createPullRequest is off.
- `src/domain/config/mergeLayers.ts` — publish.pushBranch and publish.createPullRequest resolve from phax.local.json, then ~/.phax/config.json, then phax.json.
- `docs/gate-profiles.md` — The model this spec copies: a named map in phax.json, an id refused with exit 2 before any worktree when undefined, the dry run naming the profile, a run recording its profile, resume keeping it from the configuration snapshot, --reload-config re-reading phax.json.
- `docs/phax-do.md` — The do-task document (every key required, gateProfile among them), the shorthand with --gate, --by operator | machine:<grant>, the dry run's lines, do-request.json recording each value with its source.
- `docs/json-output.md` — Answers carry next steps; a failure's text gives each one on a help: line.

## 2. Problem

The optional steps cost very different amounts relative to the run they follow. On phax's own ledgers, the code review took $0.94 of a $2.00 one-phase run, and $5.54 of a $59.00 run of thirteen phases. That is half the price of a small task, but a tenth of the price of a large one. Yet one project-wide setting serves every run, so a one-phase task gets exactly what a thirteen-phase plan gets.

The lack of a per-call choice has also caused harm. With `publish.auto` on, a `phax do` opened a pull request that held ten commits of another run, and the pull request had to be closed. The call had no way to say "do not publish". Adding one flag per step to `run`, `do` and `resume` would make each call repeat the same choices. It would also leave nothing in phax.json that tells a reader which combinations the project expects.

## 3. Product goal

A project can name finishes in phax.json. Each finish holds only the post-gate settings it changes: whether each review runs, and whether the branch is pushed and the pull request opened. A `phax run` or `phax do` call that names a finish gets the project's settings with that finish's changes applied on top. A call that names none gets the project's settings unchanged and behaves exactly as it does today. The record and the dry run show every applied value together with its source. Any step that a finish left out is announced, and it is still offered as a next step.

> A finish can only turn the optional post-gate steps on or off for one call. It never touches what protects the code, never drops what costs nothing, and never hides what it skipped.

## 4. Terminology

- **post-gate steps** — The steps that run once a run's last gate is green and before it is in review. The fixed steps are the reconciliation, the handoff and the records. The optional steps are the compliance review, the code review and the publication.
- **project settings** — The values of review.compliance.enabled, review.code.enabled and publish.* that phax resolves today from phax.json and its overlays. They are the base for every run.
- **finish** — A named entry under finishes in phax.json that holds one or more overrides of the optional post-gate steps. A gate profile answers "what must be green?", and a finish answers "what does phax do once it is green?". A finish is also distinct from security.profile. The open questions were written before the rename: where they say run profile, profile or --profile, read finish or --finish.
- **applied settings** — The project settings with the named finish's overrides applied on top, one value per optional step, each tagged with its source: project, or finish <id>.
- **step left out by the finish** — An optional post-gate step that the project settings turn on and the named finish turns off. A step that the project settings themselves turn off is not left out by the finish.
- **publication level** — How far a run's publication goes: none (nothing leaves the machine), push (the final branch is pushed and no pull request is opened), or pull-request (the branch is pushed and a pull request is opened).

## 5. Functional requirements

### 5.1 Finishes are defined in phax.json

The system shall accept in phax.json a finishes map from a finish id to an object that may set the compliance review on or off, set the code review on or off, and set the publication level.

### 5.2 A finish holds nothing else

IF a finish holds a key other than the compliance review, the code review and the publication level, or holds none of them, THEN the system SHALL refuse the configuration with exit 2 and name the finish and the key.

### 5.3 Finishes live in the committed file only

IF phax.local.json or ~/.phax/config.json declares finishes THEN the system SHALL refuse the configuration with exit 2 and name the file.

### 5.4 The project settings are the base

WHEN `phax run` or `phax do` is called without `--finish` THE system SHALL apply the project settings to the optional post-gate steps, unchanged.

### 5.5 A named finish overrides only what it says

WHEN `phax run` or `phax do` is called with `--finish <id>` THE system SHALL take each optional post-gate step from the finish where the finish sets it and from the project settings otherwise.

### 5.6 An undefined finish is refused early

IF `--finish` names an id that finishes does not define THEN the system SHALL exit 2 before any run folder, branch or worktree exists, naming the id and the finishes that are defined.

### 5.7 The publication level maps to push and pull request

The system shall publish nothing under the publication level none, push the final branch without opening a pull request under push, and push the branch and open a pull request under pull-request, using the project's remote, base branch and title settings in each case.

### 5.8 What costs nothing is always made

The system shall run the reconciliation, write the handoff and write the run's records under every finish exactly as it does without one.

### 5.9 A finish never touches what protects the code

The system shall take the gate, the protected paths, the security mode and the agent's allowed commands from the same sources whether or not a finish applies.

### 5.10 The applied settings are recorded

WHEN a run starts THE system SHALL record in the run's folder the finish id, or none, and each applied setting together with its source, whatever that source is.

### 5.11 The dry run shows the applied settings

WHEN `phax run` or `phax do` is called with `--dry-run` THE system SHALL print the finish id, or none, and each applied setting together with its source, whatever that source is.

### 5.12 The run's first lines name the finish

WHEN a run starts under a finish THE system SHALL print in its first lines the finish and each step left out by the finish, leaving the first lines of a run without a finish as they are today.

### 5.13 The final report names what the finish left out

WHEN a run under a finish reaches review THE system SHALL name in its final report the finish and each step left out by the finish.

### 5.14 A step the finish left out is still offered

WHEN a run reaches review with a step left out by the finish THE system SHALL list among the run's next steps the command that runs that step, adding nothing for a step that the project settings turn off.

### 5.15 A pull request says which review the finish left out

WHEN a run opens a pull request and a review was left out by the finish THE system SHALL state in the pull request description that review and the finish that left it out, adding nothing for a review that the project settings turn off.

### 5.16 A resumed run keeps its finish

WHEN `phax resume` continues a run THE system SHALL apply the finish that the run recorded at its start, re-applied over the reloaded project settings when `--reload-config` is given.

### 5.17 A reload that drops the finish is refused

IF `phax resume --reload-config` reads a phax.json that no longer defines the run's recorded finish THEN the system SHALL refuse with exit 2 and leave the run's snapshot unchanged.

## 6. Surface

### config: finishes — indicative

Summary: You can name finishes in phax.json that turn each review and the publication on or off, keeping everything else from the project's settings.

before:

    {
      "review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
      "publish": { "auto": true, "pushBranch": true, "createPullRequest": true }
    }

after:

    {
      "review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
      "publish": { "auto": true, "pushBranch": true, "createPullRequest": true },
      "finishes": {
        "light": { "complianceReview": false, "publish": "none" },
        "push-only": { "codeReview": false, "publish": "push" }
      }
    }

### cli: phax do --finish <id> — normative

Summary: You can run a task under a named finish, and without one the task follows the project's settings exactly as `phax run` does.

before:

    phax do --task task.json --by operator
    # both reviews, then the pull request; no way to say otherwise

after:

    phax do --task task.json --by operator                   # both reviews, then the pull request
    phax do --task task.json --finish light --by operator    # the code review, and nothing is pushed

### cli: phax run --finish <id> — normative

Summary: You can run a plan under a named finish, which changes only the post-gate steps the finish names.

before:

    phax run --plan docs/plans/totals/plan.md

after:

    phax run --plan docs/plans/totals/plan.md --finish push-only

### cli: refusal of an undefined finish — indicative

Summary: A finish that phax.json does not define is refused before anything is created, with the list of the finishes that are defined.

    $ phax do --task task.json --finish tiny --by operator
    finish "tiny" is not defined in phax.json (defined: light, push-only)
      no worktree was created
    $? = 2

### cli: dry run lines — indicative

Summary: The dry run shows which finish would apply and where each review and the publication setting comes from.

before:

    gate standard: typecheck, test, lint (every phase) · check:full (terminal)
    security: secure (from phax.json security.profile)

after:

    gate standard: typecheck, test, lint (every phase) · check:full (terminal)
    finish: light
      compliance review: off (finish light) · code review: on (phax.json review.code.enabled)
      publish: none (finish light)
    security: secure (from phax.json security.profile)

### cli: run start and final report — indicative

Summary: A run under a finish says at its start, and again in its final report, which steps the finish left out, and offers the commands that still run them.

    finish: light — skipping the compliance review, publishing nothing
    ...
    In review: export-invoices-as-csv (finish light)
      left out by the finish: compliance review · pull request
    next:
      phax review-compliance export-invoices-as-csv
      phax publish-pr export-invoices-as-csv

### file: the run's applied settings record — indicative

Summary: The run's folder records the finish and each applied post-gate setting together with its source, so `phax records explain` and tools can read what applied.

    "finish": {
      "id": "light",
      "complianceReview": { "value": false, "source": "finish" },
      "codeReview": { "value": true, "source": "project" },
      "publish": { "value": "none", "source": "finish" }
    }

### file: pull request description — indicative

Summary: A pull request opened by a run whose finish left out a review says which review it left out.

    > Not reviewed: code review (finish `push-only` turned it off). Run `phax review-code totals --headless` to review it.

## 7. Non-goals

- A default finish for any command, or a `phax do` default that differs from the project settings.
- The checks of the gate, the protected paths, the security mode and the agent's allowed commands: a finish cannot hold or change them.
- Skipping the reconciliation, the handoff or the records.
- Reviews by several models, or a new kind of review.
- `--hold` and interactive phases, which stop a run before the post-gate steps.
- Changing the meaning or location of review.*.enabled and publish.*: they stay the project settings.
- Changing what a run without a finish prints, suggests or writes in its pull request when the project settings turn a review or the publication off.

## 8. Acceptance criteria

### A finish with one override loads

Given a phax.json whose finishes defines light with only the compliance review turned off, when `phax do --task task.json --finish light --by operator --dry-run` runs, then it exits 0 and prints finish: light, with the compliance review off from the finish, and the code review and publish taken from phax.json. (refs §5.1, §5.5, §5.11)

### A finish holding a gate key is refused

Given a finish that holds a gate, protectedPaths, security or agentCommands key, or that holds no key at all, when any phax command loads phax.json, then it exits 2 and the message names the finish and the offending key. (refs §5.2, §5.9)

### An overlay cannot define finishes

Given a phax.local.json that declares finishes, when `phax run --plan <plan> --dry-run` runs, then it exits 2, naming phax.local.json. (refs §5.3)

### Without --finish, do follows phax.json like run

Given a phax.json with both reviews enabled and publish.auto, pushBranch and createPullRequest on, when `phax do --task task.json --by operator` reaches review against a fake remote, then both reviews ran, the branch was pushed and a pull request was opened, and the record shows every setting with source project and finish id none. (refs §5.4, §5.10)

### A finish changes only what it names

Given the finish light, which sets the compliance review off and publish to none, over a project with both reviews on and publication at pull-request, when `phax do --task task.json --finish light --by operator` reaches review, then the code review ran, the compliance review did not, nothing was pushed, and the reconciliation, handoff and records are written as in a run without a finish. (refs §5.5, §5.8, §5.7)

### The push level pushes without a pull request

Given a finish push-only whose publication level is push, over a project whose settings open a pull request, when `phax run --plan <plan> --finish push-only` reaches review, then the final branch is on the project's remote, no pull request exists, the publication record shows the pull request as not attempted, and the next steps include `phax publish-pr <run>`. (refs §5.7, §5.14)

### The gate and security do not move

Given the same plan run once without a finish and once with `--finish light`, when the two dry runs are compared, then the gate profile and its steps, the protected paths, the security mode and the allowed commands are identical. (refs §5.9)

### An undefined finish creates nothing

Given finishes defines light and push-only, when `phax do --task task.json --finish tiny --by operator` runs, then it exits 2, names tiny and the defined finishes light and push-only, and no run folder, branch or worktree exists. (refs §5.6)

### Steps the finish left out are visible at start and end

Given a run under the finish light, over a project whose settings turn both reviews on and open a pull request, when it reaches review, then its first lines name light and the compliance review and publication it leaves out, and its final report names the finish and each step it left out. (refs §5.12, §5.13)

### Steps the finish left out are offered as next steps

Given a run under light that reached review without its compliance review and without a pull request, over a project whose settings turn both on, when its answer and its text output are read, then the next steps include `phax review-compliance <run>` and `phax publish-pr <run>`. (refs §5.14)

### The pull request says which review the finish left out

Given a finish that sets the code review off and keeps the publication at pull-request, over a project whose settings turn the code review on, when the run opens its pull request, then the pull request description names the code review as not run, and names the finish as the one that left it out. (refs §5.15)

### A step the project turns off is not announced

Given a project whose settings turn the code review off and publish pull requests, when a run without `--finish` reaches review, then its first lines, its next steps and its pull request description are the ones it has today, and none of them names the code review as not run. (refs §5.12, §5.14, §5.15, §5.4)

### Resume applies the recorded finish

Given a run started with `--finish light` and paused in its phase, when `phax resume <run> --yes` continues it to review, then the compliance review does not run and nothing is published, whatever phax.json now says about light. (refs §5.16)

### A reload without the finish is refused

Given a paused run started under light, and a phax.json from which light has since been removed, when `phax resume <run> --yes --reload-config` runs, then it exits 2 and the run's configuration snapshot is unchanged. (refs §5.17)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-key-shape — How are a profile's keys spelled?

- short-keys — Short keys of their own: complianceReview (boolean), codeReview (boolean), publish (publication level) — abandons: A one-to-one reading against review.* and publish.*: the reader has to learn three new names and how they map onto the existing keys.
- mirror-shape — Repeat the shape of the existing keys: review.compliance.enabled, review.code.enabled, publish.auto/pushBranch/createPullRequest — abandons: A closed set of overrides: the mirrored objects invite model, remote, title and other keys, each of which would have to be refused one by one, and they keep the three publish booleans with their nonsense combinations.

Recommendation: short-keys — A profile is a small, closed set of switches. Short keys give a per-variant shape that cannot admit gate, remote or model keys by accident. Learning three names is a cost that is paid once.

Decision: short-keys — by operator (Rémy Loubradou), 2026-12-29
Why: A profile is a small, closed set of switches. Short keys give a per-variant shape that cannot admit gate, remote or model keys by accident. Learning three names is a cost that is paid once. Advocate: Mirroring review.* and publish.* would let a reader who knows the project settings read a finish without learning any new name or mapping. Principles: S1, C2. Reversibility: costly. Revised: none.

### q-publish — Which of publish.auto, pushBranch and createPullRequest can a profile change, and what does pushing without a pull request give?

- level-enum — One publication level, none | push | pull-request, which sets all three; push leaves the branch on the remote and offers phax publish-pr — abandons: Expressing a pull request without a push, which only works when the branch is already on the remote.
- auto-only — A boolean that overrides publish.auto alone, keeping the project's pushBranch and createPullRequest — abandons: Pushing for CI without opening a pull request, from a project whose settings open one.
- two-booleans — Two booleans, push and pullRequest — abandons: Ruling out the combination push off with pullRequest on, which then needs its own refusal.

Recommendation: level-enum — The three levels are the only combinations that make sense. An enum states them explicitly, and the lost case, a pull request from a branch that is already pushed, is served by `phax publish-pr`.

Decision: level-enum — by operator (Rémy Loubradou), 2026-12-29
Why: The three levels are the only combinations that make sense. An enum states them explicitly, and the lost case, a pull request from a branch that is already pushed, is served by `phax publish-pr`. Advocate: Two booleans, push and pullRequest, name the two effects a reader sees and can still open a pull request from a branch that is already on the remote. Principles: S1, E0, C2. Reversibility: costly. Revised: none.

### q-step-flags — Can a call also change one step alone, such as --no-pull-request, or only name a profile?

- profile-only — Only --profile; a one-off variation is a new profile in phax.json — abandons: An unplanned one-off change without first editing phax.json.
- per-step-flags — --profile plus per-step flags on run, do and resume — abandons: A single place that says what a run can do: flags would multiply across three commands, and the record would gain a third source.

Recommendation: profile-only — The brief's argument is that flags do not scale. A named profile keeps every allowed combination readable in phax.json. And because a skipped step can be run by hand, being unable to make a one-off change costs nothing for good.

Decision: profile-only — by operator (Rémy Loubradou), 2026-12-29
Why: The brief's argument is that flags do not scale. A named profile keeps every allowed combination readable in phax.json. And because a skipped step can be run by hand, being unable to make a one-off change costs nothing for good. Advocate: Per-step flags would let a caller say no to a pull request on the spot, without first editing and committing phax.json. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-who-chooses — May an agent that starts a run (--by machine:<grant>) name a profile that turns off a review the project enables?

- record-enough — Yes; the record, the final report, the next steps and the pull request description show it — abandons: Preventing an agent from skipping the review that would judge its own work.
- operator-only-lighter — No; a machine requester naming a profile that turns off a project-enabled review is refused with exit 64 — abandons: Unattended orchestration of cheap tasks under a light profile: an operator has to start each one.
- profile-allows-machine — A profile declares whether machine requesters may name it — abandons: A closed profile shape: a profile gains a key that is about who calls it rather than what it does.

Recommendation: record-enough — A skipped review is not lost: it is named in the report and the next steps, it is flagged in any pull request, and it can still be run by hand. The cost problem this spec addresses comes mostly from agent-driven `phax do` calls, and refusing those would defeat the spec's purpose. If an operator later wants the stricter rule, profile-allows-machine can be added on top without breaking anything.

Decision: record-enough — by operator (Rémy Loubradou), 2026-12-29
Why: A skipped review is not lost: it is named in the report and the next steps, it is flagged in any pull request, and it can still be run by hand. The cost problem this spec addresses comes mostly from agent-driven `phax do` calls, and refusing those would defeat the spec's purpose. If an operator later wants the stricter rule, profile-allows-machine can be added on top without breaking anything. Advocate: An agent should never be able to drop the review that judges its own work, and only a refusal prevents that, where a record merely reports it afterwards. Principles: S1. Reversibility: cheap. Revised: none.

### q-document — Can a do-task document or a plan name its run profile, as each names its gate profile?

- call-only — The call alone decides, with --profile — abandons: A human approving a plan's lightness together with the plan: the plan does not carry the profile it is run under.
- document-and-plan — A do-task document key and a plan section, which a --profile on the call overrides — abandons: A single source for the profile: the do-task schema and the plan format both change and need a new stamp, and the record needs a fourth source.

Recommendation: call-only — Unlike the checks, which describe the change, what follows the gate describes how the call is spent. Keeping that choice on the call keeps the do-task and plan formats untouched, and the record already shows what applied.

Decision: call-only — by operator (Rémy Loubradou), 2026-12-29
Why: Unlike the checks, which describe the change, what follows the gate describes how the call is spent. Keeping that choice on the call keeps the do-task and plan formats untouched, and the record already shows what applied. Advocate: Naming the finish in the plan would let the person who approves it also approve how lightly its result is reviewed. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-resume — What does phax resume do with the run profile?

- keep-recorded — Keep the profile recorded at the start; resume takes no --profile — abandons: Changing your mind mid-run, for example adding the code review after seeing the phase, without running the step by hand afterwards.
- resume-may-rename — Resume may name another profile with --profile, and the record keeps both — abandons: One profile per run: the record, the report and the pull request have to tell which profile applied to which part of the run.

Recommendation: keep-recorded — It mirrors the gate profile and the configuration snapshot. Every post-gate step can still be run by hand after review, so keeping the recorded profile closes off nothing.

Decision: keep-recorded — by operator (Rémy Loubradou), 2026-12-29
Why: It mirrors the gate profile and the configuration snapshot. Every post-gate step can still be run by hand after review, so keeping the recorded profile closes off nothing. Advocate: A paused run is exactly when an operator has seen enough to want the code review back, and naming another finish at resume would give it without a manual step. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-review-model — Can a run profile also set the reviews' model and effort?

- on-off-only — No; a profile turns steps on or off only — abandons: A cheaper review in place of none for small tasks.
- model-effort — Yes; a profile may set each review's model and effort, held to the assignment bounds — abandons: The closed four-switch profile from the operator's direction, and it brings assignment-bound checks and catalog resolution into the profile.

Recommendation: on-off-only — The direction names exactly four switches. Adding model and effort later is an additive key, so deferring them loses no option, whereas shipping them now widens the review surface of this spec.

Decision: on-off-only — by operator (Rémy Loubradou), 2026-12-29
Why: The direction names exactly four switches. Adding model and effort later is an additive key, so deferring them loses no option, whereas shipping them now widens the review surface of this spec. Advocate: A cheaper model or a lower effort would keep some review on small tasks, where an on or off switch leaves only the choice of none. Principles: S1. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The project settings keep their keys and meaning, and they are the base for `phax run` and `phax do` alike. `phax do` has no default of its own.
- A finish applies only when a call names it with `--finish`. No command picks one by itself.
- The notion is named finish: the phax.json map is `finishes`, and the flag is `--finish <id>`. Gate profiles and the security profile keep their names (operator, 2026-12-29).
- A finish cannot hold the gate, the protected paths, the security mode or the agent's allowed commands. The reconciliation, the handoff and the records run under every finish.
- finishes is accepted in phax.json only, and the overlays refuse it.
- A run records its finish and applied settings at its start, and `--reload-config` re-applies the recorded finish over the reloaded settings.
- Only a step left out by the finish, meaning one that the project settings turn on and the finish turns off, is announced in the first lines and the final report, offered as a next step, and named in the pull request description. What a run suggests or writes for a step that the project settings turn off stays as it is today. The record and the dry run still give every value with its source.

Left open:

- Every question in §9: the key spelling, the publication levels, per-step flags, machine requesters, document and plan keys, the resume behaviour, and the reviews' model and effort. These questions keep the wording they were written with: run profile, profile and --profile mean finish and --finish.
- Where the applied-settings record lives in the run folder (run-status.json, do-request.json or a file of its own), and its field names other than `finish`.

Constraints:

- finishes needs a new phax-config stamp. A phax.json with the older stamp that carries finishes is refused with exit 2, and the refusal names `phax schema upgrade`. There is no back-compat shim.
- A finish that turns a step on where the project has no settings for it (for example, a pull-request level when phax.json has no publish block, or the code review when review.code is absent) uses the existing defaults of the missing keys. When those defaults cannot publish or review, the step fails non-fatally as it does today and is offered as a next step.
- The machine answers (`--json`) of the dry run and of review_open carry the finish and the applied settings, as the text output does, and the steps left out by the finish appear in `next`.
- `phax records explain` prints the finish beside the gate profile.

## 11. Docs page

Page: docs/finishes.md (new), linked from docs/phax-do.md and docs/gate-profiles.md

Reader: An operator or an orchestrating agent who wants small tasks to skip a costly review or not publish, without changing what the project's runs do by default.

Example: A phax.json with both reviews on and publish.auto on, and a light finish that sets complianceReview to false and publish to none. The page shows `phax do --task task.json --finish light --by operator --dry-run` and its finish lines, then the final report's list of the steps the finish left out, then the next steps `phax review-compliance <run>` and `phax publish-pr <run>`. It explains that the gate says what must be green and the finish says what phax does once it is green. It also says that a step the project settings turn off is not announced or offered by a finish, and that a run without `--finish` behaves as it does today.

## 12. Decision log

- 2026-12-29 q-key-shape decided short-keys — operator (Rémy Loubradou)
- 2026-12-29 q-publish decided level-enum — operator (Rémy Loubradou)
- 2026-12-29 q-step-flags decided profile-only — operator (Rémy Loubradou)
- 2026-12-29 q-who-chooses decided record-enough — operator (Rémy Loubradou)
- 2026-12-29 q-document decided call-only — operator (Rémy Loubradou)
- 2026-12-29 q-resume decided keep-recorded — operator (Rémy Loubradou)
- 2026-12-29 q-review-model decided on-off-only — operator (Rémy Loubradou)
