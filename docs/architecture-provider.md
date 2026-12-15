# Architecture provider

Before a planner cuts phases, it needs to know how the repository is built. That means the repository's parts, the direction of their dependencies, and the boundaries that its own checks enforce. An architecture provider is a command that you write to answer that question, and `phax architecture` prints its answer. This page is for the repository owner who declares a provider, and for the author of the provider.

## Declare a provider

Add an `architecture` key to `phax.json`, `phax.local.json` or `~/.phax/config.json`. When more than one of these layers declares it, the highest layer wins:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "architecture": { "command": "acme-guard architecture" }
}
```

phax splits `command` on spaces and runs it without a shell. Then ask:

```bash
phax architecture
phax architecture src/core
```

The first command asks about the whole repository, and the second asks about the parts that hold `src/core`. Each prints the provider's report as Markdown. It prints the report's body as it is. When the report lists parts, a `## Parts` section follows, with each part's name, id, description and globs. Every name in this example is made up:

```markdown
# Architecture — acme-billing

Three layers, dependencies pointing inward: `src/cli` → `src/core/billing` → `src/core/ledger`.

- `src/core/billing/totals.ts` sums invoices and may not import from `src/cli`.
- `acme-guard check` fails the build when a lower layer imports a higher one.

## Parts

### core · billing (`core-billing`)
Invoice totals and their rules.
- `src/core/billing/**`
```

Paths resolve against the current directory. A path need not exist yet, but it must lie inside the working tree. `phax architecture .` is refused, because it names the tree itself, and asking with no path is the one way to ask about the whole repository. The provider runs from the root of the working tree, with no shell and a fixed limit of 60 seconds.

## The request

phax writes one request on the provider's stdin. For the whole repository, `files` is `null`:

```json
{ "$schema": "https://docs.phax.run/schemas/architecture-request/0.26.0.json", "files": null }
```

When you give paths, `files` holds them relative to the root of the working tree. They are deduplicated and kept in the order you gave them:

```json
{
  "$schema": "https://docs.phax.run/schemas/architecture-request/0.26.0.json",
  "files": ["src/core/billing/totals.ts", "src/core"]
}
```

To replay a request against your provider, pipe it in:

```bash
echo '{"$schema":"https://docs.phax.run/schemas/architecture-request/0.26.0.json","files":null}' | acme-guard architecture
```

## The report

The provider answers with JSON on stdout. The report holds a `$schema`, a Markdown `body`, and the `parts` of the code that the report describes. All three keys are required, and every other key is refused:

```json
{
  "$schema": "https://docs.phax.run/schemas/architecture-report/0.26.0.json",
  "body": "# Architecture — acme-billing\n\nThree layers, dependencies pointing inward.",
  "parts": [
    {
      "id": "core-decide",
      "name": "core · decide",
      "description": "The pure decision logic: no I/O.",
      "globs": ["src/core/decide/**"]
    },
    {
      "id": "http-requests",
      "name": "http · requests",
      "description": "Request handlers and their schemas.",
      "globs": ["src/http/**", "src/*/schemas/**"]
    },
    {
      "id": "docs",
      "name": "docs",
      "description": "The documentation.",
      "globs": ["docs/**", "*.md"]
    }
  ]
}
```

`parts` may be empty. Each part carries exactly `id`, `name`, `description` and `globs`. No model or effort appears anywhere in the report.

- `id` is a kebab-case slug, such as `core-decide`, and it is unique within the report. It is the stable name that a bound in `phax.json` will give the part.
- `name` is shown to the agent, and phax never interprets it. `description` is one sentence on what the part holds.
- `globs` is a non-empty list. Each glob is a POSIX path relative to the root of the working tree. Globs are matched case-sensitively, and they match the same way on every host.
  - `**` as a whole segment matches zero or more segments.
  - `*` matches zero or more characters within a segment.
  - `?` matches one character other than `/`.
  - A leading dot is not special, so `docs/**` covers `docs/.vitepress/config.ts`.
  - Every other character is literal, and that includes `[`, `]` and `!`.

  A glob covers files, so write `src/core/**` to cover a directory. Braces are refused, so write `docs/**` and `*.md` as two globs. A glob is also refused when it is empty, starts with `/` or contains a backslash. It is refused when it has an empty, `.` or `..` segment, and a trailing `/` counts as an empty segment. Finally, it is refused when it uses `**` inside a segment, as in `src/**.ts`.

`phax architecture` prints the body as it is, then each part in the report's order:

```markdown
# Architecture — acme-billing

Three layers, dependencies pointing inward.

## Parts

### core · decide (`core-decide`)
The pure decision logic: no I/O.
- `src/core/decide/**`

### http · requests (`http-requests`)
Request handlers and their schemas.
- `src/http/**`
- `src/*/schemas/**`

### docs (`docs`)
The documentation.
- `docs/**`
- `*.md`
```

When you give paths, the provider answers for those paths, and phax renders whatever parts the provider returns.

`$schema` names the `architecture-report` shape that the report is written in, which is the release that last changed the format. phax refuses a report by name when it has no `$schema`, when it names another format, when it is stamped newer than the running phax, or when it is in an older shape. The refusal names the URL that phax reads. So restamp the report whenever a release changes the shape.

A provider that declines to answer exits non-zero, with its reason on stderr.

## No provider

When you remove the key, `phax architecture` prints one line on stdout and exits 1:

```text
No architecture provider is configured ("architecture" in phax.json): read the architecture from the code and its documentation (README, CLAUDE.md or equivalent) instead and carry on — this is not a failure of the repository.
```

The line is meant for the agent, which then reads the code and its documentation and carries on.

When `phax.json` declares [assignment bounds](assignment-bounds.md), a blank line and the bounds follow the line. Each part bound is marked `(unresolved: no architecture provider)`, and the exit is still 1.

## Assignment bounds

When `phax.json` declares `assignments`, `phax architecture` prints a `## Bounds` section after the parts. The section has one `assignments[N]` line per bound, in the order of the list. A part bound shows the name and the globs of the part whose `id` it names. So **a part's `id` is the name a bound uses**. When you rename an id in your report, the bounds that name it break, and `phax plans lint` reports each one as unresolved.

A part bound can also be marked in two other ways. A call scoped to paths may leave out a bound's part, and then the bound is marked ``(not in this report: run `phax architecture` with no path for its globs)``. A report on the whole repository may lack the part, and then the bound is marked `(unresolved: the report has no part <id>)`. When the provider fails, phax prints its one stderr line and no bounds. See [Assignment bounds](assignment-bounds.md).

`phax plans lint` also runs the provider to resolve part bounds, and so does the start of `phax run` and of `phax resume`. Each runs it once per call, and only when at least one bound names a part.

## When it fails

The provider fails when it exits non-zero, runs past the limit, prints something that is not JSON or prints a report that is refused. phax then prints one line on stderr and exits 1. The provider's own stderr is folded onto that one line.

```text
✗ architecture provider exited with code 3: acme-guard: no ledger found
✗ architecture provider timed out after 60000ms: acme-guard architecture
✗ architecture provider: parts: is missing; this phax reads https://docs.phax.run/schemas/architecture-report/0.26.0.json
✗ phax architecture: ../elsewhere is outside the working tree
```

## In a phase worktree

`phax architecture` is allowed inside a phase worktree. There, phax refuses every other command except `phax brief` and the read-only ones. The config comes from the repository's main checkout. The command writes no file and no record, whether it runs inside a worktree or outside one.

## In headless plan authoring

`phax artifact new plan --headless` tells the planner whether a provider is configured. When one is, the prompt asks the planner to run `phax architecture` before it cuts phases. It may instead run `phax architecture <path>...` for the parts that the plan touches, and the session may run that command.

What else the session may do depends on the agent:

- On Claude Code, the session is read-only. It keeps its reading tools, but it cannot write a file and runs no other command.
- Mistral Vibe is read-only too. It keeps `read_file` and `grep`, and it runs `phax architecture` through a bash allowlist.
- Codex does not restrict a session's commands, so there the grant changes nothing.

When bounds are declared, the prompt adds that the command lists them after the parts. It then asks the planner to assign each phase against them. When there are bounds but no provider, the prompt still sends the planner to the command, and the session is granted it all the same. The command then exits 1 with its no-provider line and lists the bounds. When there are neither bounds nor a provider, the prompt tells the planner not to run the command, and to read the code and its documentation instead. The prompt itself lists no bound. Spec authoring is unchanged.

The session runs under limits that your provider must live with:

- The provider must not count on writing a cache. On Claude Code the session writes nothing, and on Codex it writes only `.phax-context/`.
- The network is provider-only, so a provider must not count on reaching the network.
- On Codex, a provider that writes outside its writable roots or reaches the network fails, as one line, and the planner falls back to the code. On Claude Code, the command itself is not sandboxed. The planner cannot change which provider it runs, because it cannot edit `phax.json` or `phax.local.json`. So nothing beyond the provider's own code holds its process.

A provider that needs more than this should answer from files that it can read, and it should decline with a non-zero exit when it cannot.
