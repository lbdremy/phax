# Feature request draft: a per-command environment node for usage

> **Shipped.** usage 7.5.0 has the per-command `env` node
> ([jdx/usage#1689](https://github.com/jdx/usage/pull/1689)). phax now writes one
> `env "NAME" help="<description>"` node per command variable, and the `after_long_help
> "Environment: …"` workaround described below is gone. The draft is kept as a record.

Draft for [jdx/usage](https://github.com/jdx/usage). The operator decides whether to open it,
and in what form. This file is not rendered by the docs site (it is outside
`site/build/sources.ts`'s source list).

## The problem

A command can read an environment variable that backs no flag: phax, for example, reads
`CODEX_HOME` to locate Codex's session store, with no `--codex-home` flag beside it. usage
7.4.1 has two ways to connect a variable to the generated help and KDL spec, and neither
fits:

- A flag or arg's `env=<NAME>` prop. This requires a flag, and the variable then reads as
  that flag's fallback, which is wrong when there is no flag at all.
- The root `config` node, with one `prop <name> scope="env" { env "<NAME>" }` child per
  variable. This declares a variable at the program level, read once regardless of which
  command runs. It cannot express "only `codex`, `run` and `resume` read `CODEX_HOME`;
  `shell` and `enter` do not."

So a command-level variable with no flag has nowhere to attach in the KDL spec that
`usage g markdown` and `usage g json` read, and no clean way for `usage lint` to check it is
documented.

## Proposed shape

A new `env` child node inside a `cmd` block, parallel to `flag` and `arg`:

```kdl
cmd "run" {
  flag "--plan <path>" help="The plan to run"
  env "CODEX_HOME" help="Codex's home, where phax reads its session store (default: ~/.codex)"
  env "VIBE_HOME" help="Vibe's home, where phax looks for a user accept-edits agent (default: ~/.vibe)"
}
```

`usage g markdown` would render it beside the command's flags, in its own "Environment
variables" subsection, the way it already renders `config`'s program-level variables in a
root section today. `usage g json` would carry it as a `env` array on the command, parallel
to `flags` and `args`. A command that declares no `env` node carries none, the same way a
command with no `arg` carries no `args`.

## phax's workaround today

Until such a node exists, phax names a command's unbacked variables in a note appended after
the command's long help:

```kdl
cmd "run" {
  long_help "..."
  after_long_help "Environment: CODEX_HOME, VIBE_HOME"
  flag "--plan <path>" help="..."
}
```

This renders as a line of prose in `--help` and in the generated Markdown, but it is text,
not structure: a script reading the generated JSON cannot tell this note apart from any other
`after_long_help`, and `usage lint` cannot check that every variable a command's own contract
declares has a matching note.

## Out of scope: `unknown_env`

A separate, later idea: a root `unknown_env prefix="PHAX_"` node, declaring that any
environment variable starting with a given prefix is understood (so usage's own "unknown
environment variable" lint, if usage ever adds one, does not flag every `PHAX_*` variable a
project reads by convention rather than by individual declaration). This draft does not
propose it; it is noted here so a future request does not have to rediscover the gap.
