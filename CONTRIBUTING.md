# Contributing to phax

This page is for working on phax itself. To use phax, start with the [README](README.md).

## Toolchain

[mise](https://mise.jdx.dev/) installs the tools that phax is built and released with. They are Node 26, Node 22 for the smoke test of the schemas package, Deno, the `usage` CLI, gitleaks and osv-scanner. `mise.toml` pins their versions, and `mise.lock` holds each tool's checksum for Linux and macOS, on x64 and arm64. CI and the release workflow install from the same two files.

```bash
mise install             # once, and again after mise.toml changes
```

When mise is activated in your shell with `mise activate`, the repository's versions are on `PATH` inside that shell, so `pnpm …` runs on Node 26. Without mise, nothing fails, and you run on whatever Node is on your `PATH`. Two tools stay outside mise. One is pnpm, which `packageManager` in `package.json` pins. The other is semgrep, which runs the optional deep code scan of the security audit.

pnpm refuses a package version that was published less than a day ago, in the lockfile too. This is `minimumReleaseAge`, which is pnpm's default, and Deno has the same rule under `minimumDependencyAge`. So when a dependency is updated to a version released today, it installs tomorrow. The `@lbdremy/*` packages do not wait, because phax's maintainer publishes them: `pnpm-workspace.yaml` and `deno.json` both exclude them from the rule. The packages whose install scripts may run are listed under `allowBuilds` in `pnpm-workspace.yaml`. A new one fails the install until it is listed there as `true` or `false`.

To change a version, edit `mise.toml`, and then refresh the checksums for the four platforms:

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

When a check fails, fix the cause. Run `pnpm format` rather than adding a lint exception. Remove dead code, or wire it into an entry point, rather than silencing knip.

Fix a knip finding in the code. `knip-baseline.json` holds the findings that are accepted for now. It is the operator's file, because it is a protected path. `pnpm knip:prune` drops the entries that the code no longer has, and it is the operator's to run.

Fix a lint error in the code. A new disable directive, such as `// oxlint-disable-next-line <rule> -- <why>`, also needs the operator's entry in `oxlint-baseline.json`, which is a protected path. `pnpm lint:prune` lowers the baseline to what the code still has, and it is the operator's to run.

[holdline](https://www.npmjs.com/package/@lbdremy/holdline) holds both baselines. It is the devDependency `@lbdremy/holdline`. `pnpm lint` and `pnpm knip` pipe the JSON reports of Oxlint and Knip into `holdline oxlint check` and `holdline knip check`. Each check fails in three cases:

- a finding that goes past the baseline;
- an entry that is above what the code has;
- an entry that has grown since `origin/main`.

The prunes compare with `HEAD` instead. `HOLDLINE_BASE` names another base for the two checks. The release workflow sets it to `HEAD`, because a checkout of a tag has no `origin/main`, and the tagged commit already passed the check on main.

## Branch rules

[`.github/rulesets/main.json`](.github/rulesets/main.json) is the rule set that protects `main`. It is kept in the repository so that every change to it is in the history. It refuses the deletion of `main` and force-pushes to it. It lands a change only through a pull request that is merged by rebase, once the `ci` and `security-audit` checks pass. Repository admins bypass the rule set, so a doc-only commit can still go straight to `main`. A change to the file takes effect when you import it. To import it, go to Settings → Rules → Rulesets → New ruleset → Import a ruleset, and then delete the rule set that it replaces.

## Tests

```bash
pnpm test                # unit + integration: fast, no network, no provider CLIs
pnpm test:e2e:real       # opt-in end-to-end runs with the installed provider CLIs; costs tokens
```

The end-to-end suite runs only when `PHAX_E2E_RUN=1` is set. It has one real flow for each provider, which are Claude Code, Mistral Vibe and Codex. Each flow forces its provider with `--provider-priority`, and it is skipped when that provider's CLI is not installed. [`docs/e2e-testing.md`](docs/e2e-testing.md) covers the suite's prerequisites, its isolation and how to read a failure.

Property tests run in the unit tier, so `pnpm test` runs them with no extra command. [`docs/property-tests.md`](docs/property-tests.md) covers their budget, how to replay a failure and how to register a format's generator.

## The behaviour corpus

`tests/behaviourCorpus/` holds the answers that phax gave on Effect 3, together with the baseline of the schemas package. It covers every format, frozen decoder, config layer and provider answer. `pnpm test` replays the corpus through `tests/unit/behaviourCorpus/`. The schemas check also judges each generated JSON Schema against the latest released snapshot, by the snapshot's documents.

A captured expectation is never changed. When a case disagrees after a change, it means that the change is wrong. Two rules keep a release from changing a case. First, a refusal that names the version of the running schemas package writes `{package-version}` in its place, and the replay fills in the version that the tree runs, so a release opening changes no case. Second, an accepted document that a format's `next` snapshot reads records the shape `next`. Once the release ledger lists the release that the document's `$schema` names, the replay expects that release instead, so a release cut changes no case either.

When an Effect API moves, only `tests/behaviourCorpus/subjects.ts` adapts. No capture script remains, so you write the expectation of a new case by hand. Build the document first, by copying a case of the same file and changing the one field that the new case is about. Then read what the decoder answers. To read it, write a scratch script that is not committed, and run it with `pnpm exec tsx`. The script calls `replay` from `tests/behaviourCorpus/subjects.ts`, which is the call that the replay makes, with the target `format:<id>` and the document, and it prints the answer. Check that a refusal names the field and says why, and that an accepted document comes back as you meant. If the decoder accepts a document that it should refuse, do not record that answer. Report the document instead. Then record the printed answer as the case's `expected`, and never change it afterwards.

## The state machine

phax is an explicit hierarchical state machine. Every signal is a typed `PhaxEvent`, whether it is a gate result, a rate limit, an agent's completion or an archive request. A pure reducer answers each event with a `Disposition` and with the commands to run. The disposition is one of `Handled`, `Ignored`, `Stale`, `Rejected` or `Unexpected`. `dispatch()` is the only writer of `status.json` and `run-status.json`. [`docs/state-machine.md`](docs/state-machine.md) has the diagrams, the matrix of events and dispositions, the vocabularies of events and commands, and a worked example of adding a signal.

## Telemetry

phax emits its events through the `SystemTelemetry` port. The events are state transitions, adapter calls, gate results and artifacts. [`docs/observability.md`](docs/observability.md) describes the architecture, the snapshot rule and the contract for failures at the boundary of an adapter. [`docs/plan-extraction-model.md`](docs/plan-extraction-model.md) describes the model behind the fallback plan extraction.

## The CLI contract

`phax.usage.kdl` is the machine-readable contract of the CLI. It is generated from the command definitions in `src/cli/definitions/`, which are the source of truth. After you change any command, flag or argument, regenerate the contract and the CLI reference:

```bash
pnpm gen:usage-spec
pnpm docs:cli            # docs/cli/reference.md and the README's generated block
```

`tests/integration/usageSpecDrift.test.ts` fails when the committed file differs from the generator's output. `phax --usage`, the shell completions and the CLI reference all derive from the file, and the binary embeds it.

## The binary

The release binary is about 74 MB. The build first bundles the CLI with esbuild, which keeps about 1.5 MB of code that is actually used. Then it runs `deno compile --include` to embed the three files that are read at runtime: `package.json`, `phax.usage.kdl` and `.claude/skills`. Compiling without the bundle would embed about 274 MB of `node_modules`.

Under `nodeModulesDir: "manual"`, `deno.json`'s `compile.exclude: ["node_modules"]` keeps the compile from embedding pnpm's whole `node_modules`, which is about 580 MB, because the bundle already holds every dependency that it uses. `deno.lock` is frozen, and Deno reads the `node_modules` that pnpm installed, so run `pnpm install` first. After a dependency changes, a Deno command stops with "The lockfile is out of date" until you update the lock on purpose with `deno install --frozen=false`.

The compiled binary runs with an explicit set of Deno permissions:

| Permission            | Status       | Why                                                                                              |
| --------------------- | ------------ | ------------------------------------------------------------------------------------------------ |
| Filesystem read/write | allowed      | run state, worktrees, locks, artifacts                                                           |
| Network               | denied       | phax makes no network calls itself                                                               |
| Environment           | allowed      | subprocesses resolve executables through `PATH`                                                  |
| Subprocesses          | unrestricted | security comes from the provider's sandbox and argv-only invocation, not an executable allowlist |

These permissions bound phax, not the agent CLIs that it starts. `claude`, `codex` and `vibe` run under their own sandboxes. `phax open` uses the opener of the OS, which is `open` or `xdg-open`.

## Security checks

### Auditing the codebase (`pnpm audit:security`)

PHAX ships a security-audit toolkit under `scripts/security/`. The toolkit is reusable and has no dependencies.

```bash
pnpm audit:security          # deps + secrets + code + release
pnpm audit:security code     # run a single check
```

The audit writes its reports to `dist/security-audit/`. They are `report.md`, `findings.jsonl` and the output of each tool, if any. `FAIL_ON` sets the threshold for the exit code of the process. It is `high` by default, `med` widens it, and `none` disables it.

| Check     | What it inspects                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| `deps`    | `pnpm audit` (production advisories), lockfile hygiene, optional SBOM                                       |
| `secrets` | committed credentials — `gitleaks` if installed, else a built-in pattern scan                               |
| `code`    | injection / unsafe-exec / architecture-boundary patterns; optional `semgrep` deep pass                      |
| `release` | npm publish surface, installer checksum verification, release-binary checksums, Actions pinning, provenance |

Each check uses a professional scanner when one is present, and falls back to a built-in check otherwise. So a fresh checkout can run the full audit with only `bash`, `git` and `pnpm`. `mise install` brings gitleaks and osv-scanner at the versions that `mise.toml` pins, as described under "Toolchain" above. For deeper coverage, install the other optional scanners yourself:

```bash
brew install semgrep syft
```

`.gitleaks.toml` holds a reviewed allowlist of false positives for the secret scan. `scripts/security/README.md` is the full reference of the toolkit.

### Keeping security high

- **Run the audit in CI.** The `security-audit` job of `.github/workflows/security.yml` runs `pnpm audit:security` on every push to `main` and on every pull request. It also runs daily, because a new advisory can flag a dependency that has not changed. The job fails on a high finding, with `FAIL_ON=high`, which is the script's default. Either way, it uploads its report as an artifact. Its `deps` check audits the production tree with `pnpm audit --prod`. mise installs gitleaks and osv-scanner in the job, so the secret scan and the lockfile scan run at full depth there. semgrep's deep code pass runs only where semgrep is installed, which locally means `brew install semgrep`. It sends no telemetry, because it runs with `--metrics=off`.
- **Scan with Semgrep in CI.** The `semgrep` job of the same workflow runs `semgrep ci` against the rules of the Semgrep AppSec Platform, both Pro and community, and against its Supply Chain analysis. On a pull request, it reports only what the pull request introduces. On `main`, daily and on demand, it scans the whole tree. It fails on a finding from a rule that the platform's policy sets to block. The token is the `SEMGREP_APP_TOKEN` secret, which is set twice. It is set once among the Actions secrets, and once among the Dependabot secrets, which Dependabot's pull requests read instead. A pull request from a fork gets no secret, so it scans with the public rules only, `p/default`, and it says so. Either scan writes its findings as SARIF, and the job uploads them to the repository's Security tab, under code scanning with the category `semgrep`. The pull request of a fork skips the upload, because its token is read-only.
- **Run the property tests deeper, daily.** The `property-tests` job of the same workflow runs `pnpm test:unit tests/unit/property` with 2,000 inputs per property. Each property file gets a fresh random seed, and the log prints each seed. The job runs on the schedule and on demand, but never on a pull request. On a pull request, the same properties run in the unit tier with 100 inputs from a fixed seed. A failed scheduled run is reported like the other scheduled jobs. See [`docs/property-tests.md`](docs/property-tests.md) for how to replay a failure.
- **Keep dependencies fresh.** `.github/dependabot.yml` opens pull requests weekly for the pnpm tree and for the actions of the workflows. It groups the minor and patch updates of each ecosystem, and it opens each major update alone. The tooling for development and builds, such as esbuild, vite and vitest, is the largest surface for advisories, and `pnpm audit:security deps` does not cover it. So when you upgrade that tooling, run `pnpm audit` over the whole tree.
- **Complete the tracked hardening follow-ups** in `docs/plans/2607020808-security-hardening-plan.md`. They are to pin GitHub Actions to commit SHAs, to add `--` separators or tighten `BranchNameSchema` in the git adapter, and to convert `scripts/docs-cli.ts` to `execFileSync`.
- **Re-audit the release before publishing.** Run `pnpm deno:build-binaries` and then `pnpm audit:security release`. The check confirms that the shipped binaries match their checksums and that the publish surface is clean.
- **Rotate optional-tool coverage.** From time to time, run the audit with `SCAN_HISTORY=1`, so that `gitleaks` sweeps the full git history and not just the working tree.

#### Example CI job

This is the job that `.github/workflows/security.yml` runs, and it blocks on a high finding. Pin each action to a full commit SHA, as the workflows do:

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

The toolkit runs with only `bash`, `git` and `pnpm`, and it detects the scanners on `PATH` by itself. Here, mise provides gitleaks and osv-scanner, and it checks each one against its checksum in `mise.lock`. The job leaves semgrep out, because the workflow's `semgrep` job scans with the platform's rules instead.

### Audit before releasing

**Audit before releasing**: run `pnpm audit:security` as part of the release checklist, and run its `release` check after you build the binaries.

## Releasing

[`docs/release.md`](docs/release.md) describes how to cut a release, the release workflow, the two npm packages and the docs site.
