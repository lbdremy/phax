Write the phax spec `run-profiles`: phax.json names profiles that say what phax does once a run's gate is green, such as
its reviews and its pull request. `phax run` and `phax do` each have a default profile, and a call can name another one.

## Why

The operator, 2026-12-29, after ten `phax do` runs in one day on another project.

- **What follows the gate costs very different amounts.** The reconciliation, the handoff and the records cost nothing
  worth counting. The compliance review and the code review are model sessions. On phax's own ledgers, the code review
  took $0.94 of the $2.00 of a one-phase run, and $5.54 of the $59.00 of a run of thirteen phases. The same review is
  half the price of a small task and a tenth of the price of a large one.
- **One setting serves every run.** `review.compliance.enabled`, `review.code.enabled` and `publish.auto` hold for the
  whole project, so a task of one phase gets what a plan of thirteen phases gets.
- **A task published what nobody expected.** With `publish.auto` on, a `phax do` opened a pull request that held ten
  commits of another run, and it had to be closed. The call had no way to say no.
- **Flags would not scale.** One flag for each of these steps, on `run`, `do` and `resume`, would have to be repeated on
  every call. A name says it once, as a gate profile does for the checks.

## What phax has today, to read first

- `gateProfiles` in phax.json (`docs/gate-profiles.md`): named sets of checks. A plan or a task names one. This brief
  adds the same idea for what comes after the gate, and it changes nothing in the gate.
- `review.compliance.enabled`, `review.code.enabled`, `publish.auto`, `publish.pushBranch` and
  `publish.createPullRequest` (`src/schemas/phaxConfigFormat.ts`, `src/schemas/phaxConfig.ts`), read in
  `src/app/executePlan.ts` at the end of a run.
- `phax review-compliance`, `phax review-code --headless` and `phax publish-pr`: each step can already be run by hand
  afterwards, so a profile that leaves one out loses nothing for good.
- The run's configuration snapshot: a resumed run keeps the settings that it started with.
- `phax schema upgrade`: it restamps a phax.json and can rewrite keys.

## The direction (the operator's, 2026-12-29)

1. **A profile says what runs after the gate.** It covers the compliance review, the code review, the push of the branch
   and the opening of the pull request.
2. **`phax run` and `phax do` each have their default.** A plan and a small task do not need the same thing, so the
   common call needs no flag. A `phax do` that fixes findings can have its own default too
   (`docs/briefs/finding-fix-runs.md`).
3. **A call can name another profile**, and what it chose is recorded with the run.
4. **A step left out is still offered.** The next steps of a run in review name the reviews that did not run and the
   pull request that was not opened.

For example (the spelling is the spec's to settle):

```json
"runProfiles": {
  "full":  { "complianceReview": true,  "codeReview": true,  "push": true,  "pullRequest": true },
  "quick": { "complianceReview": false, "codeReview": true,  "push": false, "pullRequest": false }
},
"defaultRunProfile": { "run": "full", "do": "quick" }
```

```text
phax do --task task.json --profile full --by operator
```

## What a profile must never do

- **Weaken what protects the code.** The gate, the protected paths, the security mode and the agent's allowed commands
  are not in a profile, and the spec says so.
- **Drop what costs nothing.** The reconciliation, the handoff and the records are always made, so a run under any
  profile leaves the same proof.
- **Hide what it skipped.** The dry run, the first lines of the run, the final report and the run's record say which
  profile applied and which reviews did not run. A pull request opened without a review says so.

## Questions for the spec's §9

Bring only the ones that the code and the direction leave open, with a recommendation.

- **What becomes of today's keys.** `review.*.enabled` and `publish.auto` say the same thing for every run. Two places for
  one fact would drift. Say whether the profiles replace them, with `phax schema upgrade` writing a profile that keeps
  today's behaviour. phax keeps no compatibility shim.
- **A project that declares no profile.** Say what `run` and `do` do then.
- **Whether a call can also change one step alone**, such as `--no-pull-request`, or only name a profile.
- **Who may choose a lighter profile.** An agent that starts a run could leave out the review that judges it. The
  record shows it. Say whether that is enough.
- **Whether a plan can name its profile**, as it names its gate profile, or whether the call alone decides.
- **What `phax resume` does with it.** The run keeps the profile it started with, or the resume can name another.
- **Whether the reviews' model and effort belong to a profile.** A cheaper review may suit a small task better than none.

## Out of scope

- The checks of the gate, which are the gate profiles' subject.
- Reviews by several models, or a new kind of review.
- `--hold` and the interactive phases, which stop a run before its end.
