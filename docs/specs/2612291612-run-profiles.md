---
status: Draft
date: 2026-12-29
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Run profiles: named overrides for what follows a green gate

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

A project can name run profiles in phax.json. Each profile holds only the post-gate settings it changes: whether each review runs, and whether the branch is pushed and the pull request opened. A `phax run` or `phax do` call that names a profile gets the project's settings with that profile's changes applied on top. A call that names none gets the project's settings unchanged and behaves exactly as it does today. The record and the dry run show every applied value together with its source. Any step that a profile left out is announced, and it is still offered as a next step.

> A run profile can only turn the optional post-gate steps on or off for one call. It never touches what protects the code, never drops what costs nothing, and never hides what it skipped.

## 4. Terminology

- **post-gate steps** — The steps that run once a run's last gate is green and before it is in review. The fixed steps are the reconciliation, the handoff and the records. The optional steps are the compliance review, the code review and the publication.
- **project settings** — The values of review.compliance.enabled, review.code.enabled and publish.* that phax resolves today from phax.json and its overlays. They are the base for every run.
- **run profile** — A named entry under runProfiles in phax.json that holds one or more overrides of the optional post-gate steps. It is distinct from a gate profile, which names the checks of the gate, and from security.profile.
- **applied settings** — The project settings with the named run profile's overrides applied on top, one value per optional step, each tagged with its source: project, or profile <id>.
- **step left out by the profile** — An optional post-gate step that the project settings turn on and the named run profile turns off. A step that the project settings themselves turn off is not left out by the profile.
- **publication level** — How far a run's publication goes: none (nothing leaves the machine), push (the final branch is pushed and no pull request is opened), or pull-request (the branch is pushed and a pull request is opened).

## 5. Functional requirements

### 5.1 Profiles are defined in phax.json

The system shall accept in phax.json a runProfiles map from a profile id to an object that may set the compliance review on or off, set the code review on or off, and set the publication level.

### 5.2 A profile holds nothing else

IF a run profile holds a key other than the compliance review, the code review and the publication level, or holds none of them, THEN the system SHALL refuse the configuration with exit 2 and name the profile and the key.

### 5.3 Profiles live in the committed file only

IF phax.local.json or ~/.phax/config.json declares runProfiles THEN the system SHALL refuse the configuration with exit 2 and name the file.

### 5.4 The project settings are the base

WHEN `phax run` or `phax do` is called without `--profile` THE system SHALL apply the project settings to the optional post-gate steps, unchanged.

### 5.5 A named profile overrides only what it says

WHEN `phax run` or `phax do` is called with `--profile <id>` THE system SHALL take each optional post-gate step from the profile where the profile sets it and from the project settings otherwise.

### 5.6 An undefined profile is refused early

IF `--profile` names an id that runProfiles does not define THEN the system SHALL exit 2 before any run folder, branch or worktree exists, naming the id and the profiles that are defined.

### 5.7 The publication level maps to push and pull request

The system shall publish nothing under the publication level none, push the final branch without opening a pull request under push, and push the branch and open a pull request under pull-request, using the project's remote, base branch and title settings in each case.

### 5.8 What costs nothing is always made

The system shall run the reconciliation, write the handoff and write the run's records under every run profile exactly as it does without one.

### 5.9 A profile never touches what protects the code

The system shall take the gate, the protected paths, the security mode and the agent's allowed commands from the same sources whether or not a run profile applies.

### 5.10 The applied settings are recorded

WHEN a run starts THE system SHALL record in the run's folder the profile id, or none, and each applied setting together with its source, whatever that source is.

### 5.11 The dry run shows the applied settings

WHEN `phax run` or `phax do` is called with `--dry-run` THE system SHALL print the profile id, or none, and each applied setting together with its source, whatever that source is.

### 5.12 The run's first lines name the profile

WHEN a run starts under a run profile THE system SHALL print in its first lines the run profile and each step left out by the profile, leaving the first lines of a run without a profile as they are today.

