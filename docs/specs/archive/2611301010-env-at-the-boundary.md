---
status: Completed
date: 2026-11-30
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-11-30
  baseline: a216612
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

Every environment variable phax uses is part of the CLI's declared input: PHAX_HOME is declared on the program, and every other variable on the commands that read it. Each is decoded once per call at the boundary and shows up in help, --json-schema and the usage spec. An invalid value is refused before the command runs or reads any phax state. Everything inside a command receives the decoded value and never reads the process environment. phax does not read a variable just to predict what another tool will do; it asks that tool.

> A variable phax reads is a declared input, decoded once at the edge, or it is not read.

## 4. Terminology

- **program variable** — An environment variable phax itself defines and most commands consume, declared once on the program and read by every call except the home-free ones. PHAX_HOME is the only program variable.
- **command variable** — An environment variable declared on the command that reads it: SHELL, which backs `--shell` on `phax shell`, and CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME on every command that can start a provider session.
- **tool-owned variable** — A variable defined by another tool that phax would need only to predict what that tool does: GIT_COMMITTER_NAME, GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL. phax does not read it. It asks the tool.
- **program preflight** — A check the program runs on every call except the home-free ones. It runs after the program variables and the command's sources are decoded, and before the command's own check and its run. It may refuse the call.
- **home-free call** — A call that neither decodes nor checks the program variables, and runs no program preflight: `phax completions`, help (--help, -h, `phax help`), --version, --usage and --json-schema.
- **environment handover** — Passing the process environment, whole or adjusted, to a child process (an agent session, a shell, git, the usage CLI). It is not a variable read and keeps its current behavior.
- **variable read** — Source code that takes the value of a named variable from the process environment.

## 5. Functional requirements

### 5.1 PHAX_HOME is declared program input

The system SHALL declare PHAX_HOME as the program's environment input, which every command but `phax completions` reads.

### 5.2 Root help lists the program variables

WHEN `phax --help` runs THE system SHALL list each program variable with its description and its default under an Environment heading.

### 5.3 Command help lists what the command reads

WHEN `phax <command> --help` runs THE system SHALL list on the help's environment line every variable that command reads, the program variables included.

### 5.4 The contract carries the environment

WHEN `phax --json-schema` or `phax <command> --json-schema` runs THE system SHALL give each command's entry an `env` key holding the JSON Schema of every variable that command reads, or null when it reads none.

### 5.5 The usage spec declares PHAX_HOME as an environment setting

WHEN `phax --usage` runs THE system SHALL write PHAX_HOME as a root `config` prop that is read only from the environment (`scope="env"`), with its help and the default note `~/.phax`.

### 5.6 The usage spec places each command variable on its command

WHEN `phax --usage` runs THE system SHALL write each command variable on its command: as the `env` of the flag it backs, or, for a variable without a flag, as a note in the command's help.

### 5.7 The usage spec passes the linter

The usage spec phax prints SHALL pass `usage lint` under usage 7.4.1.

### 5.8 Decoded once, from the runner's environment

The system SHALL decode the program variables once per call, from the environment handed to the command runner, and SHALL give the decoded values to the guard, the program preflight, the notice and the command, none of which reads a program variable from the process environment.

### 5.9 Command variables are decoded once with the command's sources

The system SHALL decode a command's variables once per call, with its other sources, from the environment handed to the command runner, and SHALL hand the decoded values to whatever the command uses, which never reads them from the process environment.

### 5.10 Invalid PHAX_HOME is refused before the command runs

IF PHAX_HOME is set to an empty value, a path not starting with `/`, or an existing path that is not a directory THEN the system SHALL refuse every command but `phax completions` with exit 2 and the text `PHAX_HOME must be an absolute path to a directory, got "<value>"`, before the command runs or reads any phax state.

### 5.11 The program preflight runs between the decode and the command

WHEN a call's program variables and command sources are decoded THE system SHALL run the program preflight before the command's own check and its run, and SHALL ask neither of them when the preflight refuses.

### 5.12 A variable refusal names its variable

WHEN the system refuses a call because of a program variable and --json is given THE system SHALL write a `refused` line whose `source` is `env` and whose `path` is the variable's name.

