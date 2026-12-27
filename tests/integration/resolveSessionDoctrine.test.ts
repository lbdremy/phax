// resolveSessionDoctrine against the real file system, in a temporary repository: what each entry
// at the doctrine place, or on the `--doctrine` file's path, resolves to — the default doctrine, a
// doctrine read verbatim, or the named refusal. No file outside the repository is ever read as a
// doctrine, through a symbolic link or a path that leaves the repository.
import { Effect, Result } from "effect";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveSessionDoctrine } from "../../src/app/resolveSessionDoctrine.js";
import { DecideRefusedError, DoctrineRefusedError } from "../../src/domain/errors.js";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

const DEFAULT = { name: "phax-planning-doctrine", text: "# Default doctrine\n\nPlan small.\n" };
const PROJECT = "  Zebra rule: every phase names a zebra.\n\n";
const OUTSIDE = "Outside rule: this text must never reach a session.\n";

let base: string;
let repo: string;
let outside: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-session-doctrine-")));
  repo = join(base, "repo");
  outside = join(base, "outside");
  initTestRepo(repo);
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "doctrine.md"), OUTSIDE);
});

afterEach(() => {
  // A test may leave a file it cannot read: give it back before removing the folder.
  try {
    chmodSync(join(repo, ".phax/doctrine/plan.md"), 0o600);
  } catch {
    // nothing there
  }
  removeTempDir(base);
});

/** Write a file of the repository, creating its folders. */
function put(path: string, text: string): void {
  const target = join(repo, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

/** Make `path` in the repository a symbolic link to `target`, creating its folders. */
function link(path: string, target: string): void {
  const at = join(repo, path);
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(target, at);
}

const DEFAULT_IN_FORCE = { kind: "default", name: DEFAULT.name, text: DEFAULT.text } as const;
const PLACE = ".phax/doctrine/plan.md";

/** What the resolver answers: the doctrine in force and the session file, or the refusal. */
function resolve(sessionFile: string | null = null) {
  return Effect.runPromise(
    Effect.result(
      resolveSessionDoctrine({
        kind: "plan",
        defaultDoctrine: DEFAULT,
        sessionFile,
        at: { kind: "working-tree" },
      }),
    ).pipe(Effect.provide(makeRootedNodeFileSystemLayer(repo))),
  );
}

async function resolved(sessionFile: string | null = null) {
  const result = await resolve(sessionFile);
  if (Result.isFailure(result)) throw new Error(`refused: ${result.failure.message}`);
  return result.success;
}

async function refused(sessionFile: string | null = null): Promise<DoctrineRefusedError> {
  const result = await resolve(sessionFile);
  if (Result.isSuccess(result)) {
    throw new Error(`resolved: ${JSON.stringify(result.success)}`);
  }
  expect(result.failure).toBeInstanceOf(DoctrineRefusedError);
  // Nothing read from outside the repository ever reaches the refusal.
  expect(result.failure.message).not.toContain(OUTSIDE.trim());
  return result.failure;
}

describe("the project doctrine in the working tree", () => {
  it("leaves the default in force when the repository has no .phax folder", async () => {
    expect(await resolved()).toEqual({ doctrine: DEFAULT_IN_FORCE, sessionFile: null });
  });

  it("leaves the default in force when .phax/doctrine holds no doctrine of the kind", async () => {
    put(".phax/doctrine/spec.md", "Spec rule.\n");
    expect(await resolved()).toEqual({ doctrine: DEFAULT_IN_FORCE, sessionFile: null });
  });

  it("follows a regular file at the place, its text verbatim", async () => {
    put(PLACE, PROJECT);
    expect(await resolved()).toEqual({
      doctrine: { kind: "project", path: PLACE, text: PROJECT },
      sessionFile: null,
    });
  });

  it.each([
    { name: "only whitespace", text: "  \n\t\n\n" },
    { name: "no text at all", text: "" },
  ])("refuses a doctrine with $name as empty", async ({ text }) => {
    put(PLACE, text);
    const refusal = await refused();
    expect(refusal.reason).toBe("empty");
    expect(refusal.path).toBe(PLACE);
    expect(refusal.message).toMatch(/^the doctrine `\.phax\/doctrine\/plan\.md` is empty$/m);
  });

  it("refuses a folder at the place as not a regular file", async () => {
    mkdirSync(join(repo, PLACE), { recursive: true });
    const refusal = await refused();
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.path).toBe(PLACE);
    expect(refusal.message).toContain("`.phax/doctrine/plan.md` is not a regular file");
  });

  it("refuses a symbolic link at the place, without reading what it points at", async () => {
    link(PLACE, join(outside, "doctrine.md"));
    const refusal = await refused();
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.path).toBe(PLACE);
  });

  it("refuses a symbolic link at .phax/doctrine, without reading what it points at", async () => {
    writeFileSync(join(outside, "plan.md"), OUTSIDE);
    link(".phax/doctrine", outside);
    const refusal = await refused();
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.message).toContain("`.phax/doctrine` is a symbolic link");
  });

  it("refuses a symbolic link at .phax, without reading what it points at", async () => {
    mkdirSync(join(outside, "doctrine"), { recursive: true });
    writeFileSync(join(outside, "doctrine", "plan.md"), OUTSIDE);
    symlinkSync(outside, join(repo, ".phax"));
    const refusal = await refused();
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.message).toContain("`.phax` is a symbolic link");
  });

  it.skipIf(process.getuid?.() === 0)(
    "refuses a doctrine it cannot read, naming the cause",
    async () => {
      put(PLACE, PROJECT);
      chmodSync(join(repo, PLACE), 0o000);
      const refusal = await refused();
      expect(refusal.reason).toBe("unreadable");
      expect(refusal.message).toMatch(
        /^the doctrine `\.phax\/doctrine\/plan\.md` cannot be read: /m,
      );
    },
  );
});