### 5.13 The final report names what the profile left out

WHEN a run under a run profile reaches review THE system SHALL name in its final report the run profile and each step left out by the profile.

### 5.14 A step the profile left out is still offered

WHEN a run reaches review with a step left out by the profile THE system SHALL list among the run's next steps the command that runs that step, adding nothing for a step that the project settings turn off.

### 5.15 A pull request says which review the profile left out

WHEN a run opens a pull request and a review was left out by the profile THE system SHALL state in the pull request description that review and the run profile that left it out, adding nothing for a review that the project settings turn off.

### 5.16 A resumed run keeps its profile

WHEN `phax resume` continues a run THE system SHALL apply the run profile that the run recorded at its start, re-applied over the reloaded project settings when `--reload-config` is given.

### 5.17 A reload that drops the profile is refused

IF `phax resume --reload-config` reads a phax.json that no longer defines the run's recorded run profile THEN the system SHALL refuse with exit 2 and leave the run's snapshot unchanged.

## 6. Surface

### config: runProfiles — indicative

Summary: You can name run profiles in phax.json that turn each review and the publication on or off, keeping everything else from the project's settings.

before:

    {
      "review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
      "publish": { "auto": true, "pushBranch": true, "createPullRequest": true }
    }

after:

    {
      "review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
      "publish": { "auto": true, "pushBranch": true, "createPullRequest": true },
      "runProfiles": {
        "small-task": { "complianceReview": false, "publish": "none" },
        "draft": { "codeReview": false, "publish": "push" }
      }
    }

### cli: phax do --profile <id> — normative

Summary: You can run a task under a named run profile, and without one the task follows the project's settings exactly as `phax run` does.

before:

    phax do --task task.json --by operator
    # both reviews, then the pull request; no way to say otherwise

after:

    phax do --task task.json --by operator                        # both reviews, then the pull request
    phax do --task task.json --profile small-task --by operator   # the code review, and nothing is pushed

### cli: phax run --profile <id> — normative

Summary: You can run a plan under a named run profile, which changes only the post-gate steps the profile names.

before:

    phax run --plan docs/plans/totals/plan.md

after:

    phax run --plan docs/plans/totals/plan.md --profile draft

### cli: refusal of an undefined run profile — indicative

Summary: A run profile that phax.json does not define is refused before anything is created, with the list of the profiles that are defined.

    $ phax do --task task.json --profile tiny --by operator
    run profile "tiny" is not defined in phax.json (defined: small-task, draft)
      no worktree was created
    $? = 2

### cli: dry run lines — indicative

Summary: The dry run shows which run profile would apply and where each review and the publication setting comes from.

before:

    gate standard: typecheck, test, lint (every phase) · check:full (terminal)
    security: secure (from phax.json security.profile)

after:

    gate standard: typecheck, test, lint (every phase) · check:full (terminal)
    run profile: small-task
      compliance review: off (profile small-task) · code review: on (phax.json review.code.enabled)
      publish: none (profile small-task)
    security: secure (from phax.json security.profile)

### cli: run start and final report — indicative

Summary: A run under a run profile says at its start, and again in its final report, which steps the profile left out, and offers the commands that still run them.

    run profile: small-task — skipping the compliance review, publishing nothing
    ...
    In review: export-invoices-as-csv (run profile small-task)
      left out by the profile: compliance review · pull request
    next:
      phax review-compliance export-invoices-as-csv
      phax publish-pr export-invoices-as-csv

### file: the run's applied settings record — indicative

Summary: The run's folder records the run profile and each applied post-gate setting together with its source, so `phax records explain` and tools can read what applied.

    "runProfile": {
      "id": "small-task",
      "complianceReview": { "value": false, "source": "profile" },
      "codeReview": { "value": true, "source": "project" },
      "publish": { "value": "none", "source": "profile" }
    }

### file: pull request description — indicative

