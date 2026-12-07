import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { runner } from "../../../src/cli/commandLibrary/commander/index.js";
import { conformance } from "../../../src/cli/commandLibrary/contract/conformance/index.js";

// Acceptance tests of the environment gains (env-at-the-boundary plan, phase-01): one per new
// conformance case, and one per existing case whose expectation the gains change. Today's runner
// ignores the stubbed contract fields, so each case is not held, and each test is expected to
// fail until phase-02 implements the gains.
const report = await Effect.runPromise(conformance(runner));

const entryOf = (id: string) => report.cases.find((each) => each.id === id);

describe("Commander's runner holds the environment gains", () => {
  it("env.program-decoded holds", () => {
    const entry = entryOf("env.program-decoded");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("env.program-refused holds", () => {
    const entry = entryOf("env.program-refused");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("program.preflight-order holds", () => {
    const entry = entryOf("program.preflight-order");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("program.preflight-value holds", () => {
    const entry = entryOf("program.preflight-value");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("env.program-free holds", () => {
    const entry = entryOf("env.program-free");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("catalogue.env holds", () => {
    const entry = entryOf("catalogue.env");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("help.environment holds", () => {
    const entry = entryOf("help.environment");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("usage.program-env holds", () => {
    const entry = entryOf("usage.program-env");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("usage.command-env holds", () => {
    const entry = entryOf("usage.command-env");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("flags.env-backed holds", () => {
    const entry = entryOf("flags.env-backed");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("usage.command-env-undescribed holds", () => {
    const entry = entryOf("usage.command-env-undescribed");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("program.guard holds", () => {
    const entry = entryOf("program.guard");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("catalogue.command holds", () => {
    const entry = entryOf("catalogue.command");
    expect(entry?.held, entry?.why).toBe(true);
  });

  it("catalogue.program holds", () => {
    const entry = entryOf("catalogue.program");
    expect(entry?.held, entry?.why).toBe(true);
  });
});