describe("the --doctrine session file", () => {
  it("follows the doctrine in force with the file, by its repository path, its text verbatim", async () => {
    put(PLACE, PROJECT);
    put("notes/this-feature.md", "Giraffe note.\n");
    expect(await resolved("notes/this-feature.md")).toEqual({
      doctrine: { kind: "project", path: PLACE, text: PROJECT },
      sessionFile: { path: "notes/this-feature.md", text: "Giraffe note.\n" },
    });
  });

  it.each(["../outside/doctrine.md", "notes/../../outside/doctrine.md", "/etc/hosts"])(
    "refuses %s as outside the repository",
    async (path) => {
      const refusal = await refused(path);
      expect(refusal.reason).toBe("outside-repository");
      expect(refusal.path).toBe(path);
      expect(refusal.message).toMatch(/^the doctrine file `.+` is outside the repository$/m);
    },
  );

  it("refuses a file reached through a linked folder, without reading it", async () => {
    link("notes", outside);
    const refusal = await refused("notes/doctrine.md");
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.message).toContain("`notes` is a symbolic link");
  });

  it("refuses a file that is itself a symbolic link, without reading it", async () => {
    link("notes/doctrine.md", join(outside, "doctrine.md"));
    const refusal = await refused("notes/doctrine.md");
    expect(refusal.reason).toBe("not-regular");
    expect(refusal.path).toBe("notes/doctrine.md");
  });

  it("refuses a folder as not a regular file", async () => {
    mkdirSync(join(repo, "notes"), { recursive: true });
    expect((await refused("notes")).reason).toBe("not-regular");
  });

  it("refuses a file that does not exist as one it cannot read", async () => {
    const refusal = await refused("missing.md");
    expect(refusal.reason).toBe("unreadable");
    expect(refusal.message).toMatch(/^the doctrine file `missing\.md` cannot be read: /m);
  });

  it("refuses a file with only whitespace as empty", async () => {
    put("notes/blank.md", "\n \n");
    const refusal = await refused("notes/blank.md");
    expect(refusal.reason).toBe("empty");
    expect(refusal.path).toBe("notes/blank.md");
  });

  it("refuses the file before the project doctrine stands when the place is refused", async () => {
    put(PLACE, "   ");
    put("notes/this-feature.md", "Giraffe note.\n");
    expect((await refused("notes/this-feature.md")).path).toBe(PLACE);
  });
});