Summary: A pull request opened by a run whose profile left out a review says which review it left out.

    > Not reviewed: code review (run profile `draft` turned it off). Run `phax review-code totals --headless` to review it.

## 7. Non-goals

- A default run profile for any command, or a `phax do` default that differs from the project settings.
- The checks of the gate, the protected paths, the security mode and the agent's allowed commands: a run profile cannot hold or change them.
- Skipping the reconciliation, the handoff or the records.
- Reviews by several models, or a new kind of review.
- `--hold` and interactive phases, which stop a run before the post-gate steps.
- Changing the meaning or location of review.*.enabled and publish.*: they stay the project settings.
- Changing what a run without a run profile prints, suggests or writes in its pull request when the project settings turn a review or the publication off.

## 8. Acceptance criteria

### A profile with one override loads

Given a phax.json whose runProfiles defines small-task with only the compliance review turned off, when `phax do --task task.json --profile small-task --by operator --dry-run` runs, then it exits 0 and prints run profile: small-task, with the compliance review off from the profile, and the code review and publish taken from phax.json. (refs §5.1, §5.5, §5.11)

### A profile holding a gate key is refused

Given a run profile that holds a gate, protectedPaths, security or agentCommands key, or that holds no key at all, when any phax command loads phax.json, then it exits 2 and the message names the profile and the offending key. (refs §5.2, §5.9)

### An overlay cannot define profiles

Given a phax.local.json that declares runProfiles, when `phax run --plan <plan> --dry-run` runs, then it exits 2, naming phax.local.json. (refs §5.3)

### Without --profile, do follows phax.json like run

Given a phax.json with both reviews enabled and publish.auto, pushBranch and createPullRequest on, when `phax do --task task.json --by operator` reaches review against a fake remote, then both reviews ran, the branch was pushed and a pull request was opened, and the record shows every setting with source project and profile id none. (refs §5.4, §5.10)

### A profile changes only what it names

Given the profile small-task, which sets the compliance review off and publish to none, over a project with both reviews on and publication at pull-request, when `phax do --task task.json --profile small-task --by operator` reaches review, then the code review ran, the compliance review did not, nothing was pushed, and the reconciliation, handoff and records are written as in a run without a profile. (refs §5.5, §5.8, §5.7)

### The push level pushes without a pull request

Given a profile draft whose publication level is push, over a project whose settings open a pull request, when `phax run --plan <plan> --profile draft` reaches review, then the final branch is on the project's remote, no pull request exists, the publication record shows the pull request as not attempted, and the next steps include `phax publish-pr <run>`. (refs §5.7, §5.14)

### The gate and security do not move

Given the same plan run once without a profile and once with `--profile small-task`, when the two dry runs are compared, then the gate profile and its steps, the protected paths, the security mode and the allowed commands are identical. (refs §5.9)

### An undefined profile creates nothing

Given runProfiles defines small-task and draft, when `phax do --task task.json --profile tiny --by operator` runs, then it exits 2, names tiny and the defined profiles small-task and draft, and no run folder, branch or worktree exists. (refs §5.6)

### Steps the profile left out are visible at start and end

Given a run under the profile small-task, over a project whose settings turn both reviews on and open a pull request, when it reaches review, then its first lines name small-task and the compliance review and publication it leaves out, and its final report names the profile and each step it left out. (refs §5.12, §5.13)

### Steps the profile left out are offered as next steps

Given a run under small-task that reached review without its compliance review and without a pull request, over a project whose settings turn both on, when its answer and its text output are read, then the next steps include `phax review-compliance <run>` and `phax publish-pr <run>`. (refs §5.14)

### The pull request says which review the profile left out

Given a profile that sets the code review off and keeps the publication at pull-request, over a project whose settings turn the code review on, when the run opens its pull request, then the pull request description names the code review as not run, and names the profile as the one that left it out. (refs §5.15)

### A step the project turns off is not announced