### 5.13 Home-free calls ignore the program variables

WHEN a home-free call runs THE system SHALL neither decode nor check the program variables, so no value of theirs refuses it.

### 5.14 The moved-home notice is kept

WHILE PHAX_HOME chose the home THE system SHALL print `phax home: <path> (PHAX_HOME)` once on stderr, after the program preflight passes, for every command it lets through, and never for a home-free call.

### 5.15 `phax shell` takes --shell, backed by SHELL

WHEN `phax shell` opens a shell THE system SHALL start the program named by `--shell`, else by SHELL, else `bash`, where an empty value counts as unset.

### 5.16 Provider variables are declared on the session commands

The system SHALL declare CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME on every command that can start a provider session, and SHALL locate each provider's store and Vibe's accept-edits override from the decoded values, falling back to the provider's folder under the user's home when a variable is unset or empty.

### 5.17 phax asks git for the identity

WHEN phax needs a repository's author or committer identity THE system SHALL ask git for it, in git's own order (environment, then the author or committer config, then user.*), never reading GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL or GIT_COMMITTER_NAME itself and never guessing from the host.

### 5.18 No identity stays absent

IF git has no identity to give THEN the system SHALL treat the identity as absent, as it does today.

### 5.19 git's refusal is reported

IF git refuses the identity, as it does for an empty GIT_AUTHOR_NAME, THEN the system SHALL report git's refusal instead of falling back to the configured identity.

### 5.20 No variable read outside the allowed places

IF a source file outside the guard's named allowed list contains a variable read THEN the architecture audit SHALL fail and name that file.

## 6. Surface

### cli: phax --help — indicative

Summary: Running `phax --help` now lists PHAX_HOME, the environment variable every command reads, with what it does and its default.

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
      PHAX_HOME   The directory phax uses as its home (default: ~/.phax)

### cli: phax shell --shell <path> — normative

Summary: `phax shell` takes `--shell <path>` to choose the shell, falls back to SHELL and then to bash, and its help names the variables it reads.

before:

    $ phax shell usage-cli
    Opening shell in /…/worktrees/usage-cli      # runs $SHELL, or bash only when SHELL is unset

after:

    $ phax shell --help
    Usage: phax shell [options] <run>
    …
    Options:
      --shell <path>   The shell to open (env: SHELL, default: bash)
    …

    environment: PHAX_HOME, SHELL

    $ SHELL=/bin/zsh phax shell usage-cli --shell /bin/fish
    Opening shell in /…/worktrees/usage-cli      # runs /bin/fish

### cli: phax run --help — indicative

Summary: The help of a command that can start a provider session names the provider variables it reads.

before:

    …
    (no environment line)

after:

    …

    environment: PHAX_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME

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
          "SHELL": { "type": "string" }
        },
        "required": []
      },
      "output": { … },
      "errors": [ … ]
    }

    $ phax run --json-schema | jq '.env.properties | keys'
    ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "PHAX_HOME", "VIBE_HOME"]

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

    $ PHAX_HOME=/etc/hosts phax run --plan plan.md
    PHAX_HOME must be an absolute path to a directory, got "/etc/hosts"
    $? = 2

### file: phax.usage.kdl — normative

Summary: The usage spec printed by `phax --usage` declares PHAX_HOME as an environment setting, `--shell` with its SHELL fallback, and notes the provider variables on the commands that read them.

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
    config {
      prop "home" scope="env" help="The directory phax uses as its home" default_note="~/.phax" {
        env "PHAX_HOME"
      }
    }
    flag --verbose global=#true help="Print human-readable progress and system events"
    …
    cmd "shell" help="Open a shell in the final worktree" {
      flag "--shell <path>" env="SHELL" help="The shell to open (default: bash)"
      …
    }
    cmd "run" … {
      after_long_help "Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME …"
      …
    }

## 7. Non-goals

