# Releasing phax

## Prerequisites

### SSH signing (one-time setup)

Configure git to sign with your SSH key:

```bash
git config --global gpg.format ssh
git config --global user.signingKey ~/.ssh/id_ed25519.pub
git config --global tag.gpgSign true   # sign all tags automatically
```

Add the same key to GitHub as a **Signing Key**, under Settings → SSH and GPG keys → New SSH key → type: Signing Key. You can reuse the key that you use for authentication, as long as you add it again as a separate entry.

### Trusted publisher for `@lbdremy/phax-schemas` (one-time, before its first release)

The release workflow publishes with no npm token, because npm authenticates it through a trusted publisher that is configured on each package. A trusted publisher uses OIDC, and it can only be configured on a package that exists. The schemas package therefore needs one version published by hand before the first release that ships it. Publish a deprecated `0.0.0` placeholder, and then link the workflow. The first real version still comes from the tag, with provenance. The placeholder is the one version of `@lbdremy/phax-schemas` that has no matching `@lbdremy/phax`.

Run these commands logged in to npm with `npm login`, and with npm 11.16 or later, because older versions do not have `npm trust`:

```bash
PLACEHOLDER="$(mktemp -d)"
cat > "$PLACEHOLDER/package.json" <<'EOF'
{
  "name": "@lbdremy/phax-schemas",
  "version": "0.0.0",
  "description": "Placeholder reserving the name; install a release instead",
  "license": "Apache-2.0",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/lbdremy/phax.git",
    "directory": "packages/schemas"
  }
}
EOF
(cd "$PLACEHOLDER" && npm publish --access public)
npm deprecate @lbdremy/phax-schemas@0.0.0 "placeholder — install a release of @lbdremy/phax-schemas"
npm trust github @lbdremy/phax-schemas --file release.yml --repo lbdremy/phax --allow-stage-publish
```

### The docs site (one-time, by hand — never automated)

The docs site at docs.phax.run is set up once, by hand. These steps are never automated, so no workflow creates a Cloudflare resource.

1. Have a Cloudflare account that holds the phax.run zone, with the zone's DNS on Cloudflare.
2. Create an API token from the "Edit Cloudflare Workers" template, and limit it to that account and zone. Store the token as the GitHub secret `CLOUDFLARE_API_TOKEN`, and store the account id as the secret `CLOUDFLARE_ACCOUNT_ID`.
3. Create the `phax-docs` Worker, and then attach the custom domain docs.phax.run to it in the Cloudflare dashboard. Attaching the domain creates its DNS record and its certificate. Do this in the order below, so that `https://docs.phax.run/schemas/index.json` answers 404 before the first release:
   - From a local checkout, run `pnpm exec wrangler deploy --config site/wrangler.jsonc --assets <empty directory holding only a 404.html>`. This creates `phax-docs`, and it enables the workers.dev subdomain and the preview URLs from the config. Every path then answers 404.
   - Do not create the Worker from the dashboard's Hello World template. That Worker answers 200 on every path, which makes the deploy guard refuse.
   - Attach docs.phax.run in the dashboard, and then confirm that `https://docs.phax.run/schemas/index.json` answers 404.
4. Keep the workers.dev subdomain and the preview URLs enabled on the Worker. Each release's preview URL is how you check the release before you approve its npm packages.

## Release process

A release ships two npm packages in lockstep, both at the tag's version:

- `@lbdremy/phax`, the launcher for the release binaries, in `npm/`;
- `@lbdremy/phax-schemas`, the schemas of the persisted formats, in `packages/schemas/`.

Between releases, main names the **opened version**, which is the version that the next release will carry. `package.json`, `npm/package.json` and `packages/schemas/package.json` all name it, and `phax --version` prints it. The opened version is never tagged. The release ledger `packages/schemas/releases.json` lists only the releases that were cut, so until the cut it ends below the opened version.

A `$schema` stamp names the shape of a format, not the build that wrote the document. phax stamps each document with the release that last changed its format. While the format has a `next` snapshot, phax stamps it with the opened version instead. A change to a schema's wording only, such as its `description`, `title` or `examples`, is not a change of shape, so it moves no stamp. This amends q-release-name in the archived `schemas-package` spec (`docs/specs/archive/2609241238-schemas-package.md`), under which a stamp named the release that wrote the file.

