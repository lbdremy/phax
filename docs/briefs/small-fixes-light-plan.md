Write the phax plan "Small fixes light". It has no source spec (`source-spec: null`). It carries six small fixes,
five of them from `NEXT_STEPS.md` "Small follow-ups". None of them needs a decision from the operator, so the plan
has no open question. When two ways are possible, take the one that changes the fewest files, and record it in
`## Technical arbitrations` only if a reviewer would ask why.

phax 0.51.0 is the last release, and 0.52.0 is the open one.

## The six fixes

### 1. `plans lint` takes quoted code for commands

The check that `run-robustness` added warns about every inline code span of two words or more whose first word is
lowercase (`isCommandSpan`, `src/domain/plan/instructionCommands.ts`). The last two plans drew dozens of warnings
from it, and most of them named no command. Real examples that must stop warning: `your rights`, `bare = false`,
`repositoryformatversion = 0`, `is a phase worktree of no run phax knows`, `if (x === undefined) throw`.

Tell a command by its first word: a span is a command only when that word is a program that phax knows. The known
programs are the first words of the plan's Required commands, of `security.agentCommands` and of the gate profile's
commands, plus a short fixed list of common programs (`git`, `gh`, `pnpm`, `npm`, `npx`, `node`, `deno`, `rm`, `mv`,
`cp`, `sed` and the like). `git rm -r old/` and `git mv a b` must still warn when nothing allows them, because they
are why the check exists. A `phax …` span describes behaviour in this repository's own plans, so it does not warn.
The loss is accepted: a program outside both lists is not reported. The check stays a warning.

### 2. `pnpm deno:check` fails, and nothing runs it

`deno check src/cli/main.ts` reports five TS2307 errors, because `.js` specifiers need `--sloppy-imports`. The
script `deno:check` in `package.json` lacks that flag, while the `check` task of `deno.json` has it. Checked on
2026-12-26 on main: with the flag, one real error is left, in `src/cli/definitions/skills.ts`, where
`import.meta.dirname` may be undefined.

Add the flag to the script and fix that error without an assertion or a lint directive. `package.json` is not a
protected path. `.github/workflows/**` is, so no phase edits it: the operator adds the CI step in a pull request of
its own after the merge.

### 3. Nothing shows while Claude Code retries a lost API

Claude Code retries for about three minutes before it fails, and phax prints nothing meanwhile. Its stream carries
one `system`/`api_retry` event per attempt, which `src/schemas/claudeOutput.ts` already decodes with `attempt`,
`max_retries` and `error_status`. Today phax reads those events only once the process has ended.

Print one line per retry while the session runs, for example `provider unreachable, retrying (3/10)`. A rate limit
or an overloaded API must not read as "unreachable", so the wording follows `error` and `error_status`. Leave the
count out when the event lacks it. Read how the calls print today before you choose the route from
`spawnClaude` (`src/infra/providers/claudeCode.ts`) to the output. The line is progress: it goes to stderr, never
into a command's `--json` answer, and it changes neither how a session's outcome is classified nor the stream file.
A line that does not decode is skipped as today. Cover phase sessions first; cover the other Claude calls only if
the same route reaches them. Mistral Vibe and Codex stay out.

### 4. A resumed interactive code review does not name its review skill

On resume, `src/app/reviewCode.ts` answers `skill: null`, and `src/cli/definitions/review.ts` then prints no
`review skill:` line. The session keeps the skill it started with. Print a line that says so on resume. Do not store
the skill in `code-review-session.json`, because that would move a persisted format for one line of text. phax
does not know which skill the session started with, so the line does not name one.

### 5. Two missing tests

- **The provider variables reach the backend.** `tests/integration/providerVariables.test.ts` checks a synthetic
  command only. Add a test through the real program: one provider command, with a `VIBE_HOME` that holds
  `agents/accept-edits.toml`, is refused before any session starts. The test must not be able to reach a real
  provider, even if the refusal regresses.
- **Refused `"NaN"` and `null` documents in the behaviour corpus.** Add refused cases for a non-finite string in a
  `Schema.Number` field and for `null` in an optional key, each on one format that has such a field. No capture
  script remains, so write the expected refusal by hand from what the decoder answers. If CONTRIBUTING.md's section
  on the corpus does not say how to do that, add it there.

### 6. The Vibe secure e2e runs at `low`

At `low`, Mistral Large 4 does not always run the commands that the suite asks for. Move the Vibe pair in
`tests/e2e/helpers/providers.ts` and the plan inside `tests/e2e/vibeSecure.test.ts` to `medium`, which the catalog
lists for this model. Leave the cases that test the levels themselves as they are. No phase runs an e2e test: the
operator's session reruns the suite in review.

## Phases

Use one phase per fix, or join two when they are only tests. Keep each phase small. Write no acceptance pair: each
phase writes its tests with its code. Order them so that fix 1 comes first. No separate docs phase is needed. A
changed help string or refusal follows the write-docs skill, and `docs/upgrading.md` gets an entry under 0.52.0 only
for a change that an operator must act on, which none of these seems to be.

## Constraints

- **Phase models.** The installed phax 0.51.0 checks the models at run start, and it does not know
  `claude-sonnet-5-6`. Use `claude-sonnet-5-5`, and `claude-opus-5-5` only for a phase that needs it. Write an
  `**Assignment reason:**` line where the dev binary's `plans lint` would otherwise warn.
- **No guard lift.** No fix adds a format id, moves a persisted format or edits a protected path. Follow the
  `guard-lifts` skill to confirm it, and say so in the preamble.
- **Lint, knip and types.** No new disable directive, no `!`, no `as` that narrows. An export that only a test or a
  fake uses is reported by knip's production mode. Tests start child processes only through
  `tests/helpers/boundedSpawn.ts`.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config.
- **Commands.** Every command that a phase's instructions name must be allowed by the Required commands,
  `security.agentCommands` or the `standard` gate profile, which verifies every phase.
- No phase edits `NEXT_STEPS.md`.
