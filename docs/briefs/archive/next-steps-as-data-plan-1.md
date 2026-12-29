Write the phax plan "Next steps shape and refusals" for the approved spec `docs/specs/2612221348-next-steps-as-data.md`.
It is the first of two plans, so it carries `completes-spec: false`.

Read the whole spec, including its sidecar, then `docs/briefs/next-steps-coverage.md` and
`tests/fixtures/nextSteps/coverage.json`. These points are settled, so do not reopen them:

- **The operator's verdicts in §9b** and **everything §10 lists as settled**. Two verdicts have no requirement of
  their own in §5, and this plan carries both. With q-schema `all-lines`, every message line on stderr gets a
  `$schema` as its first key. With q-terminal `contract`, each command's `--json-schema` entry says whether the
  command hands the terminal to a session.
- **The non-goals of §7.** No phase edits `NEXT_STEPS.md`.
- **The coverage file is the oracle.** No phase edits it, except to remove `suggestedByRefusals` as described below. A
  phase that disagrees with it stops and says so in its handoff.

## What this plan takes, and what it leaves

It takes the step shape and everything that phax already says in a sentence today:

- the step, its rendering, its publication, and `next` on every error line (§5.1 to §5.6, §5.11 to §5.13, §5.24 to
  §5.27);
- every remedy and follow-up that names a phax command, in every command family (q-scope `every-command`), with the
  refusals file (§5.35) and the removal of `suggestedByRefusals`;
- the answers the spec names one by one: the paused, stopped and review_open outcomes of `run`, `resume` and `do`, with
  `resume-instructions.md` (§5.7 to §5.9), `artifact decide` (§5.10), `review-code --headless` (§5.14 to §5.19), and
  `finding fix` with its warning (§5.20 to §5.23).

It leaves to the second plan the other answers of the coverage file, the four published documents that gain `next`
(§5.36), the list of commands that suggest nothing (§5.30), and the acceptance criteria that compare the whole coverage
file with the code (§5.28, §5.29 and §5.31 to §5.33). The states that this plan builds must already match the coverage
file, because the second plan reuses them. Say in the preamble which criteria of §8 this plan covers and which it
leaves, so that each one belongs to exactly one plan. Between the two releases, an answer that has no `next` yet simply
has no such key. It must not answer `[]`, which would claim that nothing follows.

If this is too long for one run, say so as an open question with the cut you recommend, rather than writing very large
phases.

## What to settle

Read the code that §1 names on today's main first. Then settle these points, and record each in
`## Technical arbitrations`:

1. **Where a step is built.** Name the module that owns the shape and the modules that build the steps of each state.
   `src/domain/whatsNext.ts` already has a `NextStep` of `{ title, detail, command }`, with `command` a shell string.
   Say whether it is replaced, and what happens to its titles and details in the text. A step is never parsed back out
   of a sentence.
2. **How a refusal carries its steps.** About ninety source files write a `help:` line, and many of them name a phax
   command. Say how a failure hands its steps to the runner without changing `fields`, how a failure that has none is
   told apart from one that nobody looked at, and how `failWithFollowUps` carries steps instead of strings. The
   compiler or a test must notice a new declared error that says nothing.
3. **What stays in the sentence.** `fields.message` keeps its sentence, and §5.11 renders the text from the steps. Say
   how the text form avoids giving the same command twice, once in the message and once in the rendered step.
4. **The refusals file.** `phax --json-schema` lists several hundred pairs of a command and a declared error, and many
   errors are shared by most commands. The spec asks for one entry per pair. Say how the file stays readable, for
   example with a reference to a shared entry like the coverage file's `sameAs`, and how one error with several
   situations is written. Like the coverage file, it holds declarations only and no total. Say how a test holds the
   code to it, both ways.
5. **The directory of a step.** §5.2 asks that a step run from the directory where the command ran. Say what happens
   for a command that must run in the main checkout when phax was called in a phase worktree, since the review-stop
   document carries a `cwd` and the step does not.
6. **The message-line format.** Say whether the five lines share one format id or have one each, what that adds to the
   schemas package, and what it does to tests and tools that read stderr. Search the whole test tree for the readers.
7. **The interrupt notes** (exit 130), which §10 leaves open. Pick the smaller change and say why.

## Order and phases

Work core to surface: the shape and its rendering, the runner and the message lines, then one command family at a time,
then the docs. The repository must work between two phases. A phase that gives steps to a family also removes the
strings they replace, so that the same command never has two sources at the end of a phase.

The refusals file grows with the families. Say which phase creates it and which one makes it complete, because the test
that every declared error has an entry can only pass at the end. `suggestedByRefusals` is removed in that last phase,
and `tests/fixtures/nextSteps/coverage.json` is in that phase's planned files.

If one phase sets a pattern that several later phases repeat, you may declare a stop for review right after it. Declare
none by default.

Each acceptance phase must apply what the last runs taught:

- Before its commit, the phase removes its markers locally, confirms that each test fails for the reason its criterion
  names, and restores the markers. The handoff records each observed failure. A frozen test can be fixed only by
  restarting the run.
- A stub gives today's behaviour and is reachable from production code. One that throws, or that only a test uses,
  fails the acceptance test for the wrong reason or is reported by knip.
- A frozen test of a run builds the run's state the way `phax run` writes it.
- Tests start child processes only through `tests/helpers/boundedSpawn.ts`. Under `noUncheckedIndexedAccess`, use an
  explicit `if (x === undefined) throw`, not `!`.
- A phase that changes a message searches the whole test tree for its old text and updates it in the same phase.

## Constraints

- **Phase models.** Follow the model policy of the planning doctrine: `claude-sonnet-5-6` by default, and
  `claude-opus-5-6` where the phase designs something new. The installed phax is 0.52.0.
- **Guard lifts.** Follow the `guard-lifts` skill, and list in a `## Guard lifts` section the exact entries that the
  operator merges on main before `phax run`: the new format ids and every module that enters the schemas closure. No
  phase edits a protected path.
- **Schema policy.** `next`, `approval` and `$schema` are required keys, with no optional field and no shim.
  `resumeCommand` and `fixHint` are removed, not kept beside `next`.
- **Release.** Main is open on 0.53.0. `docs/upgrading.md` gets a 0.53.0 section that names the removed keys, the new
  `next` key and the `$schema` of the message lines. `docs/json-output.md` is the page of §11.
- **Security.** A step never puts a value from a provider's answer or from a repository file into an `argv` unless phax
  has already checked it, as a run name, a phase id, a finding id or a path is. The rendered text shell-quotes every
  argument that needs it, so that a path with a quote or a space cannot change the command a person pastes.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config, and no
  phase runs a real provider.
- **Commands.** Every command a phase names is allowed by the Required commands, `security.agentCommands` or the
  `standard` gate profile, which verifies every phase. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each phase that
  changes a help string. Help strings, refusals and docs follow the write-docs skill.
- **Skills.** Claude Code protects `.claude/`. If a phase writes a `.claude/skills/…` file, list it in that phase's
  planned files and say in the preamble that the run needs `--allow-skill-edits`.
