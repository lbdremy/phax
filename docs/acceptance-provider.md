# Acceptance provider

An acceptance provider is the program that judges the tests of an acceptance phase and of the phase that passes it. This page is the protocol it follows. To write the plan that uses it, see [Acceptance phases](acceptance-phases.md).

## Configure a provider

Add an `acceptance` key to `phax.json`, `phax.local.json` or `~/.phax/config.json`; the highest of the three layers that declares it wins:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "acceptance": { "command": "node scripts/acceptance-verdicts.mjs" }
}
```

`command` is split on spaces and run without a shell, in the phase worktree, with a fixed 120-second limit. The block holds `command` and nothing else. Without it, `phax plans lint` reports an error on the `acceptance` check for every acceptance phase, and `phax run` and `phax resume` refuse the plan with exit 11 ("Acceptance preflight failed"). Neither spawns the provider.

The agent is never granted the provider. It runs only from phax, at the gate, so the agent learns a verdict from the fix prompt.

## The request

At the gate of an acceptance phase and of the phase that passes it, after every configured step passed, phax writes one JSON document to the provider's stdin and saves it as `checks-attempt-NN.acceptance-request.json` beside the attempt's log. For the acceptance phase, phase-03 of the `publish` plan [in the plan guide](acceptance-phases.md#write-an-acceptance-first-plan) (`authored`):

```json
{
  "$schema": "https://docs.phax.run/schemas/acceptance-request/<release>.json",
  "verdict": "authored",
  "phase": "phase-03",
  "acceptancePhase": "phase-03",
  "base": "3f2a91c…",
  "files": ["tests/e2e/publish.test.ts"]
}
```

For the passing phase (`passed`) the document adds `acceptanceCommit`, the commit the acceptance phase recorded:

```json
{
  "$schema": "https://docs.phax.run/schemas/acceptance-request/<release>.json",
  "verdict": "passed",
  "phase": "phase-04",
  "acceptancePhase": "phase-03",
  "base": "3f2a91c…",
  "acceptanceCommit": "8be04d7…",
  "files": ["tests/e2e/publish.test.ts"]
}
```

`base` is the acceptance phase's base commit on both variants. Commits are full object names, and `files` holds the acceptance test files in declaration order. The provider reads the working tree, which is the phase's own, before the commit.

## The answer

The provider prints a `gate-report` on stdout, and phax judges it like any report step. The report is saved as `checks-attempt-NN.report-SS.json`, SS being the acceptance step's position: the number of configured steps the attempt fires, plus one.

- **Pass.** Exit 0 with `"outcome": "checked"` and no finding.
- **Findings.** Any finding fails the step and goes to the fix prompt:

  ```json
  {
    "$schema": "https://docs.phax.run/schemas/gate-report/<release>.json",
    "outcome": "checked",
    "findings": [
      {
        "id": "acceptance-changed:tests/e2e/publish.test.ts:publishing refuses a red gate",
        "rule": "After the acceptance phase, only the expected-failure markers may change in an acceptance test file",
        "location": { "file": "tests/e2e/publish.test.ts", "lines": [12, 12] },
        "message": "toEqual({ refused: \"gate\" }) became toEqual({ refused: \"tests\" }) since the acceptance commit",
        "related": [],
        "guide": null
      }
    ],
    "review": []
  }
  ```

- **Refusal.** `"outcome": "refused"` with a `reason` and a `remedy` stops the phase with no fix attempt and exits 4. `phax resume` runs the gate again. The next steps of a refused acceptance step also name the `--skip-acceptance` correction in [When an acceptance test cannot pass](acceptance-phases.md#when-an-acceptance-test-cannot-pass).
- **Provider error.** A provider that cannot be spawned, runs past 120 seconds, or prints something that is not a `gate-report` with a `$schema` fails the step as a broken step.

phax records the step under the `acceptance` surface in the phase's `gate-attribution.json`. A `phax.json` gate step cannot claim that surface.

## An example provider

[`examples/vitest-acceptance/`](../examples/vitest-acceptance/) is a Vitest provider that phax's own repository declares as `node examples/vitest-acceptance/main.mjs`. It lives in the repository only: no package ships it, so copy it and adapt it to your runner.

- **`authored`.** Every test the acceptance test files add or modify since `base` must carry `.fails` and must run: a `skip`, `todo`, `only`, `skipIf` or `runIf` on the test or an enclosing `describe`, or a test with no function, is a finding, since such a test passes both verdicts and never judges the code. A deleted test and an unchanged test are never findings, and an acceptance test file that does not parse is one finding.
- **`passed`.** No `.fails` is left in the acceptance test files, and each file's syntax tree, with its markers removed, equals its tree at `acceptanceCommit`. Removing the markers is the only change allowed; the finding for any other change names the first test that differs.

It compares syntax trees, not text, so reformatting, re-indenting, trailing commas, quote style and comments never change its answer. A request it cannot read is refused with a reason and a remedy.
