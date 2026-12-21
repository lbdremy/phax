import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  buildDoTaskFromShorthand,
  encodeBuiltTask,
  readEffortFlag,
  readFilesFlag,
  readModelFlag,
} from "../../../src/domain/doTask/shorthand.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";

describe("readFilesFlag", () => {
  const accepted: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
    ["a.ts", ["a.ts"]],
    ["src/app/x.ts,docs/export.md", ["src/app/x.ts", "docs/export.md"]],
    [" a.ts , b.ts ", ["a.ts", "b.ts"]],
    [".github/ci.yml", [".github/ci.yml"]],
  ];
  it.each(accepted)("reads %j as %j", (raw, paths) => {
    expect(readFilesFlag(raw)).toEqual(Result.succeed(paths));
  });

  const refused: ReadonlyArray<readonly [string, string]> = [
    ["", "--files"],
    ["  ", "--files"],
    ["a.ts,,b.ts", "a.ts,,b.ts"],
    ["a.ts,", "a.ts,"],
    ["a.ts,a.ts", "a.ts"],
    ["/etc/passwd", "/etc/passwd"],
    ["../x.ts", "../x.ts"],
    ["./a.ts", "./a.ts"],
    ["src/", "src/"],
    ["a\\b.ts", "a\\b.ts"],
  ];
  it.each(refused)("refuses %j, naming %j", (raw, named) => {
    const read = readFilesFlag(raw);
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) expect(read.failure).toContain(named);
  });
});

describe("readModelFlag and readEffortFlag", () => {
  it("keeps a model id and refuses a blank or padded one", () => {
    expect(readModelFlag("claude-opus-5-5")).toEqual(Result.succeed("claude-opus-5-5"));
    expect(Result.isFailure(readModelFlag(" "))).toBe(true);
    expect(Result.isFailure(readModelFlag(" opus"))).toBe(true);
  });

  it("keeps a plan effort and refuses any other word", () => {
    expect(readEffortFlag("high")).toEqual(Result.succeed("high"));
    const refused = readEffortFlag("extreme");
    expect(Result.isFailure(refused)).toBe(true);
    if (Result.isFailure(refused)) expect(refused.failure).toContain("extreme");
  });
});

describe("buildDoTaskFromShorthand", () => {
  it("builds the document of the spec's shorthand example", () => {
    const document = buildDoTaskFromShorthand({
      intent: "Fix the typo in the export docs",
      files: ["docs/export.md", "docs/new.md"],
      presentAtStart: new Set(["docs/export.md"]),
      gateProfile: "docs",
      model: null,
      effort: null,
    });
    expect(document).toEqual({
      $schema: currentSchemaUrl("do-task"),
      title: "Fix the typo in the export docs",
      intent: "Fix the typo in the export docs",
      gateProfile: "docs",
      model: null,
      effort: null,
      plannedFilesToCreate: ["docs/new.md"],
      plannedFilesToEdit: ["docs/export.md"],
      optionalFilesToEdit: [],
      commit: {
        subject: "Fix the typo in the export docs",
        body: "Fix the typo in the export docs",
      },
    });
    expect(encodeBuiltTask(document)).toBe(`${JSON.stringify(document, null, 2)}\n`);
  });

  it("titles a multi-line intent by its first line and keeps the whole intent as body", () => {
    const intent = "Export invoices as CSV  \nUse the ledger's minor units.\n";
    const document = buildDoTaskFromShorthand({
      intent,
      files: ["a.ts"],
      presentAtStart: new Set(),
      gateProfile: "standard",
      model: "claude-opus-5-5",
      effort: "high",
    });
    expect(document.title).toBe("Export invoices as CSV");
    expect(document.commit.subject).toBe("Export invoices as CSV");
    expect(document.intent).toBe("Export invoices as CSV  \nUse the ledger's minor units.");
    expect(document.commit.body).toBe(document.intent);
    expect(document.plannedFilesToCreate).toEqual(["a.ts"]);
    expect([document.model, document.effort]).toEqual(["claude-opus-5-5", "high"]);
  });
});
