// The do-task and do-request formats: strict (every key required, any other
// refused, every issue reported), a path named twice refused at the field
// naming the path and both lists, a do-task read only at its current stamp, and
// the spec's examples read and round-trip.
import { Result, Schema, SchemaIssue } from "effect";
import { describe, expect, it } from "vitest";
import { parseDoRequest, parseDoTask } from "../../../packages/schemas/src/index.js";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import { DoRequestFileSchema, decodeDoRequestFile } from "../../../src/schemas/doRequest.js";
import { DoTaskFileSchema, decodeDoTaskFile } from "../../../src/schemas/doTask.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const TASK_STAMP = schemaUrl("do-task", CURRENT_STAMPS["do-task"]);
const REQUEST_STAMP = schemaUrl("do-request", CURRENT_STAMPS["do-request"]);

// The spec's task.json, at the current stamp.
const task = {
  $schema: TASK_STAMP,
  title: "Export invoices as CSV from the billing page",
  intent: "Add a CSV export of invoices to the billing page.\nUse the ledger's minor units.",
  gateProfile: "standard",
  model: null,
  effort: null,
  plannedFilesToCreate: ["src/app/exportInvoices.ts", "src/app/exportInvoices.test.ts"],
  plannedFilesToEdit: ["docs/export.md"],
  optionalFilesToEdit: ["src/app/index.ts"],
  commit: {
    subject: "feat(billing): export invoices as CSV",
    body: "Adds the CSV export use case and documents it.",
  },
};

// The spec's do-request.json, at the current stamp.
const request = {
  $schema: REQUEST_STAMP,
  input: "task-file",
  requester: { kind: "machine", grant: "orchestrator" },
  model: "claude-sonnet-5-5",
  effort: "medium",
  modelSource: "catalog",
  effortSource: "catalog",
  fixes: null,
  testFirst: null,
};

type Issue = { readonly path: string; readonly message: string };

function issuesOf(decoded: Result.Result<unknown, Schema.SchemaError>): ReadonlyArray<Issue> {
  if (Result.isSuccess(decoded)) throw new Error("expected a refusal");
  return SchemaIssue.makeFormatterStandardSchemaV1()(decoded.failure.issue).issues.map((issue) => ({
    path: (issue.path ?? [])
      .map((segment) => (typeof segment === "object" ? String(segment.key) : String(segment)))
      .join("."),
    message: issue.message,
  }));
}

describe("do-task", () => {
  it("refuses a task lacking gateProfile and carrying notes with exactly one issue each", () => {
    const { gateProfile: _gateProfile, ...rest } = task;
    const found = issuesOf(decodeDoTaskFile({ ...rest, notes: "urgent" }));
    expect(found.map(({ path }) => path).toSorted()).toEqual(["gateProfile", "notes"]);
    expect(found.find(({ path }) => path === "gateProfile")?.message).toMatch(/missing/i);
    expect(found.find(({ path }) => path === "notes")?.message).toMatch(/unexpected/i);
  });

  it("refuses a path in two lists, naming the path and both fields", () => {
    const found = issuesOf(decodeDoTaskFile({ ...task, optionalFilesToEdit: ["docs/export.md"] }));
    expect(found).toEqual([
      {
        path: "optionalFilesToEdit.0",
        message: "docs/export.md is in plannedFilesToEdit and optionalFilesToEdit",
      },
    ]);
  });

  it("refuses a path named twice in one list at its second mention", () => {
    const found = issuesOf(
      decodeDoTaskFile({ ...task, plannedFilesToEdit: ["docs/export.md", "docs/export.md"] }),
    );
    expect(found).toEqual([
      {
        path: "plannedFilesToEdit.1",
        message: "docs/export.md is twice in plannedFilesToEdit",
      },
    ]);
  });

  it("refuses another stamp at $schema", () => {
    for (const stamp of [
      schemaUrl("do-task", "0.47.0"),
      schemaUrl("phase-handoff", CURRENT_STAMPS["phase-handoff"]),
    ]) {
      const found = issuesOf(decodeDoTaskFile({ ...task, $schema: stamp }));
      expect(found.map(({ path }) => path)).toEqual(["$schema"]);
    }
  });

  it("decodes the spec's task.json and round-trips it through encode and decode", () => {
    const decoded = decodeDoTaskFile(task);
    if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
    expect(decoded.success).toEqual(task);
    const encoded: unknown = JSON.parse(
      JSON.stringify(Schema.encodeSync(DoTaskFileSchema)(decoded.success)),
    );
    expect(encoded).toEqual(task);
    expect(decodeDoTaskFile(encoded)).toEqual(decoded);
  });

  it("is read by the package at its current shape, $schema first", () => {
    const parsed = parseDoTask(task);
    expect(parsed).toEqual({ ok: true, shape: CURRENT_SHAPES["do-task"], value: task });
    if (parsed.ok) expect(Object.keys(parsed.value)[0]).toBe("$schema");
  });
});

describe("do-request", () => {
  it("decodes a machine's request and an operator's request", () => {
    const operator = {
      ...request,
      input: "arguments",
      requester: { kind: "operator", name: "Ada Lovelace", email: "ada@example.com" },
      modelSource: "task",
      effortSource: "catalog",
    };
    const effortOnly = { ...request, effort: "max", modelSource: "catalog", effortSource: "task" };
    for (const document of [request, operator, effortOnly]) {
      const decoded = decodeDoRequestFile(document);
      if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
      expect(decoded.success).toEqual(document);
      expect(Schema.encodeSync(DoRequestFileSchema)(decoded.success)).toEqual(document);
      expect(parseDoRequest(document)).toEqual({
        ok: true,
        shape: CURRENT_SHAPES["do-request"],
        value: document,
      });
    }
  });

  it("refuses a request without effortSource, or with a source outside task and catalog", () => {
    const { effortSource: _effortSource, ...missing } = request;
    expect(issuesOf(decodeDoRequestFile(missing)).map(({ path }) => path)).toEqual([
      "effortSource",
    ]);
    expect(
      issuesOf(decodeDoRequestFile({ ...request, effortSource: "flag" })).map(({ path }) => path),
    ).toEqual(["effortSource"]);
  });

  it("refuses machine:Not_Kebab's grant", () => {
    const found = issuesOf(
      decodeDoRequestFile({ ...request, requester: { kind: "machine", grant: "Not_Kebab" } }),
    );
    expect(found.map(({ path }) => path)).toEqual(["requester.grant"]);
  });
});
