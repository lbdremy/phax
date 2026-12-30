**Named `finish` since 2026-12-29 (operator).** phax already has gate profiles and a security profile, so the entries are
`finishes` in phax.json and a call names one with `--finish`. The spec `2612291612-run-profiles` says so. The text below
keeps the first name.

Write the phax spec `run-profiles`: phax.json can name profiles that override what phax does once a run's gate is green,
such as its reviews and its pull request. The project's settings stay the base for `phax run` and `phax do` alike, and a
call that names a profile changes only what that profile says.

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

1. **The project's settings are the base, for every run.** `review.*.enabled` and `publish.*` stay where they are and
   keep their meaning. `phax do` follows them exactly as `phax run` does. It has no default of its own, so whoever reads
   phax.json knows what a run does.
2. **A profile is an override with a name.** It holds only the settings that it changes, and the others come from the
   project's settings. It can change whether the compliance review runs, whether the code review runs, whether the
   branch is pushed and whether the pull request is opened.
3. **A profile applies only when a call names it**, on `phax run` or on `phax do`. No command picks one by itself.
4. **What applied is recorded with the run**, with the source of each value: the project's settings or the profile.
5. **A step left out is still offered.** The next steps of a run in review name the reviews that did not run and the
   pull request that was not opened.

For example (the spelling is the spec's to settle), a project whose runs are reviewed twice and published, and a profile
for small tasks that keeps the code review alone:

```json
"review": { "compliance": { "enabled": true }, "code": { "enabled": true } },
"publish": { "auto": true },
"runProfiles": {
  "small-task": { "complianceReview": false, "publish": false }
}
```

```text
phax do --task task.json --by operator                        # both reviews, then the pull request
phax do --task task.json --profile small-task --by operator   # the code review, and nothing is pushed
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

- **The spelling of a profile's keys.** They override keys that exist, so say whether a profile repeats the shape of
  `review` and `publish` or has short names of its own.
- **Push and pull request.** `publish` has `auto`, `pushBranch` and `createPullRequest` today. Say which of them a profile
  can change, and what a profile that pushes without opening a pull request gives.
- **Whether a call can also change one step alone**, such as `--no-pull-request`, or only name a profile.
- **Who may choose a lighter profile.** An agent that starts a run could leave out the review that judges it. The
  record shows it. Say whether that is enough.
- **Whether a do-task document or a plan can name a profile**, as each names its gate profile, or whether the call alone
  decides.
- **What `phax resume` does with it.** The run keeps the profile it started with, or the resume can name another.
- **Whether the reviews' model and effort belong to a profile.** A cheaper review may suit a small task better than none.

## Out of scope

- A default profile for a command, and a default of `phax do` that differs from the project's settings (operator,
  2026-12-29).
- The checks of the gate, which are the gate profiles' subject.
- Reviews by several models, or a new kind of review.
- `--hold` and the interactive phases, which stop a run before its end.
