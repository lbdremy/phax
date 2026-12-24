# Security policy

## Reporting a vulnerability

Report it privately, through GitHub: the repository's **Security** tab, then **Report a vulnerability** ([direct link](https://github.com/lbdremy/phax/security/advisories/new)). Please do not open a public issue for it.

Say which version you ran (`phax --version`), what you did, what happened, and what an attacker could gain. A plan, a `phax.json` or a command that reproduces it helps most.

You get an acknowledgement within 7 days. phax has one maintainer, so there is no promised date for the fix; you are kept informed until it ships, and credited in the advisory if you wish.

## What phax trusts

A repository's `phax.json` setup, cleanup and gate commands run with the user's rights, outside the agent's sandbox. Running phax on a cloned repository is as trusted as running its build, so a command in that file is not a vulnerability in phax.

## Supported versions

Only the latest release. A fix ships in the next release, with no backport to older versions; [docs/upgrading.md](docs/upgrading.md) covers moving to it.

## Scope

In scope: the `phax` CLI and its release binaries, the npm packages `@lbdremy/phax` (the launcher) and `@lbdremy/phax-schemas`, and the release workflow that builds them. That includes how phax confines the agent CLIs it drives: a phase's agent reaching what its security mode should deny is a phax vulnerability. [docs/security.md](docs/security.md) describes what each mode enforces, per provider.

Out of scope: a vulnerability in Claude Code, Codex or Mistral Vibe themselves. Report it to their vendor.

## Verifying what you install

- **npm packages** are published from the release workflow with provenance: `npm audit signatures` checks it after an install.
- **Release binaries** come with a `.sha256` file each, which the npm launcher checks before running a binary it downloads. The check stops a single asset that is corrupted, misdirected or swapped on its own. An attacker who can replace both the binary and its `.sha256` defeats it, and only the attestation below does not depend on the sidecar. From v0.37.0 on, each binary also carries a signed build-provenance attestation, which proves it was built by this repository's release workflow from the tagged commit:

  ```bash
  gh attestation verify phax-darwin-arm64 --repo lbdremy/phax
  ```

  The release's `phax.sigstore.json` is the same attestation, for verifying without querying GitHub's attestation API (`gh attestation verify phax-darwin-arm64 --repo lbdremy/phax --bundle phax.sigstore.json`).