- NO_COLOR stays the command library's own read in its process I/O; it is not declared.
- Environment handover to child processes (agent sessions, the shell, git, the editor, the usage CLI) is unchanged: what a child inherits, PHAX_HOME included, stays the same.
- No new environment variable. Nothing replaces the removed PHAX_VIBE_SPAWN_TIMEOUT_MS: no operator limit on Vibe sessions and no config-file counterpart.
- The rules for PHAX_HOME (absolute, a directory or absent, no fallback, no migration) and where the state root goes do not change.
- The guard on reaching the user's home (homedir) and its allowlist keep their intent; only the environment read rule is rewritten.
- Only `phax shell` (SHELL, behind --shell) and the commands that can start a provider session (CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME) declare command variables.
- The program options (--verbose, --trace) do not enter the --json-schema catalogue through this change.
- Making every use case's preflight return a proof that the use case requires is the separate brief docs/briefs/preflight-proofs.md, not this spec.
- Opening a feature request to usage for a per-command env node is the operator's decision; `unknown_env prefix="PHAX_"` in the usage spec is a later idea, out of scope.

## 8. Acceptance criteria

### Root help lists the program variable

Given the built phax, when `phax --help` runs, then the output has an Environment block listing PHAX_HOME with a description and its default `~/.phax`, and no other variable. (refs §5.1, §5.2)

### Command help lists what the command reads

Given the built phax, when `phax shell --help`, `phax run --help` and `phax completions --help` run, then the first has an environment line naming PHAX_HOME and SHELL, the second one naming PHAX_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME, and the third has no environment line. (refs §5.3, §5.1)

### --json-schema carries env

Given the built phax, when `phax shell --json-schema`, `phax run --json-schema`, `phax completions --json-schema` and `phax --json-schema` run, then the shell entry's `env` is an object schema whose properties are PHAX_HOME and SHELL with none required, the run entry's `env` properties are PHAX_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME, the completions entry's `env` is null, and every command entry in the catalogue equals that command's own --json-schema answer. (refs §5.4)

### The usage spec declares PHAX_HOME as a config prop

Given the built phax, when `phax --usage` runs, then the KDL root carries a `config` block with a `prop "home"` whose `scope` is `env`, whose `env` is `PHAX_HOME`, and which has a help text and `default_note="~/.phax"`. (refs §5.5)

### The usage spec places command variables on their commands

Given the built phax, when `phax --usage` runs, then the `shell` command carries a `--shell <path>` flag with `env="SHELL"`, and the help of `run` names CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME. (refs §5.6)

### The usage spec lints clean

Given usage 7.4.1 installed, when `usage lint` runs on the output of `phax --usage`, then it exits 0 with no finding. (refs §5.7)

### The runner's environment wins

Given a process environment whose PHAX_HOME names directory A, and a command runner handed an environment whose PHAX_HOME names temporary directory B, when `phax validate --json` runs through that runner, then the answer's `home` is `{ "path": B, "from": "PHAX_HOME" }`, and nothing is read from A or from the real ~/.phax. (refs §5.8)

### Provider variables come from the runner's environment

Given a process environment with CODEX_HOME set to `/other`, and a command runner handed an environment with CODEX_HOME set to `/tmp/codex`, CLAUDE_CONFIG_DIR set to an empty value and VIBE_HOME set to `/tmp/vibe`, when a command that starts a provider session resolves the provider stores and Vibe's accept-edits override, then the Codex store root is `/tmp/codex`, the Claude store root is `<user home>/.claude`, and the override path is `/tmp/vibe/agents/accept-edits.toml`. (refs §5.16, §5.9)

### Invalid PHAX_HOME refused before the command runs

Given PHAX_HOME set in turn to `~/phax-ci`, to an empty value, and to the path of an existing file, when `phax run --plan plan.md` runs, then each call exits 2, stderr reads `PHAX_HOME must be an absolute path to a directory, got "<value>"`, the command's run never starts, and no run, lock or registry entry is created. (refs §5.10)

### The program preflight sits between the sources and the command's check

Given a program whose preflight refuses, and a command that reads a stdin document and whose own check refuses, when the command is called with a malformed document, then with a well-formed one, then the first call writes the stdin refusal and the preflight is never asked; the second writes the preflight's refusal with its exit, and neither the command's check nor its run is asked. (refs §5.11)

### The --json refusal names the variable

