# Estimating a plan

Use `phax plans estimate` before you start a run on a Claude Max subscription. Two questions matter then. The first is what the run will cost, and the second is whether it will stop halfway because a window ran out. The command answers both from what this machine already knows. No model reads the plan.

```bash
phax plans estimate docs/plans/2610201000-greet-plan.md
phax plans estimate docs/plans/2610201000-greet-plan.md --no-probe --json | jq .verdict
```

A report looks like this, and every number in it is made up:

```
History: 410 phases, sized by planned-file bytes, recent runs weighted (half-life 30d)

phase      model              effort    P10    P50    P90
phase-01   claude-opus-5-5    high     4.50   7.83  15.14
phase-02   claude-opus-5-5    high     4.23   7.12  14.02
phase-03   claude-opus-5-5    high     4.53   7.80  15.24
phase-04   claude-sonnet-5-5  medium   0.67   1.10   2.13
run-level  compliance review           0.54   0.54   0.54
run        API-list $                 19.38  26.94  39.47
Not estimated: plan extraction, plan auditor, interactive code review.

Subscription (probe):
  five-hour  15% used, resets Fri 16 Oct 14:50   ≈ $37/window, $31 left
  seven-day  29% used, resets Sun 18 Oct 17:00   ≈ $534/window, $379 left

P50: fits — agent time ends ≈ 12:04
P90: five-hour exhausted in phase-03 ≈ 12:22, resumes 14:50
Verdict: risky — fits at P50, a pause is possible at P90

  • Run the approved plan.
    phax run --plan docs/plans/2610201000-greet-plan.md
```

The report ends with what to do next, which `--json` gives as `next`. For an Approved plan that is the run. For a Draft it is the lint, the overview and the approval. When the verdict is `wait`, the plan has no next step, since waiting is not a command. When kept runs still lack a cost ledger, or the estimate could not write them, `phax cost backfill` comes last.

## Where the history comes from

Every run keeps a cost ledger, which is the file `cost-ledger.json` in its run folder. The ledger has one entry for each Claude invocation. An entry holds the invocation's own API-list cost, its tokens per model, how long the agent worked and when it ended. It also holds the samples of the subscription windows that Claude Code reported. When `phax prune` removes a run, it keeps a copy of the run's ledger under `~/.phax/cost-ledgers/`.

Runs made before phax kept ledgers have none. So `phax plans estimate` first writes a ledger for every kept run that lacks one, from the Claude streams that the run kept, exactly as `phax cost backfill` does. It then says on stderr how many ledgers it wrote. A run that a live `phax run` holds locked is skipped, and it is counted among the kept runs that still have no ledger. `phax cost backfill` stays available to do the same by hand.

The estimate is a regression fitted on this repository's own kept runs. Each past phase is sized at its effort by three measures, which are the bytes of the files it planned to edit, the bytes of its optional files, and the number of files it planned to create. Recent runs weigh more, because a run's weight halves every 30 days. The window capacity and the burn rate still use every ledger that phax can reach, from every repository and from pruned runs.

## The 60-phase minimum

An estimate needs at least 60 sized phases from this repository. Below that number, the verdict is `thin-history`, the report says how many phases it has, and no table is printed. phax still reads and shows the windows. A new repository gets its first estimate once it has run enough phases of its own.

## Reading the table

Each row is a phase, priced at the model that routing actually picks for it on this machine. P10, P50 and P90 are in **API-list dollars**, which is what the same tokens would cost at Claude's list prices. That is not what your subscription bills, but it is the measure in which the windows are expressed.

P50 is the middle outcome. One phase in ten costs less than P10, and one in ten costs more than P90. The `run-level` row is the compliance review, shown when the review is enabled and routed to Claude Code. The `run` row is the range of the whole run. It is not the sum of the phase rows, because phases rarely all land at P90 together.

## Interactive phases

No agent builds a phase that the plan declares interactive with `**Mode:** interactive`. Instead, phax runs a read-only first turn, and when you resume, a read-only closing turn. The estimate sizes those turns alone, so your own time at the stop is not in it. A hold (`phax run --hold`) belongs to a run and not to the plan, so the estimate never sizes one and does not mention it.

The estimate sizes an interactive phase from the past interactive phases of this repository. A past phase counts as a sample when its ledger has at least one first-turn or closing-turn entry, and when its turns cost at least the minimum that a headless sample needs. That rule keeps out the codex and mistral-vibe phases, which cost nothing in a ledger that covers Claude Code only. It also keeps out a first turn that started no session. The estimate needs at least 3 such samples. It reprices each sample's tokens at the phase's own model, weights the samples by recency with a half-life of 30 days, and reads them at P10, P50 and P90.

