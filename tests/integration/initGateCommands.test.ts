import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as Schema from "effect/Schema";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { commandWords } from "../../src/domain/gate/commandWords.js";
import { packageManagerNote } from "../../src/domain/init/detect.js";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  SCRIPT_BOUND_MS,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";

// `phax init --yes` in a temporary npm project: every command it writes into a gate profile must
// run under the npm that ships with Node (no install, no network) and exit 0.

const EMPTY_LOCK = '{"lockfileVersion": 3, "requires": true, "packages": {}}';

const ConfigShape = Schema.Struct({
  gateProfiles: Schema.Record(
    Schema.String,
    Schema.Struct({ steps: Schema.Array(Schema.Struct({ command: Schema.Unknown })) }),
  ),
});

const ASSUMED_NOTE = packageManagerNote({ name: "npm", from: "assumed", lockFiles: [] }) ?? "";

let dir: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "phax-init-gate-")));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "npm-project",
      scripts: { typecheck: "true", lint: "true", test: "true" },
    }),
  );
});

afterEach(() => {
  removeTempDir(dir);
});

function gateCommands(): string[] {
  const config = Schema.decodeUnknownSync(ConfigShape)(
    JSON.parse(readFileSync(join(dir, "phax.json"), "utf8")),
  );
  const commands: string[] = [];
  for (const profile of Object.values(config.gateProfiles)) {
    for (const step of profile.steps) {
      if (typeof step.command === "string") commands.push(step.command);
    }
  }
  return commands;
}

function scriptEnv(): NodeJS.ProcessEnv {
  const cache = join(dir, ".npm-cache");
  mkdirSync(cache, { recursive: true });
  const userconfig = join(dir, ".npmrc-user");
  writeFileSync(userconfig, "");
  const nodeBin = dirname(process.execPath);
  return {
    ...process.env,
    PATH: `${nodeBin}${delimiter}${process.env["PATH"] ?? ""}`,
    npm_config_cache: cache,
    npm_config_userconfig: userconfig,
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
  };
}

function runInit(): { status: number; stderr: string } {
  const exit = boundedSpawn(CLI_LAUNCHER, cliArgs("init", "--yes"), {
    boundMs: CLI_BOUND_MS,
    cwd: dir,
    env: phaxHomeEnv(),
  });
  return { status: exit.status, stderr: exit.stderr };
}

function expectEveryCommandRuns(): void {
  const npm = join(dirname(process.execPath), process.platform === "win32" ? "npm.cmd" : "npm");
  if (!existsSync(npm)) {
    throw new Error(`npm is missing beside process.execPath: expected ${npm}`);
  }
  const commands = gateCommands();
  expect(commands.length).toBeGreaterThanOrEqual(3);
  const env = scriptEnv();
  for (const command of commands) {
    expect(command.startsWith("npm run ")).toBe(true);
    const [bin, ...args] = commandWords(command);
    const exit = boundedSpawn(bin ?? "", args, { boundMs: SCRIPT_BOUND_MS, cwd: dir, env });
    expect(exit.status, `\`${command}\` failed:\n${exit.stderr}`).toBe(0);
  }
}

describe("phax init --yes in an npm project", () => {
  it("writes gate commands npm runs, with a package-lock.json, and no note", () => {
    writeFileSync(join(dir, "package-lock.json"), EMPTY_LOCK);

    const init = runInit();

    expect(init.status).toBe(0);
    expect(init.stderr).toBe("");
    expectEveryCommandRuns();
  });

  it("writes gate commands npm runs, with no lock file, and says npm was assumed", () => {
    const init = runInit();

    expect(init.status).toBe(0);
    expect(init.stderr).toContain(ASSUMED_NOTE);
    expectEveryCommandRuns();
  });
});
