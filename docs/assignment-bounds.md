# Assignment bounds

Assignment bounds let the repository's owner say which model a phase must take when it touches certain files, and at which efforts. phax holds every plan to them twice. `phax plans lint` reports a departure while the plan is drafted, and the start of `phax run` and `phax resume` refuses one before the run is named.

A bound is a floor and a ceiling for one area, not a ranking of models. phax never compares two models. It only checks that a phase takes the bound's model at an effort inside the bound's range.

## Declare the bounds

Declare the bounds as `assignments`, an ordered list in `phax.json`. Each bound names the files it covers, one model and an effort range:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "assignments": [
    {
      "kind": "part",
      "part": "core-decide",
      "model": "claude-opus-5-5",
      "effort": { "min": "medium", "max": "high" }
    },
    {
      "kind": "globs",
      "globs": ["src/*/schemas/**"],
      "model": "claude-sonnet-5-5",
      "effort": { "min": "medium", "max": "high" }
    }
  ]
}
```

- A `part` bound covers the files of an architecture-report part, which it names by the part's `id`. phax reads the part's globs from your [architecture provider](architecture-provider.md), so the bounds use the provider's part ids as names.
- A `globs` bound covers the files that its globs match. The globs use the same dialect as a part's globs. They are POSIX globs relative to the root of the working tree, and only `**`, `*` and `?` are special. A `**` stands for a whole segment.
- `model` is a model id from the catalog. `effort.min` and `effort.max` are efforts of that model, and both are inclusive. The efforts are ordered as the model's `efforts` list in the catalog orders them. When `min` equals `max`, the bound admits one effort.
- The list goes from the most demanding bound to the least demanding one. **The first bound that matches any file a phase plans to create, edit or optionally edit governs it**. When a phase matches no bound, the policy default governs it, which is `claude-sonnet-5-5` at `medium`.
- A phase **conforms** when it takes the governing bound's model, or the default's model, at an effort inside the range.

phax accepts `assignments` in `phax.json` only. When a `phax.local.json` or a `~/.phax/config.json` carries the key, phax refuses that file before it reads any further, with exit 2:

```text
Config validation failed: "assignments" is accepted only in phax.json
  at: /home/ada/.phax/config.json
```

## See the bounds

`phax architecture` lists the bounds after the parts, in the order of the list:

```text
# Architecture — acme-billing

## Parts

### core · decide (`core-decide`)
The pure decision logic.
- `src/core/decide/**`

## Bounds (phax.json `assignments`; the first match governs)
- assignments[0] part core-decide — core · decide (`src/core/decide/**`): claude-opus-5-5, medium–high
- assignments[1] globs `src/*/schemas/**`: claude-sonnet-5-5, medium–high
```

A call scoped to a path, such as `phax architecture src/http/handler.ts`, may show a part bound whose part the report does not carry. It shows that bound as ``(not in this report: run `phax architecture` with no path for its globs)``. When a report of the whole repository lacks the part, it shows `(unresolved: the report has no part core-decide)`.

When no provider is configured, the command prints its one line about the missing provider, then the bounds, and it still exits 1. A part bound cannot be resolved without a provider:

```text
No architecture provider is configured ("architecture" in phax.json): read the architecture from the code and its documentation (README, CLAUDE.md or equivalent) instead and carry on — this is not a failure of the repository.