- **Its own row.** The phase appears in the table at its place in the plan, and `--json` carries `mode: "interactive"` on it. A line below the table says so.
- **The run range.** The run's P10, P50 and P90 add the figures of the interactive phases, quantile by quantile, to the fitted range of the headless phases and the run level. Adding quantiles treats the turns as fully correlated, which widens the range a little.
- **The scenarios.** Each interactive phase spends its own P50 or P90 at its place in the plan. The headless phases share what is left of the run's figure, and the run level stays on the last phase.
- **Few samples.** With 3 samples, P10 and P90 are the minimum and the maximum, unless one sample is much older than the others and so weighs less. With more samples, the quantiles interpolate between them.
- **Not estimated.** The `Not estimated:` line names a phase with fewer than 3 samples as `too few past interactive phases`. It names a phase on another provider as `other-provider`, and a phase on a model with no list price as `no-list-price`.
- **The fit leaves turn costs out.** The regression behind the headless rows is trained on the `phase`, `fix` and `handoff` entries only, so neither a closing turn nor a phase of turns alone distorts it. Below the 60-phase minimum, no phase is listed, and that includes the interactive ones.

## How the windows are read

By default, phax sends Claude Code one minimal probe. The probe is the fixed prompt `Reply with: ok`, sent on the cheapest Claude model, at low effort, from a temporary directory. It never sees the plan. The probe spends one small request, and Claude Code reports both windows, five-hour and seven-day, in its rate-limit event.

phax never reads Claude Code's credentials, its Keychain item or its OAuth usage endpoint, because Claude Code authenticates the probe itself. If Claude Code is signed in with an API key rather than a subscription, there are no windows, and the verdict is `no-subscription`.

### `--no-probe`

`--no-probe` spends no request, because phax uses the last rate-limit sample in your cost ledgers instead. The report says how old that sample is, as in `Subscription (last sample, 42 min old — usage since then is not counted)`. The numbers leave out whatever you used since that sample, in a run or interactively, so an old sample makes the windows look better than they are.

## Window capacity

Claude Code reports a window as a percentage used, not in dollars, so phax converts it. It looks at the ledgers of the last 28 days, and compares the API-list cost that each Claude Code invocation ran with how far the window's percentage rose meanwhile. That gives `≈ $37/window` in the example. `$31 left` is that capacity times the part of the window that remains.

phax recalibrates the capacity on every estimate, so the capacity follows your plan tier. A window with no usable samples in the last 28 days is shown as `not calibrated`. When you use Claude interactively during a run, the percentage rises faster than the run's cost alone explains. The capacity then errs low, and the forecast leans towards predicting a pause.

The forecast plays both the P50 and the P90 run forward from now, at your recent burn rate. The burn rate is in API-list dollars per agent hour, over the last 30 days. The forecast notes when a window would run out and when it resets.

## Verdicts

| Verdict | Meaning | What to do |
| --- | --- | --- |
| `fits` | No pause, even at P90. | Start the run. |
| `risky` | Fits at P50; at P90 a window may run out. | Start now and accept a possible pause, or start after the named reset. |
| `wait` | A window runs out even at P50. | Start after the reset the P50 line names. |
| `thin-history` | Fewer than 60 sized phases from this repository. | Keep running plans until the history grows. |
| `no-subscription` | Claude Code uses an API key: no windows to fit. | Read the estimate; there is no window to wait for. |
| `windows-unavailable` | The windows could not be read; the reason is given. | Retry, or use `--no-probe` to read the last sample. |
| `uncalibrated` | A window's capacity or the burn rate had no recent samples. | Read the estimate; the verdict returns once recent runs have ledgers. |

The verdict is a report and not a gate, because `phax run` does not read it.

## What is not estimated

- Plan extraction, the plan auditor and the interactive code review (`phax review-code`), because their streams are not in the ledgers.
- Phases routed to OpenAI Codex or Mistral Vibe, and the quotas of those providers.
- A phase on a Claude model with no list price, which is a model that you added to providers.json.
- The compliance review, when it is routed to another provider or when the history holds none.

The `Not estimated:` line names each phase that is left out, with its reason. The phase is also left out of the run total and of the verdict.

## Exit codes

- `0`: a report was printed, whatever the verdict.
- `1`: the deterministic parser cannot read the plan. Run `phax plans lint` to see every finding.
- `2`: `phax.json`, `model-routing.json` or `providers.json` is invalid.
- `10`: the run registry is corrupt.
- `12`: a plan under `docs/plans/` fails artifact validation.