### 1. Ensure the branch is ready

```bash
pnpm check:full && pnpm build
```

Preview the notes of the opened version with `pnpm release:notes`. It prints the notes and their warnings, and it writes nothing. See [Preview](release-notes.md#preview).

### 2. Cut, commit, tag and push

```bash
scripts/release.sh 1.2.0
```

The version must be the opened version, which is the one that `package.json` names, in `MAJOR.MINOR.PATCH` form. The release workflow does not support pre-release suffixes. On a clean tree, `release.sh` does the following:

1. It runs `scripts/release-cut.ts`. Before the script writes anything, it refuses these cases:
   - a version other than the opened one, with `<v> is not the opened version <opened> — re-open first: scripts/release.sh --open <v>`;
   - a version that is not newer than the ledger's last entry;
   - a version whose snapshot already exists;
   - a version whose notes file `docs/releases/<version>.md` already exists;
   - any refusal of the release notes, which [How the release notes are written](release-notes.md) describes;
   - a ledger that is missing, malformed or out of order.

   Then the script does the following:
   - It renames every `packages/schemas/snapshots/<format id>/next.schema.json` to `<version>.schema.json`, so that the release names each format's current shape.
   - It regenerates `CURRENT_SHAPES` and `FIRST_SUPPORTED_RELEASE` in `packages/schemas/src/generated/index.ts`, and it regenerates `src/schemas/release.ts`.
   - It appends the version to the release ledger `packages/schemas/releases.json`. The docs site reads that ledger to serve the schemas of every release.
   - It writes the release's notes to `docs/releases/<version>.md`, built from git before the first write.

   The cut changes no manifest, no stamp and no example, because the manifests already name the version and a renamed `next` snapshot was already stamped with it.
2. It regenerates the usage spec and the CLI docs.
3. It runs `pnpm typecheck`, `pnpm test:type` and `pnpm test` on the cut. If one of them fails, it stops with nothing committed, tagged or pushed. It then prints how to undo the cut, which means resetting the tree and cleaning the new snapshots and `docs/releases`.
4. It stages exactly the paths that the cut changed, renames included, and the regenerated files. Then it commits `chore: release v1.2.0`.
5. It creates the signed tag `v1.2.0`, and it pushes the commit and the tag.
6. It opens the next minor version. It sets `1.3.0` in the three manifests, and it regenerates `PACKAGE_VERSION`, `PHAX_RELEASE`, `CURRENT_STAMPS`, the usage spec and the CLI docs. Then it commits `chore: open v1.3.0` and pushes it. No test suite runs at this step, so that the window between the tag and the opening stays short. Every pull request's CI runs on an opened tree anyway.

If the opening fails, the release is already out. `release.sh` then prints `✗ v1.2.0 is released but 1.3.0 is not opened — finish with: scripts/release.sh --open 1.3.0`, followed by `git push`. It also prints how to discard a partial opening first, with `git reset --hard HEAD`. If only the push of the opening fails, it says that the opening is committed and that `git push` finishes it.

`scripts/release.sh --rehearse <opened version>` does steps 1 and 2 and typechecks the cut. It then runs only the tests that read what a cut changes, which are `tests/unit/schemasPackage/` and `tests/unit/site/`. After that it stops, and it leaves the cut in the working tree. On a release commit, whose version the ledger already ends at, it cuts nothing and says that there is nothing to rehearse. CI rehearses the opened version that `package.json` names in this way, as its last step on every push and pull request, and the rehearsal takes seconds. So a test that holds only until the next cut fails on the pull request that adds it, not at release time. An example is a test that reads the package's own version as an older release.

To see what a cut changes without touching the tree, dry-run it on a clone that has the tags, made with `git clone . <copy>`. A plain copy of the files is not enough, because the notes need the previous release's tag. Name the opened version:

```bash
pnpm exec tsx scripts/release-cut.ts "$(node -p 'require("./package.json").version')" --root <copy of the tree>
```

#### Re-opening by hand

The cycle may turn out bigger or smaller than the opened version says. A breaking change may call for a new major version, or a cycle of fixes only may need to ship as a patch. In that case, re-open the cycle:

```bash
scripts/release.sh --open 2.0.0
```

On a clean tree, `--open` runs `scripts/release-open.ts`. The script sets the version in the three manifests and regenerates `PACKAGE_VERSION`, `PHAX_RELEASE` and `CURRENT_STAMPS`. Then `--open` regenerates the usage spec and the CLI docs, and it commits `chore: open v2.0.0`. It never touches the ledger or a snapshot. Before it writes anything, it refuses these cases:

- a version that is not `MAJOR.MINOR.PATCH`;
- a version that is not newer than the ledger's last entry, with `<v> is not newer than the last release <last> — nothing opened`;
- the version that is already opened, with `<v> is already the opened version — nothing opened`.

`--open` cannot be combined with `--rehearse`.

`--open` commits but does not push, because it would push whatever branch you are on. Follow it with `git push` or with a pull request. Only the opening that `release.sh` makes after a release pushes.

### 3. Watch the release workflow

The `release.yml` workflow starts on its own when the tag is pushed. It does the following, in order:

1. It checks that `docs/releases/<version>.md` exists and is not empty. If not, it names the file and `scripts/release-cut.ts`. After the install, it writes the body of the GitHub release from that file with `scripts/release-notes.ts --github-body`, so a body over GitHub's limit fails before anything is built.
2. It runs the full gate: typecheck, tests, lint, build, the docs site build and the Deno smoke. The build also builds the schemas package and its JSON Schemas.
3. It cross-compiles four platform binaries with SHA-256 checksums, and then it attests their build provenance with `actions/attest`. The attestation is a SLSA provenance statement for the four binaries. It is signed through Sigstore with the workflow's identity, and it is recorded on GitHub. The signed bundle is written to `dist/release/phax.sigstore.json`.
4. It smoke-tests the schemas package under Node 22, with `mise exec node@22 -- pnpm exec tsx scripts/schemas-smoke.ts`. mise installs Node 22 next to Node 26, as `mise.toml` says. The smoke packs the built package and installs the tarball into an empty project. Then it runs the schemas spec's `read-record.mjs` consumer against a made-up phase record on a `phax/records/v1` branch. It also checks the installed version and that there is one JSON Schema per format. Finally, it checks that `node_modules` holds only the package, `effect` and `effect`'s dependencies. CI runs the same smoke on every push and pull request.
5. It prepares the npm wrapper. It sets `npm/package.json` to the tag's version, and it writes `npm/README.md` from `README.md`, with the relative links pinned on GitHub at the tag. Git ignores that file, and the package ships it.
6. It checks that `npm/package.json` and `packages/schemas/package.json` both carry the tag's version. It also checks that the last entry of the release ledger `packages/schemas/releases.json` equals that version. Only the cut appends to the ledger, so a tag on a commit that is not a release commit fails here. That includes an opening commit, whose manifests name the tag's version while its ledger ends earlier.
7. It deploys docs.phax.run, after the version check and before any npm stage publish, in four steps:
   - **guard**: it refuses the build if the build would stop serving a schema URL that the live index lists at `https://docs.phax.run/schemas/index.json`;
   - **upload**: it uploads the built site as a version with the preview alias `vX-Y-Z`, so that the version's preview URL names the release;
   - **check**: it fetches the preview URL and requires the release's schema, a page that shows `vX.Y.Z`, and a 301 to phax.run from every old address of the comparison pages, which moved there;
   - **promote**: it makes that version the live site at docs.phax.run.

   When the guard, the upload or the check fails, the workflow stages nothing and creates no GitHub Release, and the previous site keeps serving. At most, it leaves a version that was not promoted, with its preview URL. The remedy is the same as for any failed release: fix the cause, and then delete and re-push the tag, as described below.
8. It stage-publishes `@lbdremy/phax-schemas` and then `@lbdremy/phax`, with `npm stage publish --access public --provenance`.
9. It creates the GitHub Release and uploads the binaries, their checksums and the attestation bundle. The body of the release is the short form of `docs/releases/<version>.md`. That is the notes without their examples, which are the `Now:` blocks and the `Before` folds, with a link to the release's page on the docs site. GitHub generates no notes.

When the gate, the smoke or the version check fails, the workflow stages nothing. The stage publishes themselves can still fail, for example on a registry error or a misconfigured trusted publisher. The schemas package goes first, so a failure there stages nothing. A failure on the wrapper leaves only a staged schemas package, which nobody can install until you approve it. Fix the cause, and then delete and re-push the tag, as described below.

### 4. Approve both staged packages

A stage publish does not make a package installable. Approve each staged version by hand on npm:

- https://www.npmjs.com/package/@lbdremy/phax
- https://www.npmjs.com/package/@lbdremy/phax-schemas

### 5. Verify

- GitHub shows a **Verified** badge on the tag. This requires the signing key to be registered on GitHub.
- The GitHub Release page lists all four binaries, their `.sha256` files and `phax.sigstore.json`. Its body is the release's notes in short form, without the `Now:` blocks and the `Before` folds, with a working link to `https://docs.phax.run/releases/X-Y-Z`.
- `https://docs.phax.run/releases/X-Y-Z` shows the full notes, with each surface's `Now:` example and its `Before` fold.
- A downloaded binary verifies: `gh attestation verify phax-darwin-arm64 --repo lbdremy/phax`
- Both npm packages show the tag's version once they are approved.
- In the release commit, `package.json`, `npm/package.json` and `packages/schemas/package.json` all carry the tag's version, and the ledger's last entry is the tag's version.
- On main, the commit after the release commit is the opening, `chore: open vX.(Y+1).0`, and the three manifests name that version.
- docs.phax.run shows vX.Y.Z, and `https://docs.phax.run/schemas/registry/X.Y.Z.json` answers 200.
- The previous release's preview URL still shows its own version.
- Before you approve the npm packages, open the release's preview URL and check the site as a reader would. That is the URL that the upload step prints for the `vX-Y-Z` alias.

## Redeploying the docs site by hand

To republish a released tag's site as it was at that tag, run the command below. You may need it after a failed promote or after a manual change on Cloudflare, for example.

```bash
gh workflow run docs-deploy.yml -f tag=vX.Y.Z
```

The `docs-deploy.yml` workflow runs in this order:

1. It refuses a tag that is not `vX.Y.Z` before anything is checked out.
2. It checks out `refs/tags/vX.Y.Z`, never a branch of that name.
3. It checks that `package.json` and the ledger's last entry name the tag's version, so a tag on an opening commit is refused.
4. Only then does it install and build the site.

It then runs the same guard, preview upload, preview check and promotion as the release. It stages nothing on npm, and it creates no GitHub Release. The guard refuses the redeploy if the redeploy would drop a schema URL that docs.phax.run serves. So once a newer release is live, an older tag cannot be redeployed. A fix to the site on `main` reaches docs.phax.run only with the next release. To look at the site locally before you redeploy, run `pnpm site:preview`, which serves the built site from `site/doc_build`.

## macOS Gatekeeper

The macOS binaries are not yet code-signed or notarized. So when users download the binary directly, Gatekeeper blocks it on its first run. The workaround is this command:

```bash
xattr -dr com.apple.quarantine /usr/local/bin/phax
```

The permanent fix requires an Apple Developer account, which costs $99 a year:

1. Obtain a **Developer ID Application** certificate from the Apple Developer portal.
2. Sign: `codesign --sign "Developer ID Application: ..." --options runtime phax-darwin-*`
3. Notarize: `xcrun notarytool submit phax-darwin-*.zip --apple-id ... --team-id ... --password ...`
4. Staple: `xcrun stapler staple phax-darwin-*`

These steps should be added to the release workflow once an Apple Developer account is available.

## Deleting and re-pushing a tag

If the release workflow fails and you need to tag the same version again, run:

```bash
git tag -d v1.2.3
git push origin :refs/tags/v1.2.3
git tag -s v1.2.3 -m "Release v1.2.3"
git push origin v1.2.3
```
