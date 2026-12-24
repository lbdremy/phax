// The phax home's resolution: the pure rules, the one resolution point and the preflight's check,
// then what follows the home (the journal, the default home's providers.json) and what never
// moves with it (the provider store roots, under the user's home).
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadProviderConfig } from "../../src/app/loadRouting.js";
import { checkPhaxHome, phaxHomeOf } from "../../src/app/phaxHome.js";
import { makeGlobalTelemetryJournalLayerOrNoop } from "../../src/cli/commands/runLayers.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import { invalidPhaxHomeMessage, phaxHomeFile } from "../../src/domain/phaxHome.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeProviderStoreRootsLayer } from "../../src/infra/providerStoreRoots.js";
import { ProviderStoreRoots } from "../../src/ports/providerStores.js";
import { SystemTelemetry } from "../../src/ports/systemTelemetry.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { checkedHome } from "../helpers/testHome.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let isolation: ReturnType<typeof isolatePhaxHome>;
let scratch: string;

beforeEach(() => {
  isolation = isolatePhaxHome();
  scratch = mkdtempSync(join(tmpdir(), "phax-home-test-"));
});

afterEach(() => {
  delete process.env["PHAX_HOME"];
  removeTempDir(scratch);
  isolation.restore();
});

describe("phax-home rules", () => {
  it("names a file inside the home", () => {
    expect(phaxHomeFile({ path: "/srv/phax", from: "PHAX_HOME" }, "providers.json")).toBe(
      "/srv/phax/providers.json",
    );
  });

  it("words the refusal exactly", () => {
    expect(invalidPhaxHomeMessage("x")).toBe(
      'PHAX_HOME must be an absolute path to a directory, got "x"',
    );
  });
});

describe("phaxHomeOf", () => {
  it("unset gives <user home>/.phax from default", () => {
    expect(phaxHomeOf({}, "/home/dev")).toEqual({ path: "/home/dev/.phax", from: "default" });
  });

  it("unset follows the user's home of this call", () => {
    expect(phaxHomeOf({})).toEqual({ path: join(isolation.home, ".phax"), from: "default" });
  });

  it("set gives the path from PHAX_HOME", () => {
    expect(phaxHomeOf({ PHAX_HOME: "/srv/phax" }, "/home/dev")).toEqual({
      path: "/srv/phax",
      from: "PHAX_HOME",
    });
  });
});

describe("checkPhaxHome", () => {
  const check = (path: string) =>
    Effect.runPromise(
      Effect.result(checkPhaxHome({ path, from: "PHAX_HOME" })).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );

  const accepted: ReadonlyArray<readonly [string, () => string]> = [
    ["an absent path", () => join(scratch, "not", "yet")],
    ["a directory", () => scratch],
    [
      "a link to a directory",
      () => {
        mkdirSync(join(scratch, "real"));
        symlinkSync("real", join(scratch, "link"));
        return join(scratch, "link");
      },
    ],
  ];

  it.each(accepted)("accepts %s", async (_label, setUp) => {
    expect(Result.isSuccess(await check(setUp()))).toBe(true);
  });

  const refused: ReadonlyArray<readonly [string, () => string]> = [
    [
      "a file",
      () => {
        writeFileSync(join(scratch, "a-file"), "");
        return join(scratch, "a-file");
      },
    ],
    [
      "a link to a file",
      () => {
        writeFileSync(join(scratch, "a-file"), "");
        symlinkSync(join(scratch, "a-file"), join(scratch, "link"));
        return join(scratch, "link");
      },
    ],
    [
      "a link loop",
      () => {
        symlinkSync("loop-b", join(scratch, "loop-a"));
        symlinkSync("loop-a", join(scratch, "loop-b"));
        return join(scratch, "loop-a");
      },
    ],
  ];

  it.each(refused)("refuses %s on path PHAX_HOME", async (_label, setUp) => {
    const path = setUp();
    const result = await check(path);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigValidationError);
      expect(result.failure.path).toBe("PHAX_HOME");
      expect(result.failure.message).toBe(invalidPhaxHomeMessage(path));
    }
  });

  it("does not check the default home", async () => {
    const file = join(scratch, "a-file");
    writeFileSync(file, "");
    const result = await Effect.runPromise(
      Effect.result(checkPhaxHome({ path: file, from: "default" })).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );
    expect(Result.isSuccess(result)).toBe(true);
  });
});

/** Each regular file under `dir`, relative path → sha256, recursively. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, name);
    if (!statSync(path).isFile()) continue;
    out[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
  }
  return out;
}

describe("what follows the phax home", () => {
  it("ac-moves: with telemetry on and PHAX_HOME set, the journal lands under PHAX_HOME and ~/.phax is unchanged", async () => {
    const userPhax = join(homedir(), ".phax");
    writeFileSync(join(userPhax, "telemetry.json"), JSON.stringify({ enabled: true }));
    const before = snapshot(userPhax);
    const moved = join(scratch, "moved-home");

    await Effect.runPromise(
      Effect.gen(function* () {
        const telemetry = yield* SystemTelemetry;
        yield* telemetry.incrementCounter("phax.home.test");
      }).pipe(
        Effect.provide(
          makeGlobalTelemetryJournalLayerOrNoop(checkedHome(phaxHomeOf({ PHAX_HOME: moved }))),
        ),
      ),
    );

    expect(snapshot(userPhax)).toEqual(before);
    const names = readdirSync(moved);
    expect(names).toContain("telemetry.json");
    const journals = names.filter((name) => name.endsWith(".jsonl"));
    expect(journals).toHaveLength(1);
    const journal = journals.map((name) => readFileSync(join(moved, name), "utf8")).join("");
    expect(journal).toContain("phax.home.test");
  });

  it("ac-default-unchanged: with PHAX_HOME unset, the user's ~/.phax/providers.json is read", async () => {
    const codexOn = {
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "codex-cli": { ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"], enabled: true },
      },
    };
    writeFileSync(join(isolation.home, ".phax", "providers.json"), JSON.stringify(codexOn));

    const config = await Effect.runPromise(
      loadProviderConfig(checkedHome(phaxHomeOf({}, isolation.home))).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );
    expect(config.providers["codex-cli"]?.enabled).toBe(true);
  });

  it("ac-never-moves: with PHAX_HOME set, the provider store roots stay under the user's home", async () => {
    process.env["PHAX_HOME"] = scratch;
    const roots = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* ProviderStoreRoots;
      }).pipe(Effect.provide(makeProviderStoreRootsLayer({}))),
    );
    expect(roots).toEqual({
      claude: join(isolation.home, ".claude"),
      codex: join(isolation.home, ".codex"),
      vibeAcceptEditsOverride: join(isolation.home, ".vibe", "agents", "accept-edits.toml"),
      vibeConfig: join(isolation.home, ".vibe", "config.toml"),
    });
  });
});
