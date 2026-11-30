---
status: Draft
date: 2026-11-30
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Environment variables enter through the CLI's declared input

## 1. Context

Every input a phax command reads is declared on its contract and decoded by the command runner before `run`: positional args, flags, stdin and env. The command library already supports `env`: a command that declares it gets `environment: A, B` after its help, and the conformance cases `env-strip` and `env-reject` cover it. The program also declares `options` (--verbose, --trace), which are decoded once and handed to every command.

No phax command declares `env`. The variables phax reads go around that surface:

- PHAX_HOME is read from the app layer by resolvePhaxHome, which decodes it through a schema (unset, or a path starting with `/`) and then stats the path. About fifteen places call it: the program's home guard and notice, the layer wiring, the run, resume, validate and report definitions, and inside loading config, loading routing and the project context. An invalid value refuses every command but `phax completions` with exit 2 and `PHAX_HOME must be an absolute path to a directory, got "<value>"` before anything is read. Under --json the refused line has `source: "command"` and the command's words as its path. Help, --version, --usage, --json-schema and completions do not check it. When the variable chose the home, a command prints `phax home: <path> (PHAX_HOME)` once on stderr.
- SHELL is read by `phax shell` (defined with the session commands) inside its run, undeclared. It falls back to `bash` only when SHELL is unset; an empty SHELL gives an empty executable.
- PHAX_VIBE_SPAWN_TIMEOUT_MS is read by the Vibe adapter with Number(): `abc` gives NaN. Node treats a value above 2147483647 ms as 1 ms.
- GIT_COMMITTER_NAME, GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL are read raw by the git adapter, in git's own order before `git config`. CLAUDE_CONFIG_DIR, CODEX_HOME (provider store roots) and VIBE_HOME (Vibe's accept-edits override) are read the same way. The brief does not list these last three.

Separately, several adapters hand the whole process environment to a child (agent sessions, the shell, git, the usage CLI). This is inheritance, not reading a variable. NO_COLOR is read by the command library's own process I/O.

`phax --json-schema` prints a catalogue whose command entries hold name, input, stdin, output and errors. Neither a command's env nor the program's options appear there. The usage spec (`phax --usage`) has no environment node.

Ground read:

- `src/app/phaxHome.ts` — resolvePhaxHome reads process.env (its default argument) and stats the path on every call, from the app layer.
- `src/schemas/phaxHome.ts` — PHAX_HOME schema: unset, or a string starting with `/`; the directory check is left to the resolution point.
- `src/cli/definitions/program.ts` — homeGuard and homeNotice each call resolvePhaxHome; HOME_FREE = {completions}; guard refusal exit 2, expected "PHAX_HOME: an absolute path to a directory"; program options are --verbose and --trace.
- `src/cli/commandLibrary/contract/command.ts` — Inputs.env exists; GuardedCall carries words and options only; Program.options is decoded once and handed to every run; the guard is asked before any source is decoded.
- `src/cli/commandLibrary/commander/run.ts` — A command's declared env is decoded from io.env after args, flags and stdin; program options are decoded once.
- `src/cli/commandLibrary/commander/commanderAdapter.ts` — A command that declares env gets `environment: A, B` after its help.
- `src/cli/commandLibrary/contract/catalogue.ts` — --json-schema command entry holds name, input, stdin, output, errors: no env, and no program options.
- `src/cli/commandLibrary/contract/usage.ts` — The usage spec writes program options as global flags and the root's `about`; there is no environment node.
- `src/cli/commandLibrary/contract/messages.ts` — The refused line: kind, source (args|flags|env|stdin|command), path, expected, text, exit.
- `src/cli/definitions/sessions.ts` — `phax shell` reads process.env["SHELL"] ?? "bash" in its run, undeclared; an empty SHELL gives an empty executable.
- `src/infra/providers/mistralVibe.ts` — PHAX_VIBE_SPAWN_TIMEOUT_MS read with Number(), no schema; VIBE_HOME reached through vibeAcceptEditsOverridePath(process.env, homedir()).
- `src/infra/git.ts` — GIT_COMMITTER_NAME, GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL read raw (trimmed, non-empty wins) before git config.
- `src/infra/providerStoreRoots.ts` — CLAUDE_CONFIG_DIR and CODEX_HOME read from process.env; the brief does not list them.
- `tests/unit/architecturalGuards.test.ts` — "one phax home resolution point" pins the PHAX_HOME read to src/app/phaxHome.ts.
- `docs/phax-home.md` — The variable's rules, the refusal text and exit 2, the home-free commands, the notice.
- `docs/json-output.md` — The Contracts section describes what a catalogue entry holds.

