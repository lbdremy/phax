# Contributing to phax

This page is for working on phax itself. To use phax, start with the [README](README.md).

## Toolchain

[mise](https://mise.jdx.dev/) installs the tools phax is built and released with: Node 26, Node 22 for the schemas package's smoke, Deno, the `usage` CLI, gitleaks and osv-scanner. `mise.toml` pins their versions and `mise.lock` holds each one's checksum for Linux and macOS, x64 and arm64. CI and the release workflow install from the same two files.

```bash
mise install             # once, and again after mise.toml changes
```

With mise activated in your shell (`mise activate`), the repository's versions are on `PATH` inside it, so `pnpm …` runs on Node 26. Without it, nothing fails: you run on whatever Node is on your `PATH`. Two tools stay outside mise: pnpm, which `packageManager` in `package.json` pins, and semgrep, the security audit's optional deep code scan.

pnpm refuses a package version published less than a day ago (`minimumReleaseAge`, pnpm's default), in the lockfile too: a dependency updated to a version released today installs tomorrow. Packages whose install scripts may run are listed under `allowBuilds` in `pnpm-workspace.yaml`; a new one fails the install until it is listed as `true` or `false`.

To change a version, edit `mise.toml`, then refresh the checksums for the four platforms:

```bash
mise lock --platform linux-x64,linux-arm64,macos-arm64,macos-x64
```

## Checks

```bash
pnpm install
pnpm check:full          # typecheck, unit, integration and type tests, lint, format, architecture, knip
pnpm build               # the CLI, the schemas package and its JSON Schemas
pnpm site:build          # the docs site
```

When a check fails, fix the cause: run `pnpm format` rather than adding a lint exception, and remove dead code or wire it into an entry point rather than silencing knip.

A knip finding is fixed in the code. `knip-baseline.json` holds the findings accepted for now and is the operator's (a protected path): `pnpm knip:prune` (drop what the code no longer has) is the operator's to run.

A lint error is fixed in the code. A new disable directive (`// oxlint-disable-next-line <rule> -- <why>`) also needs the operator's entry in `oxlint-baseline.json`, a protected path; `pnpm lint:prune` (lower what the code no longer has) is the operator's.

Both baselines are held by [holdline](https://www.npmjs.com/package/@lbdremy/holdline) (`@lbdremy/holdline`, a devDependency): `pnpm lint` and `pnpm knip` pipe Oxlint's and Knip's JSON reports into `holdline oxlint check` and `holdline knip check`, which fail on a finding past the baseline, an entry above what the code has, and an entry grown since `origin/main` (the prunes compare with `HEAD`). `HOLDLINE_BASE` names another base for the two checks: the release workflow sets it to `HEAD`, because a tag checkout has no `origin/main` and the tagged commit already passed the check on main.

## Branch rules

[`.github/rulesets/main.json`](.github/rulesets/main.json) is the rule set protecting `main`, kept here so every change to it is in the history. It refuses deleting `main` and force-pushing to it, and lands a change only through a pull request merged by rebase, once the `ci` and `security-audit` checks pass. Repository admins bypass it, so a doc-only commit can still go straight to `main`. A change to the file takes effect when it is imported: Settings → Rules → Rulesets → New ruleset → Import a ruleset, then delete the rule set it replaces.

## Tests

```bash
pnpm test                # unit + integration: fast, no network, no provider CLIs
pnpm test:e2e:real       # opt-in end-to-end runs with the installed provider CLIs; costs tokens
```

The end-to-end suite runs only when `PHAX_E2E_RUN=1` is set. It has one real flow per provider (Claude Code, Mistral Vibe, Codex), each forced with `--provider-priority` and skipped when that provider's CLI is not installed. [`docs/e2e-testing.md`](docs/e2e-testing.md) covers its prerequisites, its isolation and how to read a failure.

Property tests run in the unit tier, so `pnpm test` runs them with no extra command. [`docs/property-tests.md`](docs/property-tests.md) covers the budget, how to replay a failure and how to register a format's generator.

## The behaviour corpus

`tests/behaviourCorpus/` holds the answers phax gave on Effect 3 for every format, frozen decoder, config layer and provider answer, with the schemas package's baseline. `pnpm test` replays it through `tests/unit/behaviourCorpus/`, and the schemas check judges each generated JSON Schema against the latest released snapshot by its documents. A captured expectation is never changed, and a case that disagrees after a change means the change is wrong. A refusal that names the running schemas package's version writes `{package-version}` in its place, and the replay fills in the version the tree runs, so a release opening changes no case. Likewise an accepted document a format's `next` snapshot reads records shape `next`, and once the release ledger lists the release its `$schema` names, the replay expects that release instead, so a release cut changes no case either. When an Effect API moves, only `tests/behaviourCorpus/subjects.ts` adapts. No capture script remains, so a new case has to bring its own way of writing its expectation.

## The state machine

phax is an explicit hierarchical state machine. Every signal (a gate result, a rate limit, an agent's completion, an archive request) is a typed `PhaxEvent`. A pure reducer returns a `Disposition` — `Handled`, `Ignored`, `Stale`, `Rejected` or `Unexpected` — with the commands to run, and `dispatch()` is the only writer of `status.json` and `run-status.json`. [`docs/state-machine.md`](docs/state-machine.md) has the diagrams, the event-disposition matrix, the event and command vocabularies, and a worked example of adding a signal.

## Telemetry

phax emits its events — state transitions, adapter calls, gate results, artifacts — through the `SystemTelemetry` port. [`docs/observability.md`](docs/observability.md) describes the architecture, the snapshot rule and the adapter-boundary failure contract; [`docs/plan-extraction-model.md`](docs/plan-extraction-model.md) the model behind the fallback plan extraction.

## The CLI contract

`phax.usage.kdl` is the CLI's machine-readable contract, generated from the command definitions in `src/cli/definitions/`, which are the source of truth. Regenerate it, and the CLI reference, after changing any command, flag or argument:

```bash
pnpm gen:usage-spec
pnpm docs:cli            # docs/cli/reference.md and the README's generated block
```

`tests/integration/usageSpecDrift.test.ts` fails when the committed file differs from the generator's output. `phax --usage`, the shell completions and the CLI reference all derive from it; the binary embeds it.

## The binary

The release binary is about 74 MB. The build bundles the CLI with esbuild first (about 1.5 MB of code actually used), then runs `deno compile --include` to embed the three files read at runtime: `package.json`, `phax.usage.kdl` and `.claude/skills`. Compiling without the bundle would embed about 274 MB of `node_modules`. `deno.json`'s `compile.exclude: ["node_modules"]` keeps the compile from embedding pnpm's whole `node_modules` (about 580 MB) under `nodeModulesDir: "manual"`: the bundle already holds every dependency it uses. `deno.lock` is frozen and Deno reads the `node_modules` that pnpm installed (`pnpm install` first); after a dependency change, a Deno command stops with "The lockfile is out of date" until you update the lock on purpose with `deno install --frozen=false`. The compiled binary runs with an explicit Deno permission set:

| Permission            | Status       | Why                                                                                              |
| --------------------- | ------------ | ------------------------------------------------------------------------------------------------ |
| Filesystem read/write | allowed      | run state, worktrees, locks, artifacts                                                           |
| Network               | denied       | phax makes no network calls itself                                                               |
| Environment           | allowed      | subprocesses resolve executables through `PATH`                                                  |
| Subprocesses          | unrestricted | security comes from the provider's sandbox and argv-only invocation, not an executable allowlist |

These permissions bound phax, not the agent CLIs it starts: `claude`, `codex` and `vibe` run under their own sandboxes. `phax open` uses the OS opener (`open`, `xdg-open`).

## Security checks

### Auditing the codebase (`pnpm audit:security`)

PHAX ships a reusable, dependency-free security-audit toolkit under
`scripts/security/`:

```bash
pnpm audit:security          # deps + secrets + code + release
pnpm audit:security code     # run a single check
```

Reports are written to `dist/security-audit/` (`report.md`, `findings.jsonl`,
and any per-tool output). The process exit code is gated by `FAIL_ON`
(`high` by default; `med` or `none` to widen/disable).

| Check     | What it inspects                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| `deps`    | `pnpm audit` (production advisories), lockfile hygiene, optional SBOM                                       |
| `secrets` | committed credentials — `gitleaks` if installed, else a built-in pattern scan                               |
| `code`    | injection / unsafe-exec / architecture-boundary patterns; optional `semgrep` deep pass                      |
| `release` | npm publish surface, installer checksum verification, release-binary checksums, Actions pinning, provenance |

Each check uses a professional scanner when present and falls back to a built-in
check otherwise, so a fresh checkout can run the full audit with only `bash`,
`git`, and `pnpm`. `mise install` brings gitleaks and osv-scanner at the
versions `mise.toml` pins (see `CONTRIBUTING.md`, "Toolchain"); install the
other optional scanners yourself for deeper coverage:

```bash
brew install semgrep syft
```

A reviewed false-positive allowlist for the secret scan lives in `.gitleaks.toml`.
See `scripts/security/README.md` for the full toolkit reference.

### Keeping security high

- **Run the audit in CI.** The `security-audit` job of
  `.github/workflows/security.yml` runs `pnpm audit:security` on every push
  to `main` and every pull request, and daily, since a new advisory can flag
  a dependency that has not changed. It fails on a high finding
  (`FAIL_ON=high`, the script's default), and its report is uploaded as an
  artifact either way. Its `deps` check audits the production tree
  (`pnpm audit --prod`). mise installs gitleaks and osv-scanner in the job,
  so the secret and lockfile scans run at full depth there. semgrep's deep
  code pass runs only where semgrep is installed, which locally means
  `brew install semgrep`; it sends no telemetry (`--metrics=off`).
- **Scan with Semgrep in CI.** The `semgrep` job of the same workflow runs
  `semgrep ci` against the Semgrep AppSec Platform's rules (Pro and
  community) and its Supply Chain analysis. On a pull request it reports only
  what the pull request introduces; on `main`, daily and on demand, the whole
  tree. It fails on a finding from a rule the platform's policy sets to
  block. The token is the `SEMGREP_APP_TOKEN` secret, set twice: once among
  the Actions secrets and once among the Dependabot secrets, which
  Dependabot's pull requests read instead. A pull request from a fork gets no
  secret, so it scans with the public rules only (`p/default`), and says so.
  Either scan writes its findings as SARIF, which the job uploads to the
  repository's Security tab (code scanning, category `semgrep`); a fork's
  pull request, whose token is read-only, skips the upload.
- **Run the property tests deeper, daily.** The `property-tests` job of the
  same workflow runs `pnpm test:unit tests/unit/property` with 2,000 inputs per
  property from a fresh random seed per property file, each of which the log
  prints. It runs on the schedule and on demand, never on a pull request, where
  the same properties run 100 inputs from a fixed seed in the unit tier. A
  failed scheduled run is reported like the other scheduled jobs. See
  [`docs/property-tests.md`](docs/property-tests.md) for how to replay a failure.
- **Keep dependencies fresh.** `.github/dependabot.yml` opens weekly pull
  requests for the pnpm tree and the workflows' actions: minor and patch
  updates grouped per ecosystem, each major alone. Dev/build tooling (esbuild,
  vite, vitest) is the largest advisory surface, and `pnpm audit:security deps`
  does not cover it: run `pnpm audit` over the whole tree when upgrading it.
- **Complete the tracked hardening follow-ups** in `docs/plans/2607020808-security-hardening-plan.md`:
  pin GitHub Actions to commit SHAs, add `--` separators / tighten
  `BranchNameSchema` in the git adapter, and convert `scripts/docs-cli.ts` to
  `execFileSync`.
- **Re-audit the release before publishing.** Run `pnpm deno:build-binaries`
  then `pnpm audit:security release` to confirm the shipped binaries match their
  checksums and the publish surface is clean.
- **Rotate optional-tool coverage.** Periodically run with `SCAN_HISTORY=1` so
  `gitleaks` sweeps the full git history, not just the working tree.

#### Example CI job

The job `.github/workflows/security.yml` runs, blocking on a high finding (pin
each action to a full commit SHA, as the workflows do):

```yaml
  security-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
        with:
          cache: true
      - uses: jdx/mise-action@v5   # Node, gitleaks, osv-scanner from mise.toml/mise.lock
        with:
          version: "2026.11.1"
          cache: false
      - run: pnpm install
      - name: Security audit
        run: pnpm audit:security
```

The toolkit runs with only `bash`/`git`/`pnpm`, and auto-detects the scanners
on `PATH`: here mise provides gitleaks and osv-scanner, each checked against
its `mise.lock` checksum. The job leaves semgrep out: the workflow's `semgrep`
job scans with the platform's rules instead.

### Audit before releasing

**Audit before releasing**: Run `pnpm audit:security` (and the `release` check after building binaries) as part of the release checklist

## Releasing

[`docs/release.md`](docs/release.md) describes cutting a release, the release workflow, the two npm packages and the docs site.
