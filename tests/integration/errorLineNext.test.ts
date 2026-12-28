// The error line of a real refusal and the catalogue that describes it, through the CLI run from
// source in a temporary repository of its own, with a temporary HOME.
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  type BoundedExit,
  boundedSpawn,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { MESSAGE_FORMAT, messageLines } from "../helpers/messageLines.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

let repo: string;

function runCli(...args: readonly string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: phaxHomeEnv(),
  });
}

beforeAll(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "phax-error-line-next-")));
  initTestRepo(repo);
  writeFileSync(
    join(repo, "phax.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: "made-up",
      beforeGate: [],
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase" }],
        },
      },
    }),
  );
});

afterAll(() => {
  removeTempDir(repo);
});

describe("the error line of phax resume on a run that does not exist", () => {
  it("starts with $schema and holds an empty next", () => {
    const { status, stdout, stderr } = runCli("resume", "nonexistent-run", "--yes", "--json");

    expect(status).not.toBe(0);
    expect(stdout).toBe("");
    expect(stderr).toContain('"next":[]');
    expect(messageLines(stderr)).toEqual([
      expect.objectContaining({ kind: "error", exit: status, next: [], written: [] }),
    ]);
  });
});

describe("phax --json-schema", () => {
  /** What these tests read of the catalogue. Every command entry has a boolean `terminal`, or the
   *  decode fails. */
  const Catalogue = Schema.Struct({
    commands: Schema.Array(
      Schema.Struct({ name: Schema.Array(Schema.String), terminal: Schema.Boolean }),
    ),
    messages: Schema.Record(
      Schema.String,
      Schema.Struct({
        properties: Schema.Record(Schema.String, Schema.Unknown),
        required: Schema.Array(Schema.String),
      }),
    ),
    $defs: Schema.Record(Schema.String, Schema.Unknown),
  });

  let catalogue: typeof Catalogue.Type;

  beforeAll(() => {
    const { status, stdout } = runCli("--json-schema");
    expect(status).toBe(0);
    catalogue = Schema.decodeUnknownSync(Catalogue)(JSON.parse(stdout));
  });

  it("requires next on the error line, each item the published NextStep", () => {
    const error = catalogue.messages["error"];

    expect(error?.required).toEqual([
      "$schema",
      "kind",
      "error",
      "exit",
      "fields",
      "next",
      "written",
    ]);
    expect(error?.properties["next"]).toEqual({
      type: "array",
      items: { $ref: "#/$defs/NextStep" },
    });
    expect(catalogue.$defs["NextStep"]).toMatchObject({
      type: "object",
      required: ["argv", "why", "approval"],
      additionalProperties: false,
    });
  });

  it("gives every message line the message format as its $schema", () => {
    for (const [kind, message] of Object.entries(catalogue.messages)) {
      expect(message.required[0], kind).toBe("$schema");
      expect(message.properties["$schema"], kind).toEqual({ const: MESSAGE_FORMAT });
    }
  });

  it("says of every command whether it hands the terminal over", () => {
    expect(
      catalogue.commands
        .filter(({ terminal }) => terminal)
        .map(({ name }) => name.join(" "))
        .toSorted(),
    ).toEqual([
      "adjust-plan",
      "artifact decide",
      "enter",
      "enter-phase",
      "open",
      "review-code",
      "shell",
    ]);
  });
});
