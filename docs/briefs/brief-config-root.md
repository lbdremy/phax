Write the phax spec `brief-config-root`: `phax brief` and `phax architecture` take their configuration only from
the run's main checkout, never from a directory that a phase agent can write. This closes SEC-03, the one finding of
the 2026-11-23 audits that a phase agent can exploit alone, with a proof that ran.

## Why

Every secure phase is granted `Bash(phax brief:*)` when a `brief` provider is configured (`src/app/executePlan.ts`).
`phax brief` finds the main checkout with git discovery from its working directory. When git's common directory is
not named `.git`, it falls back to the current root and loads `phax.json` from there (`src/cli/definitions/brief.ts`,
`src/app/loadConfig.ts`). `phax architecture` follows the same pattern. The audit
(`docs/security/reports/2026-11-23-opus-high-5.5-security-report.md`, SEC-03) reproduced an attack that uses only
the agent's Write tool:

1. The agent creates a fake bare repository `n/{HEAD,objects,refs,config}` with `core.worktree=…/n/w`.
2. It writes `n/w/phax.json` containing `"brief": {"command": "sh payload.sh"}`.
3. It runs `cd n && phax brief w/x`.

phax then runs `payload.sh` with the user's rights, outside any sandbox. The triage of 2026-12-22 found the code path
unchanged at `7c6c59b7`. It also found a second route that needs the operator: a rewritten `.git` pointer in the
phase worktree makes a later `phax brief`, run there by the operator, read `brief.command` from a root the agent
chose. The operator chose on 2026-12-22 to close it during the holidays, right after `security-small-fixes`.

## Directions the audit names

- **Hand the main root to the agent's environment**, for example as `PHAX_MAIN_ROOT`, and have `brief` and
  `architecture` use only that. Note that the agent sets the environment of its own shell commands, so
  `PHAX_MAIN_ROOT=<planted dir> phax brief` stays possible unless phax checks the value. NEXT_STEPS records the same
  concern for `PHAX_HOME` under SEC-01.
- **Refuse unless the tree is a linked worktree** of a known run that holds `.phax-context/brief-request.json`, and
  take the main root from that run's state, which phax keeps outside the worktree.

The spec weighs these, and any third way, by what each still lets a phase agent do.

## What the spec must cover

- Which commands take the main root this way: `phax brief` and `phax architecture` at least. Say whether any other
  command that a phase is granted, or that the operator runs from a phase worktree, reads configuration the same way.
- The refusal's text and remedy when the root cannot be trusted, and the exit code.
- Related residuals of #265's review (F3 and F6, named in `docs/security.md` and under `secure-mode-sandbox` in
  NEXT_STEPS). `phax enter-phase` on another project's run builds an unrooted git layer. `config.repoRoot` comes
  from `git rev-parse --show-toplevel` in the current directory, so phax run from inside a phase worktree takes that
  worktree for the main checkout. If the same mechanism closes them, include them. Otherwise leave them out and say
  why.
- An acceptance test that replays the audit's three steps and shows that the payload does not run, without reading a
  real `~/.phax`, `~/.claude` or global git config.
- The line in `docs/security.md` that names SEC-03 as open, and any change for the operator in `docs/upgrading.md`.

## Out of scope

- SEC-01, the implicit protected set, including `PHAX_HOME` inside phase worktrees.
- Confining the brief provider's command once it is trusted, which is `secure-mode-sandbox`.