// Decide: the same places, plus the ids a verdict may cite and the decide rules on the session
// file. Moved from tests/integration/resolveDoctrine.test.ts when resolveDoctrine gave way to
// resolveSessionDoctrine; a decide skill copy under .claude/skills/ is no longer read.
describe("a decide session", () => {
  const DECIDE_DEFAULT = {
    name: "phax-decide-spec-doctrine",
    text: "# Default decide doctrine\n\n- `S1` **Adopt the default.**\n",
  };
  const DECIDE_PROJECT =
    "# Project decide doctrine\n\n- `S1` **Adopt it.**\n- `C4` **Condition.**\n";

  function decide(sessionFile: string | null, kind: "decide-spec" | "decide-plan" = "decide-spec") {
    return Effect.runPromise(
      Effect.result(
        resolveSessionDoctrine({
          kind,
          defaultDoctrine: DECIDE_DEFAULT,
          sessionFile,
          at: { kind: "working-tree" },
        }),
      ).pipe(Effect.provide(makeRootedNodeFileSystemLayer(repo))),
    );
  }

  it("follows the default decide doctrine, ignoring a skill copy under .claude/skills/", async () => {
    put(".claude/skills/phax-decide-spec/SKILL.md", "- `Z9` A stale copy.\n");
    const result = await decide(null);
    if (Result.isFailure(result)) throw result.failure;
    expect(result.success).toEqual({
      doctrine: { kind: "default", ...DECIDE_DEFAULT },
      sessionFile: null,
      principleIds: new Set(["S1"]),
    });
  });

  it("follows the project doctrine, then the session file, and answers both's ids", async () => {
    put(".phax/doctrine/decide-spec.md", DECIDE_PROJECT);
    put("docs/doctrine/spec.md", "- `X1` **Project rule.**\n");
    const result = await decide("docs/doctrine/spec.md");
    if (Result.isFailure(result)) throw result.failure;
    expect(result.success.doctrine).toEqual({
      kind: "project",
      path: ".phax/doctrine/decide-spec.md",
      text: DECIDE_PROJECT,
    });
    expect(result.success.sessionFile?.path).toBe("docs/doctrine/spec.md");
    expect([...result.success.principleIds]).toEqual(["S1", "C4", "X1"]);
  });

  it("reads the plan's project doctrine at .phax/doctrine/decide-plan.md, not the spec's", async () => {
    put(".phax/doctrine/decide-spec.md", DECIDE_PROJECT);
    const result = await decide(null, "decide-plan");
    if (Result.isFailure(result)) throw result.failure;
    expect(result.success.doctrine.kind).toBe("default");
  });

  it("answers no id for a project doctrine that defines none", async () => {
    put(".phax/doctrine/decide-spec.md", "Adopt the recommendation.\n");
    const result = await decide(null);
    if (Result.isFailure(result)) throw result.failure;
    expect([...result.success.principleIds]).toEqual([]);
  });

  it("refuses a folder at the project place as not a regular file", async () => {
    mkdirSync(join(repo, ".phax/doctrine/decide-spec.md"), { recursive: true });
    const result = await decide(null);
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(DoctrineRefusedError);
    expect(result.failure).toMatchObject({ reason: "not-regular" });
  });

  it("refuses a session file it cannot read", async () => {
    const result = await decide("docs/doctrine/missing.md");
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toMatchObject({ _tag: "DoctrineRefusedError", reason: "unreadable" });
    expect(result.failure.message).toContain("docs/doctrine/missing.md");
  });

  // The decide rules on the session file, by kind of session and file: decide refuses a file with
  // no id or one that redefines an id of the doctrine in force; spec and plan accept both.
  it.each([
    { kind: "decide-spec", file: "- `S1` **Mine.**\n", refusal: "redefines `S1`" },
    { kind: "decide-spec", file: "Only prose, `X1` inline.\n", refusal: "defines no principle id" },
    { kind: "decide-plan", file: "Only prose, `X1` inline.\n", refusal: "defines no principle id" },
    { kind: "spec", file: "Only prose, `X1` inline.\n", refusal: null },
    { kind: "plan", file: "Only prose, `X1` inline.\n", refusal: null },
    { kind: "plan", file: "- `S1` **Mine.**\n", refusal: null },
  ] as const)("$kind with the session file $file → $refusal", async ({ kind, file, refusal }) => {
    put("docs/doctrine/file.md", file);
    const result = await Effect.runPromise(
      Effect.result(
        kind === "decide-spec" || kind === "decide-plan"
          ? resolveSessionDoctrine({
              kind,
              defaultDoctrine: DECIDE_DEFAULT,
              sessionFile: "docs/doctrine/file.md",
              at: { kind: "working-tree" },
            })
          : resolveSessionDoctrine({
              kind,
              defaultDoctrine: DECIDE_DEFAULT,
              sessionFile: "docs/doctrine/file.md",
              at: { kind: "working-tree" },
            }),
      ).pipe(Effect.provide(makeRootedNodeFileSystemLayer(repo))),
    );
    if (refusal === null) {
      if (Result.isFailure(result)) throw result.failure;
      expect(result.success.sessionFile).toEqual({ path: "docs/doctrine/file.md", text: file });
      return;
    }
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(DecideRefusedError);
    expect(result.failure).toMatchObject({ reason: "doctrine" });
    expect(result.failure.message).toContain("`docs/doctrine/file.md`");
    expect(result.failure.message).toContain(refusal);
  });
});
