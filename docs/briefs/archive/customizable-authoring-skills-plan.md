Write the phax plan "Customizable authoring skills" for the approved spec
`docs/specs/2612271038-customizable-authoring-skills.md`. It is the spec's only plan, so it carries
`completes-spec: true`.

Read the whole spec, including its sidecar, and its brief `docs/briefs/customizable-authoring-skills.md`. These points
are settled, so do not reopen them:

- **The operator's three verdicts of 2026-12-27 in §9b.** q-scope is `repo-only`, q-place is `phax-folder`
  (`.phax/doctrine/<kind>.md`), and q-floor is `security-only`.
- **Everything §10 lists as settled**, its constraints, and the non-goals of §7. No phase edits `NEXT_STEPS.md`.

This plan takes every requirement of §5, every surface of §6 and every criterion of §8, with the §11 docs page. Read
the code that §1 names on today's main first. Then settle these points, and record each in
`## Technical arbitrations`:

1. **One source for the contract.** An installed contract skill teaches the Markdown layout, and a headless prompt
   must not carry it. Say how both come from one text, so that a rule is written once: for example, marked blocks in
   the skill file that the prompt builder leaves out, or parts that a generator assembles. A headless prompt that
   silently loses a rule because a marker moved must fail a test.
2. **The triage.** Every line of the five skills that sessions follow today ends up in exactly one of the contract,
   the Markdown layout or the default doctrine. Say where the plan or a phase writes that triage so that a reviewer
   can check it, and what a test can check mechanically: at least that each rule the spec's §5.7 names is in the
   contract, that the security floor is in the three contracts that carry it, and that no contract names a section
   or a principle id of a default doctrine.
   Rewriting is allowed where a sentence mixes a rule and an advice. Losing either is not.
3. **The names** of the default doctrine skills, and what `phax skills install` does for `phax-decide-spec` and
   `phax-decide-plan`, whose text is nearly all doctrine.
4. **The resolver.** One use case resolves the doctrine for the five kinds of work, for the working tree and for a
   tree in git (the review, at the run's base). Say what it does with a symbolic link and with a file outside the
   repository, and keep today's review protections (§5.13, §5.14). `src/app/resolveDoctrine.ts` and
   `resolveReviewSkill` in `src/app/reviewCode.ts` are replaced, not wrapped.
5. **The records.** Say which persisted formats change, whether each one freezes its current shape under
   `src/schemas/history/`, and where the revision and the code-review records take the new field. A format that moves
   gets its `next` snapshot and its behaviour-corpus cases in the same phase, because the coverage test checks them.
6. **The generated blocks.** `pnpm gen:model-catalog` writes the catalog and the model policy into one skill file
   today. Say how it writes them into two.
7. **Everything else that names the skills or their paths**: the README, `AGENTS.md`, the docs pages, the docs site,
   the help strings, the npm package's file list, the tests that pin skill text, and the messages that say
   `review skill:`. The previous run just added one, `review skill: the one this session started with`.

## Order and phases

Work core to surface, and keep each phase small enough for one agent turn: the split of each skill, the resolver, each
session that uses it, the records, `phax skills install`, then the docs. The repository must keep working between two
phases: a phase never leaves a session without its contract or without a doctrine. If one run is too long to be
sensible, say so as an open question with the cut you recommend, rather than writing very large phases.

Each acceptance phase must apply what the last runs taught:

- Before its commit, the phase removes its markers locally, confirms that each test fails for the reason its criterion
  names, and restores the markers. The handoff records each observed failure. A frozen test can be fixed only by
  restarting the run.
- A stub gives today's behaviour and is reachable from production code. One that throws, or that only a test uses,
  fails the acceptance test for the wrong reason or is reported by knip.
- Tests start child processes only through `tests/helpers/boundedSpawn.ts`. Under `noUncheckedIndexedAccess`, use an
  explicit `if (x === undefined) throw`, not `!`.
- A phase that changes a message searches the whole test tree for its old text and updates it in the same phase.

## Constraints

- **Phase models.** The installed phax 0.51.0 checks the models at run start and does not know `claude-sonnet-5-6` or
  `claude-opus-5-6`. Use `claude-sonnet-5-5` and `claude-opus-5-5`, with an `**Assignment reason:**` line where
  `plans lint` would warn. Splitting the skills is judgement work, so give it to `claude-opus-5-5`.
- **Skill files.** Claude Code protects `.claude/`. List every `.claude/skills/…` file that a phase writes, new ones
  included, in that phase's planned files. The run is started with `--allow-skill-edits`. Say so in the preamble.
- **Guard lifts.** Follow the `guard-lifts` skill, and list in a `## Guard lifts` section the exact entries that the
  operator merges on main before `phax run`, frozen history shapes included. No phase edits a protected path.
- **phax's own repository.** Its habits stay the default doctrine. No phase creates a `.phax/doctrine/` file at the
  repository's root: the tests write theirs in a temporary repository.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config, and no
  phase runs a real provider.
- **Commands.** Every command a phase names is allowed by the Required commands, `security.agentCommands` or the
  `standard` gate profile, which verifies every phase. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each phase
  that changes a help string. Help strings, refusals and docs follow the write-docs skill.
