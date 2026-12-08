import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitPlace } from "../../../scripts/releaseNotes.js";

const releaseDocs = readFileSync(join(import.meta.dirname, "../../../docs/release.md"), "utf-8");

const sectionOf = (heading: string): string => {
  const start = releaseDocs.indexOf(`\n${heading}\n`);
  expect(start, `missing heading: ${heading}`).toBeGreaterThanOrEqual(0);
  const level = heading.match(/^#+/)?.[0].length ?? 1;
  const rest = releaseDocs.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return next === -1 ? rest : rest.slice(0, next);
};

describe("docs/release.md documents the docs site", () => {
  it("has a one-time docs-site setup under Prerequisites, stated as manual", () => {
    const prerequisites = releaseDocs.slice(
      releaseDocs.indexOf("\n## Prerequisites\n"),
      releaseDocs.indexOf("\n## Release process\n"),
    );
    expect(prerequisites).toContain("### The docs site (one-time, by hand — never automated)");
    const setup = sectionOf("### The docs site (one-time, by hand — never automated)");
    expect(setup).toContain("never automated");
    expect(setup).toContain("phax.run zone");
    expect(setup).toContain("CLOUDFLARE_API_TOKEN");
    expect(setup).toContain("CLOUDFLARE_ACCOUNT_ID");
    expect(setup).toContain("docs.phax.run");
    expect(setup).toContain("preview URL");
    expect(setup).toContain("phax-docs");
  });

  it("mentions the ledger append and the docs deploy before the npm stage publish", () => {
    const process = sectionOf("## Release process");
    expect(process).toContain("packages/schemas/releases.json");
    const deploy = process.indexOf("docs.phax.run");
    const stage = process.indexOf("npm stage publish");
    expect(deploy).toBeGreaterThanOrEqual(0);
    expect(stage).toBeGreaterThanOrEqual(0);
    expect(deploy).toBeLessThan(stage);
    for (const step of ["guard", "upload", "check", "promote"]) {
      expect(process).toContain(step);
    }
    expect(process).toContain("vX-Y-Z");
  });

  it("describes the opened version and re-opening with --open", () => {
    const process = sectionOf("## Release process");
    expect(process).toContain("opened version");
    expect(process).toContain("scripts/release.sh --open");
    expect(process).toContain("chore: open v");
  });

  it("verifies the docs site and the previous preview URL in step 5", () => {
    const verify = sectionOf("### 5. Verify");
    expect(verify).toContain("schemas/registry/");
    expect(verify).toContain("preview URL");
    expect(verify).toContain("docs.phax.run");
  });

  it("has a manual redeploy section naming docs-deploy.yml", () => {
    const redeploy = sectionOf("## Redeploying the docs site by hand");
    expect(redeploy).toContain("docs-deploy.yml");
    expect(redeploy).toContain("gh workflow run docs-deploy.yml -f tag=vX.Y.Z");
    expect(redeploy).toContain("pnpm site:preview");
  });

  it("documents the release notes, their sources, their preview and the GitHub body", () => {
    const notes = sectionOf("## Release notes");
    for (const text of [
      "pnpm release:notes",
      "docs/releases/",
      "docs/upgrading.md",
      "Run-Id",
      "Short-Name",
      "completes-spec",
      "--github-body",
    ]) {
      expect(notes).toContain(text);
    }
  });

  it("lists a review fix with a forgotten trailer by its type, as the notes script does", () => {
    const where = sectionOf("### Where the notes come from");
    const sentence = /A review fix whose trailer was forgotten [^\n]*?\./.exec(where)?.[0] ?? "";
    expect(sentence).toContain("`fix` under Fixes");
    expect(sentence).toContain("any other under Other");
    const dropped = /under Fixes, (.*) nowhere/.exec(sentence)?.[1] ?? "";
    const types = [
      "fix",
      "feat",
      "perf",
      "revert",
      "test",
      "chore",
      "docs",
      "refactor",
      "style",
      "build",
      "ci",
    ];
    expect(Array.from(dropped.matchAll(/`([a-z]+)`/g), (m) => m[1])).toEqual(
      types.filter((type) => commitPlace(`${type}: x`) === "neither"),
    );
  });

  it("says a completes-spec: false plan is not announced", () => {
    const where = sectionOf("### Where the notes come from");
    expect(where).toContain(
      "A plan with `completes-spec: false` is not announced: the notes announce a spec only once a plan completes it. Its run's commits still belong to its run, so they are listed neither under Fixes nor under Other, and its spec is announced in full by the release that ships the plan with `completes-spec: true`.",
    );
    expect(releaseDocs).not.toContain("Specs in progress");
  });

  it("names the layout's sections and the examples", () => {
    const notes = sectionOf("## Release notes");
    for (const part of [
      "## Highlights",
      "## What's new",
      "## Also in this release",
      "`Now:`",
      "`Before`",
    ]) {
      expect(notes).toContain(part);
    }
  });

  it("keeps the existing sections", () => {
    for (const heading of [
      "## Prerequisites",
      "## Release process",
      "## macOS Gatekeeper",
      "## Deleting and re-pushing a tag",
    ]) {
      expect(releaseDocs).toContain(`\n${heading}\n`);
    }
  });
});

/** The phax.run deploy steps' names, as the marketing-site spec's §6 gives them. */
const PHAX_RUN_STEPS = [
  "Deploy phax.run: guard",
  "Deploy phax.run: upload",
  "Deploy phax.run: check preview",
  "Deploy phax.run: promote",
] as const;

describe("docs/release.md documents phax.run", () => {
  it("has a one-time phax.run setup, stated as by hand", () => {
    const setup = sectionOf("### phax.run (one-time, by hand — never automated)");
    for (const text of [
      "phax-www",
      "phax.run",
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "hey@phax.run",
      "never automated",
    ]) {
      expect(setup).toContain(text);
    }
  });

  it("gives the four phax.run steps before the docs deploy, naming files that exist", () => {
    const process = sectionOf("## Release process");
    const steps = [
      `- name: "${PHAX_RUN_STEPS[0]}"`,
      "pnpm exec tsx site/build/www-deploy-guard.ts",
      `- name: "${PHAX_RUN_STEPS[1]}"`,
      "pnpm exec wrangler versions upload --config site/www/wrangler.jsonc",
      "WRANGLER_OUTPUT_FILE_PATH: ${{ runner.temp }}/wrangler-www-output.ndjson",
      `- name: "${PHAX_RUN_STEPS[2]}"`,
      "id: www-preview",
      "pnpm exec tsx site/build/www-preview-check.ts --upload-output",
      `- name: "${PHAX_RUN_STEPS[3]}"`,
      "pnpm exec wrangler versions deploy",
      "VERSION_ID: ${{ steps.www-preview.outputs.version-id }}",
    ];
    let at = -1;
    for (const step of steps) {
      const found = process.indexOf(step);
      expect(found, step).toBeGreaterThan(at);
      at = found;
    }
    expect(process).toContain("Verify package versions match tag");
    expect(process).toContain("lfs: true");
    expect(at).toBeLessThan(process.indexOf("8. Deploys docs.phax.run"));
    const root = join(import.meta.dirname, "../../..");
    for (const path of [
      "site/build/www-deploy-guard.ts",
      "site/build/www-preview-check.ts",
      "site/www/wrangler.jsonc",
    ]) {
      expect(existsSync(join(root, path)), path).toBe(true);
    }
  });

  it("names the phax.run steps as the spec does, and no step by another name", () => {
    expect(releaseDocs).not.toMatch(/Deploy www/);
    expect(releaseDocs).not.toContain("`www` names");
    const redeploy = sectionOf("### Redeploying phax.run by hand");
    for (const name of PHAX_RUN_STEPS) expect(redeploy).toContain(`"${name}"`);
  });

  it("explains the by-hand redeploy of phax.run", () => {
    const redeploy = sectionOf("### Redeploying phax.run by hand");
    expect(redeploy).toContain("docs-deploy.yml");
    expect(redeploy).toContain("sibling workflow");
    expect(redeploy).toContain("redirect");
  });
});