Given a project whose settings turn the code review off and publish pull requests, when a run without `--profile` reaches review, then its first lines, its next steps and its pull request description are the ones it has today, and none of them names the code review as not run. (refs §5.12, §5.14, §5.15, §5.4)

### Resume applies the recorded profile

Given a run started with `--profile small-task` and paused in its phase, when `phax resume <run> --yes` continues it to review, then the compliance review does not run and nothing is published, whatever phax.json now says about small-task. (refs §5.16)

### A reload without the profile is refused

Given a paused run started under small-task, and a phax.json from which small-task has since been removed, when `phax resume <run> --yes --reload-config` runs, then it exits 2 and the run's configuration snapshot is unchanged. (refs §5.17)

## 9. Open questions

### q-key-shape — How are a profile's keys spelled?

- short-keys — Short keys of their own: complianceReview (boolean), codeReview (boolean), publish (publication level) — abandons: A one-to-one reading against review.* and publish.*: the reader has to learn three new names and how they map onto the existing keys.
- mirror-shape — Repeat the shape of the existing keys: review.compliance.enabled, review.code.enabled, publish.auto/pushBranch/createPullRequest — abandons: A closed set of overrides: the mirrored objects invite model, remote, title and other keys, each of which would have to be refused one by one, and they keep the three publish booleans with their nonsense combinations.

Recommendation: short-keys — A profile is a small, closed set of switches. Short keys give a per-variant shape that cannot admit gate, remote or model keys by accident. Learning three names is a cost that is paid once.

### q-publish — Which of publish.auto, pushBranch and createPullRequest can a profile change, and what does pushing without a pull request give?

- level-enum — One publication level, none | push | pull-request, which sets all three; push leaves the branch on the remote and offers phax publish-pr — abandons: Expressing a pull request without a push, which only works when the branch is already on the remote.
- auto-only — A boolean that overrides publish.auto alone, keeping the project's pushBranch and createPullRequest — abandons: Pushing for CI without opening a pull request, from a project whose settings open one.
- two-booleans — Two booleans, push and pullRequest — abandons: Ruling out the combination push off with pullRequest on, which then needs its own refusal.

Recommendation: level-enum — The three levels are the only combinations that make sense. An enum states them explicitly, and the lost case, a pull request from a branch that is already pushed, is served by `phax publish-pr`.

### q-step-flags — Can a call also change one step alone, such as --no-pull-request, or only name a profile?

- profile-only — Only --profile; a one-off variation is a new profile in phax.json — abandons: An unplanned one-off change without first editing phax.json.
- per-step-flags — --profile plus per-step flags on run, do and resume — abandons: A single place that says what a run can do: flags would multiply across three commands, and the record would gain a third source.

Recommendation: profile-only — The brief's argument is that flags do not scale. A named profile keeps every allowed combination readable in phax.json. And because a skipped step can be run by hand, being unable to make a one-off change costs nothing for good.

### q-who-chooses — May an agent that starts a run (--by machine:<grant>) name a profile that turns off a review the project enables?

- record-enough — Yes; the record, the final report, the next steps and the pull request description show it — abandons: Preventing an agent from skipping the review that would judge its own work.
- operator-only-lighter — No; a machine requester naming a profile that turns off a project-enabled review is refused with exit 64 — abandons: Unattended orchestration of cheap tasks under a light profile: an operator has to start each one.
- profile-allows-machine — A profile declares whether machine requesters may name it — abandons: A closed profile shape: a profile gains a key that is about who calls it rather than what it does.

Recommendation: record-enough — A skipped review is not lost: it is named in the report and the next steps, it is flagged in any pull request, and it can still be run by hand. The cost problem this spec addresses comes mostly from agent-driven `phax do` calls, and refusing those would defeat the spec's purpose. If an operator later wants the stricter rule, profile-allows-machine can be added on top without breaking anything.

### q-document — Can a do-task document or a plan name its run profile, as each names its gate profile?