## 2. Problem

An agent learns how to call phax from --help, --json-schema and the usage spec. None of them mentions PHAX_HOME, even though it moves every file phax reads and writes. An agent that runs `phax run --json-schema` cannot find out that this variable exists.

The value is also decoded about fifteen times per call, from the app layer, which reads ambient process state itself. Tests have to defend against the real environment and the real ~/.phax instead of passing in a home. The architectural guard that keeps one resolution point holds that point on the wrong side of the boundary.

Other variables are worse. A non-numeric PHAX_VIBE_SPAWN_TIMEOUT_MS becomes NaN, and a very large one fires after 1 ms. Neither is refused. An empty SHELL launches nothing. The git and provider variables skip any schema.

The rule "decode external input through a schema at the boundary" is applied to flags and stdin, but not to the environment.

## 3. Product goal

Every environment variable phax reads is either part of the CLI's declared input or decoded through a schema where the other tool it mirrors is wrapped. Variables phax owns are declared at the program boundary and decoded once per call. They show up in help, --json-schema and the usage spec, and an invalid value is refused before the command reads anything. Everything inside a command receives the decoded value and never reads the process environment.

> A variable phax reads is a declared input, decoded once at the edge, or it is not read.

## 4. Terminology

- **program variable** — An environment variable phax itself defines and every command reads (except the home-free calls): PHAX_HOME and PHAX_VIBE_SPAWN_TIMEOUT_MS.
- **command variable** — An environment variable one command declares on its own input. Here: SHELL on `phax shell`.
- **mirrored variable** — A variable defined by another tool, which phax reads only to follow that tool's own order: GIT_COMMITTER_NAME, GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME.
- **home-free call** — A call that neither decodes nor checks the program variables: `phax completions`, help (--help, -h, `phax help`), --version, --usage and --json-schema.
- **environment handover** — Passing the process environment, whole or adjusted, to a child process (an agent session, a shell, git, the usage CLI). It is not a variable read and keeps its current behavior.
- **variable read** — Source code that takes the value of a named variable from the process environment.

## 5. Functional requirements

### 5.1 Program variables are declared input

The system SHALL declare PHAX_HOME and PHAX_VIBE_SPAWN_TIMEOUT_MS as the program's environment input, which every command but `phax completions` reads.

### 5.2 Root help lists the program variables

WHEN `phax --help` runs THE system SHALL list each program variable with its description and its default under an Environment heading.

### 5.3 Command help lists what the command reads

WHEN `phax <command> --help` runs THE system SHALL list on the help's environment line every variable that command reads, the program variables included.

### 5.4 The contract carries the environment

WHEN `phax --json-schema` or `phax <command> --json-schema` runs THE system SHALL give each command's entry an `env` key holding the JSON Schema of every variable that command reads, or null when it reads none.

### 5.5 The usage spec names the program variables

WHEN `phax --usage` runs THE system SHALL name each program variable with its description in the root's help text.

### 5.6 Decoded once, from the runner's environment

The system SHALL decode the program variables once per call, from the environment handed to the command runner, and SHALL give the decoded values to the guard, the notice and the command, which never read a program variable from the process environment.

### 5.7 Invalid PHAX_HOME is refused as today

IF PHAX_HOME is set to an empty value, a path not starting with `/`, or an existing path that is not a directory THEN the system SHALL refuse every command but `phax completions` with exit 2 and the text `PHAX_HOME must be an absolute path to a directory, got "<value>"`, before the command reads anything.

### 5.8 A variable refusal names its variable

WHEN the system refuses a call because of a program variable and --json is given THE system SHALL write a `refused` line whose `source` is `env` and whose `path` is the variable's name.

### 5.9 Home-free calls ignore the program variables

WHEN a home-free call runs THE system SHALL neither decode nor check the program variables, so no value of theirs refuses it.

### 5.10 The moved-home notice is kept

