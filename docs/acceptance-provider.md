# Acceptance provider

An acceptance provider is the program that judges the tests of an acceptance phase, and the tests of the phase that passes it. This page describes the protocol that the provider follows. To write the plan that uses it, see [Acceptance phases](acceptance-phases.md).

## Configure a provider

Add an `acceptance` key to `phax.json`, `phax.local.json` or `~/.phax/config.json`. When more than one of these layers declares it, the highest layer wins:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "acceptance": { "command": "node scripts/acceptance-verdicts.mjs" }
}
```

phax splits `command` on spaces and runs it without a shell, in the phase worktree. The run has a fixed limit of 120 seconds. The block holds `command` and nothing else.

When the block is missing, `phax plans lint` reports an error on the `acceptance` check for every acceptance phase. `phax run` and `phax resume` also refuse the plan with exit 11, which they report as "Acceptance preflight failed". Neither command spawns the provider.

The agent is never granted the provider. The provider runs only from phax, at the gate, so the agent learns a verdict from the fix prompt.

## The request

phax sends the request at the gate of an acceptance phase and at the gate of the phase that passes it, once every configured step has passed. It writes one JSON document to the provider's stdin, and it saves the same document as `checks-attempt-NN.acceptance-request.json`, beside the attempt's log. The first example is the request for an acceptance phase, whose verdict is `authored`. The phase is phase-03 of the `publish` plan [in the plan guide](acceptance-phases.md#write-an-acceptance-first-plan):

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

The request for the passing phase has the verdict `passed`. It adds `acceptanceCommit`, which is the commit that the acceptance phase recorded:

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

On both variants, `base` is the base commit of the acceptance phase. Commits are given as full object names. `files` holds the acceptance test files, in the order the plan declares them. The provider reads the phase's own working tree, before the commit.

## The answer

The provider prints a `gate-report` on stdout, and phax judges it like the report of any report step. phax saves the report as `checks-attempt-NN.report-SS.json`. SS is the position of the acceptance step, which is the number of configured steps that the attempt fires, plus one.

- **Pass.** The provider exits 0 with `"outcome": "checked"` and no finding.
- **Findings.** Any finding fails the step, and the finding goes to the fix prompt:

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

- **Refusal.** The report has `"outcome": "refused"` with a `reason` and a `remedy`. The refusal stops the phase with no fix attempt, and phax exits 4. `phax resume` runs the gate again. When an acceptance step is refused, its next steps also name the `--skip-acceptance` correction, which [When an acceptance test cannot pass](acceptance-phases.md#when-an-acceptance-test-cannot-pass) describes.
- **Provider error.** The step fails as a broken step when the provider cannot be spawned or runs past 120 seconds. It fails the same way when the provider prints something that is not a `gate-report` with a `$schema`.

phax records the step under the `acceptance` surface, in the phase's `gate-attribution.json`. A gate step in `phax.json` cannot claim that surface.

## An example provider

[`examples/vitest-acceptance/`](../examples/vitest-acceptance/) is a provider for Vitest. phax's own repository declares it as `node examples/vitest-acceptance/main.mjs`. It lives in the repository only, because no package ships it, so copy it and adapt it to your test runner. It checks each verdict as follows.

- **`authored`.** Every test that the acceptance test files add or modify since `base` must carry `.fails`, and it must run. So a test with no function is a finding. A test is also a finding when a `skip`, `todo`, `only`, `skipIf` or `runIf` sits on it or on a `describe` that encloses it. Such a test passes under both verdicts, so it never judges the code. A deleted test or an unchanged test is never a finding. When an acceptance test file does not parse, that file is one finding.
- **`passed`.** No `.fails` may be left in the acceptance test files. Each file's syntax tree, once its markers are removed, must also equal its tree at `acceptanceCommit`. Removing the markers is the only change allowed. When a file has any other change, the finding names the first test that differs.

The provider compares syntax trees, not text. So reformatting, re-indenting, trailing commas, quote style and comments never change its answer. When it cannot read a request, it refuses the request with a reason and a remedy.