- call-only — The call alone decides, with --profile — abandons: A human approving a plan's lightness together with the plan: the plan does not carry the profile it is run under.
- document-and-plan — A do-task document key and a plan section, which a --profile on the call overrides — abandons: A single source for the profile: the do-task schema and the plan format both change and need a new stamp, and the record needs a fourth source.

Recommendation: call-only — Unlike the checks, which describe the change, what follows the gate describes how the call is spent. Keeping that choice on the call keeps the do-task and plan formats untouched, and the record already shows what applied.

### q-resume — What does phax resume do with the run profile?

- keep-recorded — Keep the profile recorded at the start; resume takes no --profile — abandons: Changing your mind mid-run, for example adding the code review after seeing the phase, without running the step by hand afterwards.
- resume-may-rename — Resume may name another profile with --profile, and the record keeps both — abandons: One profile per run: the record, the report and the pull request have to tell which profile applied to which part of the run.

Recommendation: keep-recorded — It mirrors the gate profile and the configuration snapshot. Every post-gate step can still be run by hand after review, so keeping the recorded profile closes off nothing.

### q-review-model — Can a run profile also set the reviews' model and effort?

- on-off-only — No; a profile turns steps on or off only — abandons: A cheaper review in place of none for small tasks.
- model-effort — Yes; a profile may set each review's model and effort, held to the assignment bounds — abandons: The closed four-switch profile from the operator's direction, and it brings assignment-bound checks and catalog resolution into the profile.

Recommendation: on-off-only — The direction names exactly four switches. Adding model and effort later is an additive key, so deferring them loses no option, whereas shipping them now widens the review surface of this spec.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The project settings keep their keys and meaning, and they are the base for `phax run` and `phax do` alike. `phax do` has no default of its own.
- A run profile applies only when a call names it with `--profile`. No command picks one by itself.
- A run profile cannot hold the gate, the protected paths, the security mode or the agent's allowed commands. The reconciliation, the handoff and the records run under every profile.
- runProfiles is accepted in phax.json only, and the overlays refuse it.
- A run records its profile and applied settings at its start, and `--reload-config` re-applies the recorded profile over the reloaded settings.
- Only a step left out by the profile, meaning one that the project settings turn on and the profile turns off, is announced in the first lines and the final report, offered as a next step, and named in the pull request description. What a run suggests or writes for a step that the project settings turn off stays as it is today. The record and the dry run still give every value with its source.

Left open:

- Every question in §9: the key spelling, the publication levels, per-step flags, machine requesters, document and plan keys, the resume behaviour, and the reviews' model and effort.
- Where the applied-settings record lives in the run folder (run-status.json, do-request.json or a file of its own), and its field names.

Constraints:

- runProfiles needs a new phax-config stamp. A phax.json with the older stamp that carries runProfiles is refused with exit 2, and the refusal names `phax schema upgrade`. There is no back-compat shim.
- A profile that turns a step on where the project has no settings for it (for example, a pull-request level when phax.json has no publish block, or the code review when review.code is absent) uses the existing defaults of the missing keys. When those defaults cannot publish or review, the step fails non-fatally as it does today and is offered as a next step.
- The machine answers (`--json`) of the dry run and of review_open carry the profile and the applied settings, as the text output does, and the steps left out by the profile appear in `next`.
- `phax records explain` prints the run profile beside the gate profile.

## 11. Docs page

Page: docs/run-profiles.md (new), linked from docs/phax-do.md and docs/gate-profiles.md

Reader: An operator or an orchestrating agent who wants small tasks to skip a costly review or not publish, without changing what the project's runs do by default.

Example: A phax.json with both reviews on and publish.auto on, and a small-task profile that sets complianceReview to false and publish to none. The page shows `phax do --task task.json --profile small-task --by operator --dry-run` and its run-profile lines, then the final report's list of the steps the profile left out, then the next steps `phax review-compliance <run>` and `phax publish-pr <run>`. It also says that a step the project settings turn off is not announced or offered by a profile, and that a run without `--profile` behaves as it does today.
