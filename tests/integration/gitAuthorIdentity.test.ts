import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NodeGitLayer } from "../../src/infra/git.js";
import { Git, GitError } from "../../src/ports/git.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// The Node git adapter's `authorIdentity`, against a made-up temp repository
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

function authorIdentity() {
  return Effect.runPromise(
    Effect.result(
      Effect.flatMap(Git, (ops) => ops.authorIdentity(repoDir)).pipe(Effect.provide(NodeGitLayer)),
    ),
  );
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "phax-git-author-config-"));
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
  repoDir = mkdtempSync(join(tmpdir(), "phax-git-author-"));
  git(["init", "-q", "-b", "main"]);
  disableGitAutoMaintenance(repoDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTempDir(repoDir);
  removeTempDir(configDir);
});

const EMAIL = "cy@example.test";

describe("Git authorIdentity (Node adapter)", () => {
  describe("follows git's order: GIT_AUTHOR_NAME, then author.name, then user.name", () => {
    beforeEach(() => {
      config("author.name", "Bea");
      config("user.name", "Cy");
      config("user.email", EMAIL);
    });

    it("is Ada with GIT_AUTHOR_NAME=Ada", async () => {
      vi.stubEnv("GIT_AUTHOR_NAME", "Ada");
      expect(await authorIdentity()).toEqual(Result.succeed({ name: "Ada", email: EMAIL }));
    });

    it("is Bea with GIT_AUTHOR_NAME unset", async () => {
      expect(await authorIdentity()).toEqual(Result.succeed({ name: "Bea", email: EMAIL }));
    });

    it("is Cy once author.name is removed", async () => {
      git(["config", "--local", "--unset", "author.name"]);
      expect(await authorIdentity()).toEqual(Result.succeed({ name: "Cy", email: EMAIL }));
    });

    it("takes the email from GIT_AUTHOR_EMAIL, then author.email, then user.email", async () => {
      config("author.email", "bea@example.test");
      expect(await authorIdentity()).toEqual(
        Result.succeed({ name: "Bea", email: "bea@example.test" }),
      );
      vi.stubEnv("GIT_AUTHOR_EMAIL", "ada@example.test");
      expect(await authorIdentity()).toEqual(
        Result.succeed({ name: "Bea", email: "ada@example.test" }),
      );
    });
  });

  it("is the identity from the variables alone, with no config", async () => {
    vi.stubEnv("GIT_AUTHOR_NAME", "Ada");
    vi.stubEnv("GIT_AUTHOR_EMAIL", "ada@example.test");
    expect(await authorIdentity()).toEqual(
      Result.succeed({ name: "Ada", email: "ada@example.test" }),
    );
  });

  it.each([
    { setup: "nothing set", entries: [] },
    { setup: "a name and no email", entries: [["user.name", "Cy"]] },
    { setup: "an email and no name", entries: [["user.email", EMAIL]] },
  ] as const)("is null with $setup, never a host-derived identity", async ({ entries }) => {
    for (const [key, value] of entries) config(key, value);
    expect(await authorIdentity()).toEqual(Result.succeed(null));
  });

  it("is null with an empty email", async () => {
    config("user.name", "Cy");
    config("user.email", "");
    expect(await authorIdentity()).toEqual(Result.succeed(null));
  });

  describe("an empty GIT_AUTHOR_NAME", () => {
    beforeEach(() => {
      // git checks the email before the name, so it must be set for git to
      // reach the name.
      config("author.name", "Bea");
      config("user.email", EMAIL);
      vi.stubEnv("GIT_AUTHOR_NAME", "");
    });

    it("fails with git's refusal instead of the configured author.name", async () => {
      const result = await authorIdentity();
      expect(Result.isFailure(result)).toBe(true);
      if (!Result.isFailure(result)) return;
      expect(result.failure).toBeInstanceOf(GitError);
      expect(result.failure.message).toMatch(/^git refused the author identity: fatal: /);
      expect(result.failure.message).toContain("empty ident name");
      expect(result.failure.message).not.toContain("Bea");
      expect(result.failure.exitCode).toBe(128);
    });
  });

  it("fails with git's refusal of a name made only of disallowed characters", async () => {
    config("user.email", EMAIL);
    vi.stubEnv("GIT_AUTHOR_NAME", "<>");
    const result = await authorIdentity();
    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure.message).toMatch(/^git refused the author identity: /);
    expect(result.failure.message).toContain("consists only of disallowed characters");
  });

  describe("with a French locale exported", () => {
    beforeEach(() => {
      vi.stubEnv("LANG", "fr_FR.UTF-8");
      vi.stubEnv("LANGUAGE", "fr");
      vi.stubEnv("LC_MESSAGES", "fr_FR.UTF-8");
    });

    it("is still null with no identity", async () => {
      expect(await authorIdentity()).toEqual(Result.succeed(null));
    });

    it("still fails with git's refusal of an empty name", async () => {
      config("author.name", "Bea");
      config("user.email", EMAIL);
      vi.stubEnv("GIT_AUTHOR_NAME", "");
      const result = await authorIdentity();
      expect(Result.isFailure(result)).toBe(true);
      if (!Result.isFailure(result)) return;
      expect(result.failure.message).toMatch(/^git refused the author identity: /);
      expect(result.failure.message).toContain("empty ident name");
    });
  });

  it("fails with a GitError when git cannot read the repository's config", async () => {
    writeFileSync(join(repoDir, ".git", "config"), "[user\n\tname = Ada Example\n");
    const result = await authorIdentity();
    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure).toBeInstanceOf(GitError);
    expect(result.failure.message).not.toMatch(/^git refused/);
  });
});