Given PHAX_HOME set to `~/phax-ci`, then to the path of an existing file, when `phax validate --json` runs, then each call's stderr holds one `refused` line with `source` `env`, `path` `["PHAX_HOME"]` and `exit` 2. (refs §5.12)

### Home-free calls are never refused by a variable

Given PHAX_HOME set to `relative/dir`, then to the path of an existing file, when `phax completions zsh`, `phax --help`, `phax --version`, `phax --usage` and `phax --json-schema` run, then each exits 0 and prints no `phax home:` notice. (refs §5.13)

### The moved-home notice prints once, after the preflight

Given PHAX_HOME set to an existing directory D, then to the path of an existing file, when `phax ls` runs, then `phax ls --json`, then with D, stderr carries `phax home: D (PHAX_HOME)` exactly once, as a line in the first call and as one `note` line in the second, with stdout unchanged; with the file, no notice is written. (refs §5.14, §5.8)

### `phax shell` picks --shell, then SHELL, then bash

Given a run with a worktree and a fake session layer, when `phax shell <run> --json` runs with `--shell /bin/fish` and SHELL `/bin/zsh`, then without `--shell` and with SHELL `/bin/zsh`, then with SHELL empty, then with SHELL unset, then with `--shell ""` and SHELL unset, then the answer's `executable` is `/bin/fish`, then `/bin/zsh`, then `bash`, then `bash`, then `bash`. (refs §5.15)

### The identity follows git's own order

Given a repository with `author.name` `Bea`, `user.name` `Cy`, `user.email` set, and isolated global config, when the author identity is resolved with GIT_AUTHOR_NAME `Ada`, then with it unset, then with `author.name` removed, and the committer name is resolved with GIT_COMMITTER_NAME `Dee`, then the author name is `Ada`, then `Bea`, then `Cy`, and the committer name is `Dee`. (refs §5.17)

### No identity is absent, never guessed

Given a repository with no `user.*` or `author.*` config in any scope and no GIT_* identity variable, when the author identity and the committer name are resolved, then both are absent, and no name derived from the host or the account is returned. (refs §5.18)

### git's refusal of an empty name is reported

Given a repository with `author.name` `Bea` configured and GIT_AUTHOR_NAME set to an empty value, when the author identity is resolved, then phax fails with git's refusal and does not return `Bea`. (refs §5.19)

### The audit catches a stray variable read

Given the source tree as shipped, then the same tree with a file under src/app that reads `process.env["X"]`, then the shipped tree with an adapter under src/infra that reads `process.env["CODEX_HOME"]`, when `pnpm audit:architecture` runs, then it passes on the shipped tree and fails on each of the other two, naming the file that reads. (refs §5.20)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-env-source — Where are the program variables declared?

- program-env — A program-level `env` source in the command library, decoded once after the command is located and before the guard, then handed to the guard, the notice and every run (as program options are) — abandons: a small library change: a new gain with its own conformance cases
- per-command-env — `env` declared on every command, sharing one schema — abandons: decoding once: the guard runs before a command's sources are decoded, so the guard and notice keep their own read of PHAX_HOME
- leave — Leave PHAX_HOME read as today, behind its resolution point — abandons: the declared contract: PHAX_HOME stays invisible to --help, --json-schema and the usage spec

Recommendation: program-env — Only this option gives one decode, before the guard, visible in the contract. Its cost is one library gain, and conformance cases bound it the same way they bounded program options.

Decision: program-env — by operator (Rémy Loubradou), 2026-11-30
Why: A program-level variable is one most commands consume; anything else is declared on the command that reads it. PHAX_HOME is the only program variable. Advocate: The strongest case for per-command-env: it uses the env source the library already has, adds no program-level concept, and a shared schema still keeps the declaration in one place. Principles: S1, S4, E0. Reversibility: costly. Revised: none.

### q-dir-check — Where does the check that an existing PHAX_HOME is a directory run?

- edge-probe — At the edge, right after the decode and before the guard, through a synchronous directory probe the program's edge supplies — abandons: keeping every side effect behind an Effect port: one synchronous stat sits beside the command library's process I/O, named in the guard's allowed list
- port-check — Behind the FileSystem port, inside each command's Effect — abandons: refusing before the command reads anything: the refusal lands after the command's sources are decoded and after the notice, and every command must run the check

