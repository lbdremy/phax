// phax's runner program (src/cli/definitions/program.ts) passes the runner's misdeclared-program
// check, and a variant declaring an option the runner reserves does not (ac-misdeclared).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Cause, Effect, Exit } from "effect";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";
import {
  defineCommand,
  defineGroup,
  defineProgram,
  reject,
  strip,
  withoutSteps,
} from "../../../src/cli/commandLibrary/contract/index.js";
import {
  makePhaxProgram,
  PHAX_LICENSE,
  phaxProgram,
} from "../../../src/cli/definitions/program.js";
import { defineHomeCommand, usableHomeOf } from "../../../src/cli/definitions/shared.js";
import { makeFakeFileSystem } from "../../../src/infra/fakes/fs.js";
import { PHAX_RELEASE } from "../../../src/schemas/release.js";
import { AGENT_PITCH } from "../../../site/build/positioning.js";
import { messageLines } from "../../helpers/messageLines.js";
import { call } from "../commandLibrary/commander/support/memoryIo.js";

describe("phaxProgram", () => {
  it("declares phax's name, release, exits, usage flag and program options", () => {
    expect(phaxProgram.name).toBe("phax");
    expect(phaxProgram.version).toBe(PHAX_RELEASE);
    expect(phaxProgram.exits).toEqual({ refused: 64, defect: 70 });
    expect(phaxProgram.usage).toEqual({
      flag: "usage",
      format: "usage-format",
      jsonSchema: "program",
      help: "Print the phax.usage.kdl CLI spec and exit",
      formatHelp:
        "Print --usage as kdl, which needs nothing else, or as json, which needs the usage CLI",
      formatDefault: "kdl",
      minUsageVersion: "1.0.0",
      global: true,
    });
    expect(Object.keys(phaxProgram.options?.contract.fields ?? {})).toEqual(["verbose", "trace"]);
  });

  it("declares its summary, -V, help [command] and the phase guard", () => {
    expect(phaxProgram.summary).toBe(AGENT_PITCH);
    expect(phaxProgram.versionAlias).toBe("V");
    expect(phaxProgram.helpCommand).toBe(true);
    expect(phaxProgram.guard).toBeTypeOf("function");
  });

  it("declares package.json's licence", () => {
    const pkg = JSON.parse(
      readFileSync(join(fileURLToPath(import.meta.url), "../../../../package.json"), "utf8"),
    ) as { readonly license: string };
    expect(PHAX_LICENSE).toBe(pkg.license);
    expect(phaxProgram.license).toBe(PHAX_LICENSE);
  });

  it("passes the runner's misdeclared-program check: --json-schema answers its catalogue", async () => {
    const result = await call(phaxProgram, { argv: ["--json-schema"] });
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(JSON.parse(result.out.join(""))).toMatchObject({
      program: "phax",
      version: PHAX_RELEASE,
      exits: { refused: 64, defect: 70 },
    });
  });

  it("a variant whose program declares an option json is refused as a defect", async () => {
    const variant = defineProgram({
      name: phaxProgram.name,
      version: phaxProgram.version,
      messageFormat: phaxProgram.messageFormat,
      exits: phaxProgram.exits,
      commands: [],
      options: reject(Schema.Struct({ json: Schema.optionalKey(Schema.Boolean) })),
    });
    const result = await call(variant, { argv: ["--json-schema"] });
    expect(result.code).toBe(70);
    expect(result.out).toEqual([]);
    expect(result.err.join("")).toContain("--json, which the runner reserves");
  });

  it("a variant with a command declaring an option json is refused, naming the command", async () => {
    const lint = defineCommand({
      name: "lint",
      summary: "Lint a plan",
      input: {
        flags: reject(Schema.Struct({ json: Schema.optionalKey(Schema.Boolean) })),
      },
      output: strip(Schema.String),
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.succeed("ok"),
    });
    const variant = defineProgram({
      name: phaxProgram.name,
      version: phaxProgram.version,
      messageFormat: phaxProgram.messageFormat,
      exits: phaxProgram.exits,
      ...(phaxProgram.usage === undefined ? {} : { usage: phaxProgram.usage }),
      ...(phaxProgram.options === undefined ? {} : { options: phaxProgram.options }),
      commands: [defineGroup({ name: "plans", summary: "Plans", commands: [lint] })],
    });
    const result = await call(variant, { argv: ["plans", "lint"] });
    expect(result.code).toBe(70);
    expect(result.err.join("")).toContain("plans lint declares --json, which the runner reserves");
  });
});

describe("makePhaxProgram", () => {
  it("checks a PHAX_HOME-chosen home through the injected filesystem in its preflight", async () => {
    const fake = makeFakeFileSystem();
    // Only the injected filesystem holds this file: the real one has nothing at the path.
    fake.impl.setFile("/phax-home-test/not-a-dir", "x");
    const program = makePhaxProgram({ fileSystemLayer: fake.layer });
    const result = await call(program, {
      argv: ["validate", "--json"],
      env: { PHAX_HOME: "/phax-home-test/not-a-dir" },
    });
    expect(result.code).toBe(2);
    expect(result.out).toEqual([]);
    expect(messageLines(result.err)).toEqual([
      {
        kind: "refused",
        source: "env",
        path: ["PHAX_HOME"],
        expected: "an absolute path to a directory",
        text: 'PHAX_HOME must be an absolute path to a directory, got "/phax-home-test/not-a-dir"',
        exit: 2,
      },
    ]);
  });

  it("hands the home its preflight checked to the command's run", async () => {
    const fake = makeFakeFileSystem();
    fake.impl.addDir("/phax-home-test/dir");
    const phax = makePhaxProgram({ fileSystemLayer: fake.layer });
    const handed: unknown[] = [];
    const probe = defineHomeCommand({
      name: "probe",
      summary: "Answer the home handed to the run",
      input: {},
      output: strip(Schema.String),
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: ({ preflight }) =>
        Effect.map(usableHomeOf(preflight, "probe"), (home) => {
          handed.push(home);
          return home.path;
        }),
    });
    const program = defineProgram({
      name: "phax",
      version: "1.0.0",
      messageFormat: phax.messageFormat,
      exits: { refused: 64, defect: 70 },
      ...(phax.env === undefined ? {} : { env: phax.env }),
      ...(phax.preflight === undefined ? {} : { preflight: phax.preflight }),
      commands: [probe],
    });
    const result = await call(program, {
      argv: ["probe"],
      env: { PHAX_HOME: "/phax-home-test/dir" },
    });
    expect(result.code).toBe(0);
    expect(handed).toEqual([{ path: "/phax-home-test/dir", from: "PHAX_HOME" }]);
  });

  it("a run handed no home dies naming the command, never recomputing one", async () => {
    const exit = await Effect.runPromiseExit(usableHomeOf(undefined, "probe"));
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(String(Exit.isFailure(exit) ? Cause.squash(exit.cause) : "")).toContain(
      "phax probe was handed no checked home",
    );
  });

  it("declares PHAX_HOME as its one variable and completions as its one free command", () => {
    expect(Object.keys(phaxProgram.env?.variables ?? {})).toEqual(["PHAX_HOME"]);
    expect(phaxProgram.envFree).toEqual([["completions"]]);
  });
});