WHILE PHAX_HOME chose the home THE system SHALL print `phax home: <path> (PHAX_HOME)` once on stderr for every command the guard lets through, and never for a home-free call.

### 5.11 An invalid Vibe timeout is refused

IF PHAX_VIBE_SPAWN_TIMEOUT_MS is set to anything but a whole number from 1 to 2147483647 THEN the system SHALL refuse every command but `phax completions` with exit 2 and a text naming the variable and its value, before the command reads anything.

### 5.12 A valid Vibe timeout bounds the session

WHILE PHAX_VIBE_SPAWN_TIMEOUT_MS holds a valid value THE system SHALL end a Vibe session still running after that many milliseconds as timed out.

### 5.13 `phax shell` declares SHELL

WHEN `phax shell` opens a shell THE system SHALL start the program named by its declared SHELL variable, or `bash` when SHELL is unset or empty.

### 5.14 Mirrored variables pass a schema

The system SHALL decode every mirrored variable through a schema and keep today's precedence, where a set, non-empty value (after trimming, for the git identity variables) wins over its fallback.

### 5.15 No variable read outside the allowed places

IF a source file outside the guard's named allowed list contains a variable read THEN the architecture audit SHALL fail and name that file.

## 6. Surface

### cli: phax --help — indicative

Summary: Running `phax --help` now lists the environment variables phax reads, with what each one does and its default.

before:

    Options:
      -V, --version   output the version number
      --verbose       Print human-readable progress and system events
      --trace         Write structured JSONL trace events to the run folder
      …

after:

    Options:
      -V, --version   output the version number
      --verbose       Print human-readable progress and system events
      --trace         Write structured JSONL trace events to the run folder
      …

    Environment:
      PHAX_HOME                    The directory phax uses as its home (default: ~/.phax)
      PHAX_VIBE_SPAWN_TIMEOUT_MS   End a Vibe session after this many milliseconds (default: no limit)

### cli: phax shell --help — indicative

Summary: A command's help now names every environment variable that command reads, including the ones every command reads.

before:

    Open a shell in the final worktree
    …
    (no environment line)

after:

    Open a shell in the final worktree
    …

    environment: PHAX_HOME, PHAX_VIBE_SPAWN_TIMEOUT_MS, SHELL

### api: phax <command> --json-schema — normative

Summary: Each command's contract now carries an `env` key with the schema of every environment variable the command reads, or null when it reads none.

before:

    $ phax shell --json-schema
    {
      "name": ["shell"],
      "input": { … },
      "stdin": null,
      "output": { … },
      "errors": [ … ]
    }

after:

    $ phax shell --json-schema
    {
      "name": ["shell"],
      "input": { … },
      "stdin": null,
      "env": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "PHAX_HOME": { "type": "string", "description": "…" },
          "PHAX_VIBE_SPAWN_TIMEOUT_MS": { "type": "string", "description": "…" },
          "SHELL": { "type": "string" }
        },
        "required": []
      },
      "output": { … },
      "errors": [ … ]
    }

    $ phax completions --json-schema | jq .env
    null

### cli: PHAX_HOME refusal — normative

Summary: An invalid PHAX_HOME is refused with the same text and exit code as before, and the `--json` refusal now names the variable as its source.

before:

    $ PHAX_HOME='~/phax-ci' phax validate --json
    {"kind":"refused","source":"command","path":["validate"],"expected":"PHAX_HOME: an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"~/phax-ci\"","exit":2}

after:

    $ PHAX_HOME='~/phax-ci' phax validate --json
    {"kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"~/phax-ci\"","exit":2}

    $ PHAX_HOME='~/phax-ci' phax run --plan plan.md
    PHAX_HOME must be an absolute path to a directory, got "~/phax-ci"
    $? = 2

### cli: PHAX_VIBE_SPAWN_TIMEOUT_MS refusal — indicative

Summary: A Vibe timeout that is not a whole number of milliseconds is refused before the command starts, instead of being read as no timeout or an instant one.

before:

    $ PHAX_VIBE_SPAWN_TIMEOUT_MS=abc phax run --plan plan.md
    (runs; the timeout is NaN)

after:

    $ PHAX_VIBE_SPAWN_TIMEOUT_MS=abc phax run --plan plan.md
    PHAX_VIBE_SPAWN_TIMEOUT_MS must be a whole number of milliseconds from 1 to 2147483647, got "abc"
    $? = 2

