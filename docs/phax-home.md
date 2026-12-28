# The phax home

The phax home is the one directory that holds phax's own files for the whole machine. It is `~/.phax`, unless the `PHAX_HOME` environment variable names another directory. This page is for an operator who wants a second phax configuration beside the daily one, for example to try a release candidate or a branch under test. It is also for a CI machine whose phax files live outside the CI user's home.

## A second configuration

```bash
export PHAX_HOME=$HOME/.phax-next
phax agent setup providers --yes     # writes $HOME/.phax-next/providers.json
phax validate                        # home:    /Users/me/.phax-next (PHAX_HOME)
phax run --plan plan.md              # Claude Code, Codex and Vibe still use their own sign-ins
```

## What the home holds

```
$PHAX_HOME/            # ~/.phax when PHAX_HOME is unset
  config.json          # the global config layer
  providers.json       # provider enablement
  model-routing.json   # routing table (absent: the built-in table)
  telemetry.json       # telemetry switch
  <daily telemetry journals>
  <state root>         # registry.json, runs/, worktrees/, archive/, locks/, records/, …
                       # when no config layer names state.root
```

`phax report` reads the telemetry journals of the current home.

There is no fallback and no migration. When `PHAX_HOME` is set, a file that its directory does not hold takes its built-in default. phax never reads the copy in `~/.phax`. phax does not copy anything from `~/.phax` into a new home either, so an empty or missing home behaves like a fresh install.

## What never moves

`PHAX_HOME` moves nothing that belongs to a provider or to you. These stay under your user's home, whether the variable is set or not:

- The providers' own homes, stores and sign-ins, in `~/.claude`, `~/.codex` and Vibe's home.
- The skills installed at user scope under `~/.claude`.
- The `~` that phax writes in a pull request body.

Do not change `HOME` to get a second phax configuration, because the provider CLIs keep their sign-ins under it.

## The variable's rules

`PHAX_HOME` is an absolute path to a directory. It may name a directory that does not exist yet, which phax creates when it first writes there. phax refuses these values with exit 2, which is the exit code of config validation:

- An empty value.
- A relative path. That includes a `~/…` that your shell did not expand, which happens when you quote it, as in `'~/phax-ci'`.
- An existing path that is not a directory.

```
$ PHAX_HOME='~/phax-ci' phax run --plan plan.md
PHAX_HOME must be an absolute path to a directory, got "~/phax-ci"
```

An empty or relative value is refused as soon as phax decodes its program variables. An existing path that is not a directory is refused slightly later, when the program runs its preflight. Either way, the refusal comes before the command runs or reads any phax state. Help, `--version`, `--usage`, `--json-schema` and `phax completions` do not check the variable. So a shell that sources completions starts cleanly, while the next real command fails.

With `--json`, the refusal is one `refused` message line on stderr. The line names the variable as its `source` and its `path`:

```
$ PHAX_HOME='~/phax-ci' phax run --plan plan.md --json
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"~/phax-ci\"","exit":2}
```

See [Message lines on stderr](json-output.md#message-lines-on-stderr) for the shape of a `refused` line.

## Which home is in use

When the home comes from `PHAX_HOME`, a command says so once on stderr:

```
phax home: /srv/ci/phax (PHAX_HOME)
```

With `--json`, the same text is a `note` message line on stderr, and stdout is unchanged. See [Machine answers](json-output.md). Help, `--version`, `--usage`, `--json-schema` and `phax completions` print no notice. Nothing is printed either when the home is the default one.

`phax validate` names the home in both cases, with its source:

```
$ PHAX_HOME=/srv/ci/phax phax validate
✓ config is valid (project: acme)
  home:    /srv/ci/phax (PHAX_HOME)
  project: /work/acme/phax.json
  local:   (none)
  global:  /srv/ci/phax/config.json

$ phax validate
✓ config is valid (project: acme)
  home:    /Users/me/.phax (default)
  …
```

`phax validate --json` carries it as `"home": { "path": "/srv/ci/phax", "from": "PHAX_HOME" }`, where `from` is `PHAX_HOME` or `default`.

## Where runs go

The state root holds everything about runs: the run registry, `runs/`, `worktrees/`, `archive/`, the locks, and the authoring and decision records. The run registry is `registry.json`, which `phax ls`, `resume` and every command that names a run look up. phax chooses the state root in this order, with the weakest first:

1. The built-in `~/.phax`.
2. `PHAX_HOME`, when it is set.
3. An explicit `state.root` in any config layer, whether `phax.json`, `phax.local.json` or the home's `config.json`.

An explicit `state.root` always wins. phax reads it as written, with `~` standing for your user's home. So a repository that writes `"state": { "root": "~/.phax" }` keeps its runs in `~/.phax` under a moved home too. To keep its runs separate, override `state.root` in a more personal layer. `phax init` does not write `state.root`, so a new project follows `PHAX_HOME`.

## Inside a run

The agent sessions of a run inherit the environment of the `phax run` or `phax resume` that starts them, including `PHAX_HOME`. So when a session runs a phax command, that command reads the same home. Resume a run under the home it started with. With the default state root, `phax resume` under another home does not find the run at all.

The home and the state root are separate. An explicit `state.root` moves only the run registry and the run state, never the home's files. So every home whose layers name the same `state.root` shares one registry and sees the same runs. A run resumed under another home then uses that home's `config.json`, `providers.json` and routing.
