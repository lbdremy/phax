Write the phax spec `freehand-harness`: the harness an agent works in becomes a choice of its own, beside the model.
Today the model decides the provider and the provider decides the harness (Claude Code, Codex, Vibe). The spec adds
Freehand, a minimal harness, as a second choice for a frontier model, and starts with an experiment that measures it
against the provider's own CLI through the same gate.

## Why

The operator, 2026-12-07, after reading the Freehand paper (Microsoft Research and three universities, arXiv
2612.02442, a preprint not yet peer-reviewed; https://microsoft.github.io/FreeHand/). Its claim: the presets a harness
adds (prompts that prescribe a workflow, a fixed tool suite and timeouts, compaction at a threshold) help weaker models
and hold frontier models back. Freehand gives the model a ~200-word description of the runtime, one bash tool whose
timeout the model sets, and a conversation history it edits itself. Against Codex, Claude Code and Gemini CLI it scored
higher in all 11 settings, +5.1 points on average at 49% lower cost; with lower-tier models the first-party harnesses
won again, by 5 to 7 points.

The operator's reading: minimise the provider's harness, maximise the codebase's. phax already holds its guarantees
after the agent's turn (the gate that must exit green, the fix loop, the reconciliation of touched against planned
files, the handoff, the records), and none of them depends on how the agent worked. If the paper holds on phax's own
tasks, a minimal harness inside a phase would be as good and cheaper. `phax do` (one intent, one list of files, one
gate) is the purest case of it.

## What phax has today, to read first

- The routing from a phase's model to a provider and its CLI (`src/app/executePlan.ts`, the providers' adapters in
  `src/infra/providers/`): the harness is a consequence of the model, never chosen.
- `docs/briefs/secure-mode-sandbox.md`: `srt` (Anthropic's sandbox-runtime) around gate steps and around an agent
  process that has no sandbox of its own (Vibe's). Freehand would sit where Vibe sits.
- `docs/specs/2612071712-phax-do.md`: the one-phase run without a plan.
- What a run already measures: the gate's outcome per attempt (`docs/briefs/archive/gate-attempt-records.md`), the fix loop's rounds, the
  cost ledger, the reconciliation's deviations (`file-reconciliation.json`).
- `docs/briefs/single-provider.md`: how far a job may run on another provider, and the routing by level.

## What Freehand offers (its README and docs, 2026-12-07)

- MIT, Python 3.10+, alpha; `uv tool install freehand-ai`. https://github.com/microsoft/FreeHand
- Headless: `freehand -p -` reads the task on stdin, `--json` writes one event per line on stdout, `-c` or
  `--resume <id>` continues a session (what the fix loop and the handoff need).
- Providers: OpenAI Responses (a ChatGPT plan's sign-in, or an API key), Anthropic Messages (**an API key only**:
  "Claude subscriptions cannot be used"), any OpenAI-compatible Chat Completions endpoint.
- **No sandbox and no approval prompt**: commands run as the user; a `pre_bash` hook sees each command first; the
  README says to draw the boundary around it.
- `AGENTS.md` and project skills are loaded only in a folder the user has trusted.

## The direction (the operator's, 2026-12-07)

1. **The harness is chosen, not deduced.** A model and a harness, the provider's CLI by default.
2. **Frontier models only.** Claude and Codex are the trials. Mistral is not one: not a frontier model, and the paper
   finds lower-tier models do better in their first-party harness.
3. **The sandbox comes from phax.** The Freehand process runs under `srt`, as Vibe does in `secure-mode-sandbox`.
4. **Measure before building.** The same tasks, the same gate, the provider's CLI against Freehand, for each model:
   the gate green on the first attempt, the fix loop's rounds, cost, wall time, the touched files outside the plan.
   The spec follows only if the numbers say so.

## Questions for the spec

- **Which tasks.** Phases already run, replayed at their start commit from their records, so both harnesses face the
  same task and the same gate; how many, and of what size.
- **Cost comparable on both sides.** Claude through Freehand bills an API key while the provider's CLI may run on a
  subscription; compare tokens priced at list price on both sides, not what was paid.
- **The key never passes through phax.** Freehand keeps its credentials in `~/.freehand/auth.json` or the
  environment; phax reads neither, as it never reads the Keychain.
- **phax's own guides.** phax adds its prompt to the agent's (the phase's instructions, the skills, the handoff
  commands). That is a harness too: does the experiment also run with phax's prompt cut to what the gate does not
  already hold?
- **The phase prompt and the handoff through bash.** Whether the `phax handoff` commands are reachable as they are, and
  what Freehand's `--json` events give the records (tokens, cost, the commands run).
- **An alpha, pinned.** Which version, and what phax does when its event format changes.
