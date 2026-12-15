import { describe, it, expect } from "vitest";
import type { OutputPort } from "../../../src/ports/output.js";
import { reportConfigError } from "../../../src/cli/commands/reportConfigError.js";
import { ConfigValidationError, OlderConfigLayersError } from "../../../src/domain/errors.js";

function makeFakeOut() {
  const errors: string[] = [];
  const out: OutputPort = {
    log: () => {},
    warn: () => {},
    error: (msg: string) => errors.push(msg),
  };
  return { out, errors };
}

describe("reportConfigError", () => {
  it("prints the error message", () => {
    const { out, errors } = makeFakeOut();
    const err = new ConfigValidationError({ message: "Missing required field: version" });
    reportConfigError(err, out);
    expect(errors.some((e) => e.includes("Missing required field: version"))).toBe(true);
  });

  it("includes path when present", () => {
    const { out, errors } = makeFakeOut();
    const err = new ConfigValidationError({
      message: "Invalid value",
      path: "gateProfiles.fast[0]",
    });
    reportConfigError(err, out);
    expect(errors.some((e) => e.includes("gateProfiles.fast[0]"))).toBe(true);
  });

  it("includes phax validate hint", () => {
    const { out, errors } = makeFakeOut();
    const err = new ConfigValidationError({ message: "some error" });
    reportConfigError(err, out);
    expect(errors.some((e) => e.includes("phax validate"))).toBe(true);
  });

  // An overlay's refusal names its file: the hint does not send the operator to phax.json alone.
  it("points at the overlay the error names, not only phax.json", () => {
    const { out, errors } = makeFakeOut();
    const err = new ConfigValidationError({
      message: '/home/me/.phax/config.json: "oracles" is no longer read: write "acceptance"',
    });
    reportConfigError(err, out);
    expect(errors.at(-1)).toContain(
      "in `phax.json`, or in the overlay that the error names (`phax.local.json` or the phax home's `config.json`)",
    );
  });

  // No local editor schema exists since 0.48.0: the hint names the published one the layer's
  // `$schema` points at, and sends nobody to phax schema upgrade, which only stamps 0.47 layers.
  it("names the published schema the editor reads, not phax schema upgrade", () => {
    const { out, errors } = makeFakeOut();
    const err = new ConfigValidationError({ message: "some error" });
    reportConfigError(err, out);
    expect(errors.at(-1)).toContain(
      "Your editor checks each layer against the published schema that its `$schema` names.",
    );
    expect(errors.some((e) => e.includes("phax schema upgrade"))).toBe(false);
    expect(errors.some((e) => e.includes("local schema"))).toBe(false);
  });

  // The older-shape refusal reads in the error type's order: the problem, each older layer with
  // its reason, the help line naming phax schema upgrade, then where to read more.
  it("prints the older-shape refusal problem first, then each layer, the help and more", () => {
    const { out, errors } = makeFakeOut();
    const err = new OlderConfigLayersError([
      { path: "/work/garden/phax.json", reason: '"version": 1, and no $schema' },
      { path: "/work/garden/phax.local.json", reason: "no $schema" },
    ]);
    reportConfigError(err, out);
    expect(errors.join("\n").split("\n")).toEqual([
      "error: configuration written for phax 0.47 or earlier is not read",
      '  /work/garden/phax.json: "version": 1, and no $schema',
      "  /work/garden/phax.local.json: no $schema",
      "help: run `phax schema upgrade`, review the change, then commit `phax.json`",
      "more: docs/upgrading.md",
    ]);
  });
});
