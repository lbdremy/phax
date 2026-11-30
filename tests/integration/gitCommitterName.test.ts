import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NodeGitLayer } from "../../src/infra/git.js";
import { Git, GitError } from "../../src/ports/git.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// The Node git adapter's `committerName`, against a made-up temp repository
// and the installed git. The global and system git configs are kept out and
// every identity variable is unset, so the machine's own identity never leaks
// in. The variables a case sets reach the git child, which applies them in its
// own order; phax itself reads none of them.

let repoDir: string;
let configDir: string;

function git(args: readonly string[]): void {
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoDir });
}

function config(key: string, value: string): void {
  git(["config", "--local", key, value]);
}

function committerName(repo: string = repoDir) {
  return Effect.runPromise(
    Effect.result(
      Effect.flatMap(Git, (ops) => ops.committerName(repo)).pipe(Effect.provide(NodeGitLayer)),
    ),
  );
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "phax-git-user-config-"));
  const globalConfig = join(configDir, "gitconfig");
  writeFileSync(globalConfig, "");
  vi.stubEnv("HOME", configDir);
  vi.stubEnv("XDG_CONFIG_HOME", join(configDir, "xdg"));
  vi.stubEnv("GIT_CONFIG_GLOBAL", globalConfig);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  for (const key of [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "EMAIL",
  ]) {
    vi.stubEnv(key, undefined);
  }
  repoDir = mkdtempSync(join(tmpdir(), "phax-git-user-name-"));
  git(["init", "-q", "-b", "main"]);
  disableGitAutoMaintenance(repoDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTempDir(repoDir);
  removeTempDir(configDir);
});

const EMAIL = "cy@example.test";

describe("Git committerName (Node adapter)", () => {
  describe("follows git's order: GIT_COMMITTER_NAME, then committer.name, then user.name", () => {
    beforeEach(() => {
      config("user.name", "Cy");
      config("user.email", EMAIL);
    });

    it("is user.name", async () => {
      expect(await committerName()).toEqual(Result.succeed("Cy"));
    });

    it("is Dee with GIT_COMMITTER_NAME=Dee", async () => {
      vi.stubEnv("GIT_COMMITTER_NAME", "Dee");
      expect(await committerName()).toEqual(Result.succeed("Dee"));
    });

    it("is committer.name over user.name", async () => {
      config("committer.name", "Bea");
      expect(await committerName()).toEqual(Result.succeed("Bea"));
    });

    it("ignores the author's name", async () => {
      config("author.name", "Bea");
      vi.stubEnv("GIT_AUTHOR_NAME", "Ada");
      expect(await committerName()).toEqual(Result.succeed("Cy"));
    });
  });

  it("is GIT_COMMITTER_NAME when user.name is unset", async () => {
    config("user.email", EMAIL);
    vi.stubEnv("GIT_COMMITTER_NAME", "Dee");
    expect(await committerName()).toEqual(Result.succeed("Dee"));
  });

  it.each([
    { setup: "nothing set", entries: [] },
    // git needs a full committer identity to name it.
    { setup: "a user.name and no email", entries: [["user.name", "Cy"]] },
    { setup: "an email and no name", entries: [["user.email", EMAIL]] },
  ] as const)("is null with $setup, never a host-derived name", async ({ entries }) => {
    for (const [key, value] of entries) config(key, value);
    expect(await committerName()).toEqual(Result.succeed(null));
  });

  it("fails with git's refusal of an empty GIT_COMMITTER_NAME, never user.name", async () => {
    config("user.name", "Cy");
    config("user.email", EMAIL);
    vi.stubEnv("GIT_COMMITTER_NAME", "");
    const result = await committerName();
    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure).toBeInstanceOf(GitError);
    expect(result.failure.message).toMatch(/^git refused the committer identity: fatal: /);
    expect(result.failure.message).toContain("empty ident name");
    expect(result.failure.message).not.toContain("Cy");
  });

  it("fails with git's refusal of an empty user.name", async () => {
    config("user.name", "");
    config("user.email", EMAIL);
    const result = await committerName();
    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure.message).toMatch(/^git refused the committer identity: /);
  });

  describe("with a French locale exported", () => {
    beforeEach(() => {
      vi.stubEnv("LANG", "fr_FR.UTF-8");
      vi.stubEnv("LANGUAGE", "fr");
      vi.stubEnv("LC_MESSAGES", "fr_FR.UTF-8");
    });

    it("is still null with no identity", async () => {
      expect(await committerName()).toEqual(Result.succeed(null));
    });

    it("still fails with git's refusal of an empty name", async () => {
      config("user.name", "Cy");
      config("user.email", EMAIL);
      vi.stubEnv("GIT_COMMITTER_NAME", "");
      const result = await committerName();
      expect(Result.isFailure(result)).toBe(true);
      if (!Result.isFailure(result)) return;
      expect(result.failure.message).toMatch(/^git refused the committer identity: /);
      expect(result.failure.message).toContain("empty ident name");
    });
  });

  it("fails with a GitError when git cannot read the repository's config", async () => {
    writeFileSync(join(repoDir, ".git", "config"), "[user\n\tname = Ada Lovelace\n");
    const result = await committerName();
    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure).toBeInstanceOf(GitError);
    expect(result.failure.message).not.toMatch(/^git refused/);
  });
});