### file: phax.usage.kdl — indicative

Summary: The usage spec printed by `phax --usage` now names the environment variables phax reads in the root's help text.

before:

    name "phax"
    bin "phax"
    about "phax is verified delegation for AI coding agents: …"
    flag --verbose global=#true help="Print human-readable progress and system events"
    …

after:

    name "phax"
    bin "phax"
    about "phax is verified delegation for AI coding agents: …"
    after_long_help "Environment:\n  PHAX_HOME  The directory phax uses as its home (default: ~/.phax)\n  PHAX_VIBE_SPAWN_TIMEOUT_MS  End a Vibe session after this many milliseconds (default: no limit)"
    flag --verbose global=#true help="Print human-readable progress and system events"
    …

## 7. Non-goals

- NO_COLOR stays the command library's own read in its process I/O; it is not declared.
- Environment handover to child processes (agent sessions, the shell, git, the editor, the usage CLI) is unchanged: what a child inherits, PHAX_HOME included, stays the same.
- No new environment variable, and no config-file counterpart for the Vibe timeout.
- The rules for PHAX_HOME (absolute, a directory or absent, no fallback, no migration) and where the state root goes do not change.
- The guard on reaching the user's home (homedir) and its allowlist keep their intent; only the PHAX_HOME read rule is rewritten.
- No other command declares a command variable; SHELL on `phax shell` is the only one.
- The program options (--verbose, --trace) do not enter the --json-schema catalogue through this change.

## 8. Acceptance criteria

### Root help lists the program variables

Given the built phax, when `phax --help` runs, then the output has an Environment block listing PHAX_HOME and PHAX_VIBE_SPAWN_TIMEOUT_MS, each with a description and a default. (refs §5.1, §5.2)

### Command help lists what the command reads

Given the built phax, when `phax shell --help` and `phax completions --help` run, then the first has an environment line naming PHAX_HOME, PHAX_VIBE_SPAWN_TIMEOUT_MS and SHELL, and the second has no environment line. (refs §5.3, §5.1)

### --json-schema carries env

Given the built phax, when `phax shell --json-schema`, `phax completions --json-schema` and `phax --json-schema` run, then the shell entry's `env` is an object schema whose properties are PHAX_HOME, PHAX_VIBE_SPAWN_TIMEOUT_MS and SHELL with none required, the completions entry's `env` is null, and every command entry in the catalogue equals that command's own --json-schema answer. (refs §5.4)

### The usage spec names the program variables

Given the built phax, when `phax --usage` runs, then the KDL root carries a help text naming PHAX_HOME and PHAX_VIBE_SPAWN_TIMEOUT_MS with their descriptions. (refs §5.5)

### The runner's environment wins

Given a process environment whose PHAX_HOME names directory A, and a command runner handed an environment whose PHAX_HOME names temporary directory B, when `phax validate --json` runs through that runner, then the answer's `home` is `{ "path": B, "from": "PHAX_HOME" }`, and nothing is read from A or from the real ~/.phax. (refs §5.6)

### Invalid PHAX_HOME refused before anything is read

Given PHAX_HOME set in turn to `~/phax-ci`, to an empty value, and to the path of an existing file, when `phax run --plan plan.md` runs, then each call exits 2, stderr reads `PHAX_HOME must be an absolute path to a directory, got "<value>"`, and no run, lock or registry entry is created. (refs §5.7)

### The --json refusal names the variable

Given PHAX_HOME set to `~/phax-ci`, then PHAX_VIBE_SPAWN_TIMEOUT_MS set to `abc` with PHAX_HOME unset, when `phax validate --json` runs, then stderr holds one `refused` line with `source` `env`, `path` `["PHAX_HOME"]` then `["PHAX_VIBE_SPAWN_TIMEOUT_MS"]`, and `exit` 2. (refs §5.8)

### Home-free calls are never refused by a variable

Given PHAX_HOME set to `relative/dir` and PHAX_VIBE_SPAWN_TIMEOUT_MS set to `abc`, when `phax completions zsh`, `phax --help`, `phax --version`, `phax --usage` and `phax --json-schema` run, then each exits 0 and prints no `phax home:` notice. (refs §5.9)

### The moved-home notice prints once

