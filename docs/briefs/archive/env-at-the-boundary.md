# Brief — environment variables enter through the CLI's declared input, like flags and stdin

Status: landed 2026-11-30 (#285); spec and plan completed. Owner: roadmap session.

## Why

Every input a phax command reads is declared on its contract and decoded by the runner before
`run`: positional `args`, `flags`, `stdin`, and — already in the command library — `env`
(`src/cli/commandLibrary/contract/command.ts`, `Inputs.env`; decoded in
`src/cli/commandLibrary/commander/run.ts`, listed in help as `environment: …`, covered by the
conformance cases `env-strip` and `env-reject`). **No phax command declares `env`.** The variables
phax reads go around that surface:

1. **`PHAX_HOME`.** `resolvePhaxHome()` (`src/app/phaxHome.ts`) reads `process.env` from the app
   layer and decodes it through `src/schemas/phaxHome.ts`, again at each of about fifteen calls:
   the program's guard and notice (`src/cli/definitions/program.ts`), `runLayers.ts`, the `run`,
   `resume`, `validate` and `report` definitions, and inside `loadConfig.ts`, `loadRouting.ts` and
   `projectContext.ts`. The value is schema-checked, but:
   - it is not in `--help`, `--json-schema` or the usage spec, so an agent reading phax's contract
     does not learn that the variable moves the whole home;
   - it is decoded many times instead of once at the boundary, and the app layer reads ambient
     input itself;
   - the architectural guard "one phax home resolution point" (#281,
     `tests/unit/architecturalGuards.test.ts`) pins the read to `src/app/phaxHome.ts`: one point,
     but on the wrong side of the boundary.
2. **`SHELL`.** `phax sessions shell` reads `process.env["SHELL"]` in its definition
   (`src/cli/definitions/sessions.ts`), undeclared.
3. **`PHAX_VIBE_SPAWN_TIMEOUT_MS`.** Read in `src/infra/providers/mistralVibe.ts` with `Number()`
   and no schema: a non-numeric value becomes `NaN`.
4. **`GIT_COMMITTER_NAME`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`.** Read raw in `src/infra/git.ts`,
   following git's own order before `git config`.

`NO_COLOR`, read by the command library's process I/O, is the library's own and stays.

## What to settle

- **A program-level `env` source.** `PHAX_HOME` applies to every command, as the program's
  `options` do. Candidate: a `Program.env` source in the command library, decoded once after the
  command is located and before the guard, handed to the guard, the notice and every `run` (as
  `program` options are). Framed by what each option abandons:
  - program-level `env` — abandons a small library change (a new gain, with its conformance cases);
  - `env` declared on every command — abandons one decode: the guard runs before a command's
    sources are decoded, so the guard would keep its own read;
  - leave it — abandons the declared contract: `PHAX_HOME` stays invisible to `--json-schema`.
- **Threading the home.** Once decoded at the boundary, the resolved `PhaxHome` reaches
  `loadConfig`, `loadRouting`, `projectContext` and the layers as a value (a parameter or a
  service provided by `runLayers`), never by re-reading `process.env`. The directory check
  (`statSync`) is I/O: decide whether it stays in the resolution step at the edge or moves behind a
  port.
- **How the usage spec and `--json-schema` show it.** The usage spec has no standalone environment
  node; settle what it writes (a note in `about`, the root's help, or a per-command `env`) and what
  `--json-schema` carries.
- **The infra variables.** `PHAX_VIBE_SPAWN_TIMEOUT_MS` and the git identity variables are read by
  adapters, not commands. Decide whether they are declared by the commands that reach those
  adapters and passed in, or decoded through a schema where the adapter reads them; the timeout
  needs a schema either way (a positive integer, or refused).
- **The guard.** Rewrite the #281 rule so no `process.env` read exists outside the CLI boundary
  (the command library's process I/O and its `env` decode), with the allowed list named. The guard
  is the operator's to write.

## Constraints

- No back-compat shims; the variable's refusal text and exit 2 stay as `docs/phax-home.md`
  describes them.
- `completions` stays home-free: a shell sourcing completions starts whatever `PHAX_HOME` holds.
- Tests never read the real `~/.phax` or the real environment; the decoded home is injected.
- `src/cli/commandLibrary/` changes are library gains: each carries its conformance case.