## Bounds (phax.json `assignments`; the first match governs)
- assignments[0] part core-decide — (unresolved: no architecture provider): claude-opus-5-5, medium–high
- assignments[1] globs `src/*/schemas/**`: claude-sonnet-5-5, medium–high
```

When the provider itself fails, the command prints its one line on stderr and exits 1, and it does not print the bounds.

A headless `phax artifact new plan --headless` session may run `phax architecture` whenever a provider **or** bounds are configured. In that case, its prompt tells it to run the command before it cuts phases and assigns models. The prompt lists no bound, so the planner reads the bounds from the command.

## A departure fails the lint

Suppose that phase-02 of a plan edits `src/core/decide/refunds.ts` and takes the default, which is `claude-sonnet-5-5` at `medium`. The first bound governs the phase, and that bound's model is `claude-opus-5-5`:

```text
$ phax plans lint docs/plans/2610211000-refunds-plan.md
docs/plans/2610211000-refunds-plan.md: 1 error, 0 warnings
error    models     phase-02  claude-sonnet-5-5 / medium: outside assignments[0] (part core-decide: claude-opus-5-5, medium–high) with no **Assignment reason:** line
```

`phax run` and `phax resume` refuse the same error before the run is named, so they leave nothing behind. They exit 11:

```text
Assignment preflight failed: 1 error(s) from the assignment bounds.

  phase-02 (claude-sonnet-5-5/medium):
    - outside assignments[0] (part core-decide: claude-opus-5-5, medium–high) with no **Assignment reason:** line
Check the plan with `phax plans lint docs/plans/2610211000-refunds-plan.md`.
```

To fix the departure, move the phase inside the bound, which here means `claude-opus-5-5` at `medium` or `high`.

## State the departure

A phase may leave its bound when it has a reason. Add an `**Assignment reason:**` line under the phase's model and effort. A headless plan carries the reason as `assignmentReason`.

```markdown
**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The phase only renames a constant across the module; the compiler checks every use.
```

The error then becomes a warning that quotes the reason, and the run starts:

```text
warning  models     phase-02  claude-sonnet-5-5 / medium: outside assignments[0] (part core-decide: claude-opus-5-5, medium–high): "The phase only renames a constant across the module; the compiler checks every use."
```

The reverse is a defect too. A phase may conform to its bound, or take the default where no bound governs, and still carry an `**Assignment reason:**` line. phax reports that phase as `conforms to assignments[0] (…) but carries an **Assignment reason:** line`. When a phase matches no bound and departs from the default without a reason, phax reports a warning, not an error: `no bound governs; departs from the policy default (claude-sonnet-5-5 / medium) with no **Assignment reason:** line`.

## Make the default binding

To make the policy default binding for every file that no earlier bound covers, end the list with a `globs` bound that catches every file:

```json
{
  "kind": "globs",
  "globs": ["**"],
  "model": "claude-sonnet-5-5",
  "effort": { "min": "medium", "max": "medium" }
}
```

Every phase that plans a file then has a governing bound. A departure from that bound without a reason is then an error, not a warning.

## Check the bounds

Decoding checks the shape of every bound. The list must not be empty, each glob must be valid and each kind must be known. Whether a bound's model and efforts exist in the routing catalog is a separate check, which `phax validate`, `phax plans lint` and the run preflight run:

```text
assignments[1].model: claude-sonnet-9 is not in the catalog
assignments[2].effort: min "xhigh" is not an effort claude-sonnet-4-6 offers
assignments[3].effort: min "high" comes after max "medium" for claude-opus-5-5
```

`phax validate` exits 2 on any of them, and it names `assignments[N]` and the field. When the bounds are sound, it prints `N assignment bounds (P part, G globs)`. Lint and the run preflight report one `models` error per invalid bound, and they compare no phase with the bounds until the bounds are fixed. They report a part that the provider does not report in the same way, and also a part bound when there is no provider at all:

```text
assignments[0] (part core-decide): unresolved: the architecture report has no part core-decide; no phase was compared with the bounds
```

## What runs the provider

A part bound needs the architecture provider to resolve its globs. When at least one bound is a `part` bound, `phax plans lint` and the start of `phax run` and `phax resume` run the provider. They run it with the root of the working tree as the working directory and with the main checkout's config. A fresh `phax run` runs it twice, once for the start preflight and once for the re-check as the run is named. `phax resume` runs it once. No other command runs it for the bounds, and an agent session never does.