Given PHAX_HOME set to an existing directory D, when `phax ls` runs, then `phax ls --json`, then stderr carries `phax home: D (PHAX_HOME)` exactly once, as a line in the first call and as one `note` line in the second, with stdout unchanged. (refs §5.10, §5.6)

### Invalid Vibe timeouts are refused

Given PHAX_VIBE_SPAWN_TIMEOUT_MS set in turn to `abc`, `0`, `-5`, `1.5`, `` (empty) and `2147483648`, when `phax validate` runs, then each call exits 2 with a text naming PHAX_VIBE_SPAWN_TIMEOUT_MS and the value given, and the value `2147483647` is accepted. (refs §5.11)

### A valid Vibe timeout ends a hanging session

Given PHAX_VIBE_SPAWN_TIMEOUT_MS set to `50` and a fake Vibe executable that never exits, when a phase's Vibe session starts, then the session ends as timed out; with the variable unset, the same session is not ended by phax. (refs §5.12, §5.6)

### `phax shell` uses the declared SHELL

Given a run with a worktree, and SHELL set in turn to `/bin/zsh`, to an empty value, and unset, when `phax shell <run> --json` runs with a fake session layer, then the answer's `executable` is `/bin/zsh`, then `bash`, then `bash`. (refs §5.13)

### Mirrored variables keep their precedence

Given GIT_AUTHOR_NAME set to `  ` with `author.name` configured, GIT_COMMITTER_NAME set to `Ada`, and CODEX_HOME set to `/tmp/codex` with CLAUDE_CONFIG_DIR unset, when the author identity, the committer name and the provider store roots are resolved, then the author name comes from `author.name`, the committer name is `Ada`, the Codex store root is `/tmp/codex`, and the Claude store root is `<user home>/.claude`. (refs §5.14)

### The audit catches a stray variable read

Given the source tree as shipped, then the same tree with a file under src/app that reads `process.env["X"]`, when `pnpm audit:architecture` runs, then it passes on the shipped tree and fails on the second one, naming the src/app file. (refs §5.15)

## 9. Open questions

### q-env-source — Where are the program variables declared?

- program-env — A program-level `env` source in the command library, decoded once after the command is located and before the guard, then handed to the guard, the notice and every run (as program options are) — abandons: a small library change: a new gain with its own conformance cases
- per-command-env — `env` declared on every command, sharing one schema — abandons: decoding once: the guard runs before a command's sources are decoded, so the guard and notice keep their own read of PHAX_HOME
- leave — Leave PHAX_HOME read as today, behind its resolution point — abandons: the declared contract: PHAX_HOME stays invisible to --help, --json-schema and the usage spec

Recommendation: program-env — Only this option gives one decode, before the guard, visible in the contract. Its cost is one library gain, and conformance cases bound it the same way they bounded program options.

### q-dir-check — Where does the check that an existing PHAX_HOME is a directory run?

- edge-probe — At the edge, right after the decode and before the guard, through a synchronous directory probe the program's edge supplies — abandons: keeping every side effect behind an Effect port: one synchronous stat sits beside the command library's process I/O, named in the guard's allowed list
- port-check — Behind the FileSystem port, inside each command's Effect — abandons: refusing before the command reads anything: the refusal lands after the command's sources are decoded and after the notice, and every command must run the check

Recommendation: edge-probe — r-home-refusal requires the refusal before anything is read, and docs/phax-home.md promises it. A single named probe at the edge is a smaller loss than moving the refusal later for every command.

### q-mirrored — How are the mirrored variables (GIT_*, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME) read?

- in-adapter — Each is decoded through a schema in the adapter that wraps its tool, and the guard names those adapters in its allowed list — abandons: an exception-free guard: the rule becomes 'no variable read outside the boundary, except these named adapters', and these variables stay out of --json-schema
- declared — Each is declared in the program's env and passed to its adapter through the layers — abandons: a contract limited to what phax owns: help and --json-schema list variables phax only mirrors, and every adapter that reads one takes it as a construction parameter, which touches every test layer that builds it

Recommendation: in-adapter — These variables belong to git and the providers, which document them. phax only follows their order. A named exception that still passes through a schema closes the actual defect (raw reads) without growing phax's contract with other tools' variables.

### q-usage-spec — How does the usage spec show the program variables?