Recommendation: edge-probe — r-home-refusal requires the refusal before anything is read, and docs/phax-home.md promises it. A single named probe at the edge is a smaller loss than moving the refusal later for every command.

Decision: other — by operator (Rémy Loubradou), 2026-11-30
Why: A program-level preflight slot in the command library, modelled on the per-command `check`: an Effect over the decoded input with the command's services, run after the program variables and the command's sources are decoded and before the command's own check and run; a refusal is a `refused` line (source env, path ["PHAX_HOME"]) with exit 2. The CLI only gives the slot and the order; its body calls an app function (checkPhaxHome) that checks the directory through the FileSystem port, so tests inject adapters and no synchronous stat sits at the edge. Order: program env decoded, command sources decoded, program preflight, command check, run. The moved-home notice is written after the program preflight passes. Abandons refusing before stdin is decoded: the promise becomes 'refused before the command runs or reads any phax state', and docs/phax-home.md says so. The wider move (every use case's preflight returns a proof the use case requires) is the separate brief docs/briefs/preflight-proofs.md, not this spec. Advocate: The strongest case for edge-probe: it keeps the refusal ahead of every decode, as docs/phax-home.md promises today, at the cost of one named stat and no new library slot. Principles: C4, S4, C1, E0. Reversibility: costly. Revised: §3 Product goal, §4 Terminology, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note.

### q-mirrored — How are the mirrored variables (GIT_*, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME) read?

- in-adapter — Each is decoded through a schema in the adapter that wraps its tool, and the guard names those adapters in its allowed list — abandons: an exception-free guard: the rule becomes 'no variable read outside the boundary, except these named adapters', and these variables stay out of --json-schema
- declared — Each is declared in the program's env and passed to its adapter through the layers — abandons: a contract limited to what phax owns: help and --json-schema list variables phax only mirrors, and every adapter that reads one takes it as a construction parameter, which touches every test layer that builds it

Recommendation: in-adapter — These variables belong to git and the providers, which document them. phax only follows their order. A named exception that still passes through a schema closes the actual defect (raw reads) without growing phax's contract with other tools' variables.