- root-help-note — A help text on the root (for example after_long_help) naming each variable and its description — abandons: a machine-readable node: a usage-spec consumer reads the variables only as prose
- per-command-note — The same note in every command's help in the spec — abandons: brevity: the same two lines repeat in some sixty commands
- usage-silent — Nothing in the usage spec; --json-schema is the only machine contract — abandons: the usage spec's completeness: docs and completions generated from it stay silent on a variable that moves the whole home

Recommendation: root-help-note — The usage format has no environment node, so prose is the only option, and the root is where program-wide input belongs. --json-schema already carries the machine-readable shape.

### q-entry-env — In --json-schema, do the program variables appear in each command's entry or once at the top of the catalogue?

- merged — Each command's `env` holds the program variables and its own variables (null for completions) — abandons: stating it once: PHAX_HOME repeats in every command entry of the catalogue
- top-level — A top-level `env` beside `exits`, and a command entry holds only its own variables — abandons: the rule that a command's entry is everything needed to call it: `phax run --json-schema` stays silent on PHAX_HOME

Recommendation: merged — An agent usually asks for one command's contract, and a catalogue entry promises everything needed to call that command. Repetition in a generated document costs nothing to maintain.

### q-vibe-timeout — What becomes of PHAX_VIBE_SPAWN_TIMEOUT_MS? Only tests/e2e/vibeSecure.test.ts uses it. That suite calls runVibeAgent in-process and sets process.env to kill a hanging Vibe turn after 240000 ms. No operator uses it and no doc names it.

- remove — Drop the variable. The spawn timeout becomes an option of runVibeAgent that the test passes in memory, and production keeps no limit — abandons: an operator capping a hanging Vibe session from outside, which nobody does today
- public — Declare it on the commands that start a Vibe session, decoded as a whole number from 1 to 2147483647 — abandons: a minimal public contract: a test knob becomes a permanent promise in help, --json-schema, docs and validation

Recommendation: remove — It is a test seam, so it belongs in the test. If an operator limit on hung sessions is ever needed, it is a provider-wide setting in phax.json, not a Vibe-only variable.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The PHAX_HOME refusal text and exit 2 do not change. Under --json the refused line moves from source `command` to source `env`, with the variable's name as its path.
- The home-free calls are `phax completions`, help, --version, --usage and --json-schema. They decode and check no program variable.
- PHAX_VIBE_SPAWN_TIMEOUT_MS accepts a whole number from 1 to 2147483647. Anything else set, including an empty value, is refused with exit 2. Unset means no limit.
- SHELL is declared on `phax shell` only, and an empty value falls back to `bash`. The brief's `phax sessions shell` is the `phax shell` command.
- Environment handover to child processes is not a variable read and keeps its behavior.
- The CLI command's surface keeps NO_COLOR as the library's own read.

Left open:

- The five questions in §9.
- How the decoded home reaches loading config, loading routing, the project context and the layer wiring: a parameter, or a service provided where the layers are built. Either way it is a value, never a new read of the process environment.
- Whether the usage CLI call and completions take the environment from the runner's I/O, or appear in the guard's allowed list for their handover.

Constraints:

- Every change under the command library is a library gain and carries its conformance case: the program env decoded once and handed to guard, notice and run; a refusal with source `env`; program env skipped for home-free calls; the catalogue's `env` key; a configurable refusal exit, if the plan needs one to keep exit 2.
- No back-compat shims: the PHAX_HOME resolution point's default read of the process environment goes away, and nothing keeps it as an optional fallback.
- Tests never read the real ~/.phax or the real process environment. The decoded home and environment are injected.
- The architectural guard is the operator's (protected). The plan names the allowed list the rewritten guard needs (the command library's process I/O and env decode, the edge directory probe if q-dir-check chooses it, the mirrored-variable adapters if q-mirrored chooses in-adapter, and the handover sites) and leaves the guard's code to the operator.
- The layer rules hold: no file in the app, domain or CLI definition layers reads the process environment once this lands.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent or tool author who calls phax from a script and learns its contract from --json-schema, and needs to know which environment variables change a call.

Example: $ phax run --json-schema | jq '.env.properties | keys'
["PHAX_HOME", "PHAX_VIBE_SPAWN_TIMEOUT_MS"]

$ PHAX_HOME=relative phax validate --json
{"kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"relative\"","exit":2}