Decision: other — by operator (Rémy Loubradou), 2026-11-30
Why: Rule: a variable phax uses is a declared input; a variable phax only reads to predict what another tool will do is not read at all, phax asks the tool. Git identity: phax stops reading GIT_COMMITTER_NAME, GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL and asks git with `git -c user.useConfigOnly=true var GIT_AUTHOR_IDENT` / `GIT_COMMITTER_IDENT` (git's own order: env, author.*, user.*; no guess from the host; exit 128 is 'no identity'; a blank env name is git's refusal, which phax reports instead of falling back). Provider stores: phax itself reads CLAUDE_CONFIG_DIR and CODEX_HOME (transcript capture, records) and VIBE_HOME (the accept-edits override refusal), so they are command variables declared on the commands that start a provider session, decoded once at the boundary and handed to the adapters as values. The architectural rule then has no adapter exception: no process.env read outside the CLI boundary (the command library's process I/O and env decode) and the environment handover sites. Advocate: The strongest case for in-adapter: it is the smallest change. It adds no git subprocess per identity lookup and no new variables on many commands, and every read still passes through a schema. Principles: S2, S4, E0. Reversibility: costly. Revised: §3 Product goal, §4 Terminology, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note, §11 Docs page.

### q-usage-spec — How does the usage spec show the program variables?

- root-help-note — A help text on the root (for example after_long_help) naming each variable and its description — abandons: a machine-readable node: a usage-spec consumer reads the variables only as prose
- per-command-note — The same note in every command's help in the spec — abandons: brevity: the same two lines repeat in some sixty commands
- usage-silent — Nothing in the usage spec; --json-schema is the only machine contract — abandons: the usage spec's completeness: docs and completions generated from it stay silent on a variable that moves the whole home

Recommendation: root-help-note — The usage format has no environment node, so prose is the only option, and the root is where program-wide input belongs. --json-schema already carries the machine-readable shape.

Decision: other — by operator (Rémy Loubradou), 2026-11-30
Why: usage 7.4.1 (latest, 2026-11-23; mise.toml pins 3.5.2) has a `config` block whose `prop` takes `env`, `scope="env"` (never from a file), `help` and `default_note`, rendered by `usage g markdown` as a settings reference; flags and args take `env=`. It has no per-command env node without a flag. So: first upgrade usage to 7.4.1 in mise.toml and CI and keep `usage lint` passing on phax.usage.kdl; PHAX_HOME is a root `config { prop "home" scope="env" help=… default_note="~/.phax" { env "PHAX_HOME" } }`; SHELL becomes a `--shell <path>` flag on `phax shell` with `env="SHELL"` (flag, then SHELL, then bash; an empty value counts as unset); the provider variables are a note in the help of the commands that declare them until usage has a per-command env node. A feature request to usage for a per-command env node is drafted for the operator, who decides whether to open it; `unknown_env prefix="PHAX_"` is noted as a later idea, out of scope. Advocate: The strongest case for root-help-note: it needs no tooling upgrade and no new usage features. One prose block names PHAX_HOME, and --json-schema already carries the machine shape. Principles: S5, S2, E0. Reversibility: costly. Revised: §4 Terminology, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note.

### q-entry-env — In --json-schema, do the program variables appear in each command's entry or once at the top of the catalogue?

- merged — Each command's `env` holds the program variables and its own variables (null for completions) — abandons: stating it once: PHAX_HOME repeats in every command entry of the catalogue
- top-level — A top-level `env` beside `exits`, and a command entry holds only its own variables — abandons: the rule that a command's entry is everything needed to call it: `phax run --json-schema` stays silent on PHAX_HOME

Recommendation: merged — An agent usually asks for one command's contract, and a catalogue entry promises everything needed to call that command. Repetition in a generated document costs nothing to maintain.

Decision: merged — by operator (Rémy Loubradou), 2026-11-30
Why: An agent usually asks for one command's contract, and a catalogue entry promises everything needed to call that command. Repetition in a generated document costs nothing to maintain. Advocate: The strongest case for top-level: PHAX_HOME is stated once, beside `exits`, where the catalogue already keeps program-wide facts, and the catalogue stays smaller. Principles: S1, S5. Reversibility: cheap. Revised: none.

### q-vibe-timeout — What becomes of PHAX_VIBE_SPAWN_TIMEOUT_MS? Only tests/e2e/vibeSecure.test.ts uses it. That suite calls runVibeAgent in-process and sets process.env to kill a hanging Vibe turn after 240000 ms. No operator uses it and no doc names it.

- remove — Drop the variable. The spawn timeout becomes an option of runVibeAgent that the test passes in memory, and production keeps no limit — abandons: an operator capping a hanging Vibe session from outside, which nobody does today
- public — Declare it on the commands that start a Vibe session, decoded as a whole number from 1 to 2147483647 — abandons: a minimal public contract: a test knob becomes a permanent promise in help, --json-schema, docs and validation

Recommendation: remove — It is a test seam, so it belongs in the test. If an operator limit on hung sessions is ever needed, it is a provider-wide setting in phax.json, not a Vibe-only variable.

Decision: remove — by operator (Rémy Loubradou), 2026-11-30
Why: It is a test seam, so it belongs in the test. If an operator limit on hung sessions is ever needed, it is a provider-wide setting in phax.json, not a Vibe-only variable. Advocate: The strongest case for public: an operator whose CI hangs on a Vibe turn could cap it without waiting for a release, and its validation is already specified. Principles: S1, S5. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- PHAX_HOME is the only program variable. Its refusal text and exit 2 do not change. Under --json the refused line moves from source `command` to source `env`, with `["PHAX_HOME"]` as its path.
- An empty or relative PHAX_HOME is refused when the program variables are decoded. An existing non-directory is refused by the program preflight, whose body calls an app function (checkPhaxHome) that checks the directory through the FileSystem port; no synchronous stat sits at the edge. The promise becomes 'refused before the command runs or reads any phax state', and docs/phax-home.md is updated to say so.
- The call's order is: program variables decoded, command sources decoded, program preflight, the command's own check, run. The moved-home notice is written after the program preflight passes.
- The home-free calls are `phax completions`, help, --version, --usage and --json-schema. They decode and check no program variable and run no program preflight.
- PHAX_VIBE_SPAWN_TIMEOUT_MS is removed. The spawn timeout becomes an option of runVibeAgent that tests/e2e/vibeSecure.test.ts passes in memory, and production has no limit.
- SHELL backs a `--shell <path>` flag on `phax shell`, resolved as the flag, then SHELL, then `bash`, where an empty value counts as unset. The brief's `phax sessions shell` is the `phax shell` command.
- CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME are command variables on every command that can start a provider session. They are decoded once at the boundary and handed to the adapters as values.
- phax stops reading GIT_COMMITTER_NAME, GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL and asks git with `git -c user.useConfigOnly=true var GIT_AUTHOR_IDENT` / `GIT_COMMITTER_IDENT`. Exit 128 means 'no identity'. An empty identity name is git's refusal, which phax reports.
- In the usage spec, PHAX_HOME is `config { prop "home" scope="env" help=… default_note="~/.phax" { env "PHAX_HOME" } }`. `--shell` carries `env="SHELL"`. The provider variables are a note in the help of the commands that declare them.
- Environment handover to child processes is not a variable read and keeps its behavior.
- NO_COLOR stays the command library's own read.

Left open:

- How the decoded home reaches loading config, loading routing, the project context and the layer wiring: a parameter, or a service provided where the layers are built. Either way it is a value, never a new read of the process environment.
- Whether the usage CLI call and completions take the environment from the runner's I/O, or appear in the guard's allowed list for their handover.
- The exact list of commands that can start a provider session, and so declare the provider variables.
- How phax tells git's 'no identity' apart from its refusal of an empty name when both end in exit 128 (by git's stderr or otherwise).

Constraints:

- Every change under the command library is a library gain and carries its conformance case: the program env decoded once and handed to the guard, the preflight, the notice and the run; the program preflight slot (an Effect over the decoded input with the command's services, ordered after the sources and before the command's check); a refusal with source `env`; the program env and the preflight skipped for home-free calls; the catalogue's `env` key; a flag backed by a variable, named in help, --json-schema and the usage spec; the root `config` prop for a program variable.
- No back-compat shims: the PHAX_HOME resolution point's default read of the process environment goes away, PHAX_VIBE_SPAWN_TIMEOUT_MS is not read at all, and nothing keeps either as a fallback.
- Tests never read the real ~/.phax or the real process environment. The decoded home and environment are injected, and FileSystem and git adapters are injected where the check runs.
- The architectural guard is the operator's (protected). The plan names the allowed list the rewritten guard needs, with no adapter exception: the command library's process I/O and its env decode, and the environment handover sites. The guard's code is left to the operator.
- The layer rules hold: once this lands, no file in the app, domain, CLI definition or infra adapter layers reads a variable from the process environment.
- usage is upgraded to 7.4.1 in mise.toml and in CI (it is pinned at 3.5.2 today), and `usage lint` passes on phax.usage.kdl.
- The plan drafts a feature request to usage for a per-command env node and leaves it to the operator, who decides whether to open it.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent or tool author who calls phax from a script and learns its contract from --json-schema, and needs to know which environment variables change a call.

Example: $ phax run --json-schema | jq '.env.properties | keys'
["CLAUDE_CONFIG_DIR", "CODEX_HOME", "PHAX_HOME", "VIBE_HOME"]

$ PHAX_HOME=relative phax validate --json
{"kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"relative\"","exit":2}

## 12. Decision log

- 2026-11-30 q-env-source decided program-env — operator (Rémy Loubradou)
- 2026-11-30 q-dir-check decided other — operator (Rémy Loubradou) — revised 7 sections
- 2026-11-30 q-mirrored decided other — operator (Rémy Loubradou) — revised 8 sections
- 2026-11-30 q-usage-spec decided other — operator (Rémy Loubradou) — revised 6 sections
- 2026-11-30 q-entry-env decided merged — operator (Rémy Loubradou)
- 2026-11-30 q-vibe-timeout decided remove — operator (Rémy Loubradou)
