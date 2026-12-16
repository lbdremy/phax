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

  // A refusal that states its own remedy keeps the generic one's recheck: `phax validate`, then
  // the editor's `$schema`, on its single help line, before where to read more.
  describe.each([
    {
      refusal: "the retired oracles key",
      message:
        "/home/me/.phax/config.json: `oracles` is no longer read\nhelp: write `acceptance` in its place",
      help: "help: write `acceptance` in its place, then run `phax validate` to check it again.",
    },
    {
      refusal: "the missing project name",
      message:
        'the project name is missing in `phax.json`\nhelp: add a `name` field, for example `"name": "louloupapers"`',
      help: 'help: add a `name` field, for example `"name": "louloupapers"`, then run `phax validate` to check it again.',
    },
    {
      refusal: "the missing beforeGate",
      message:
        '`phax.json` is missing `beforeGate`\nhelp: write `"beforeGate": []` to run no before-gate step\nmore: docs/upgrading.md',
      help: 'help: write `"beforeGate": []` to run no before-gate step, then run `phax validate` to check it again.',
    },
    {
      refusal: "the stale providers.json fields",
      message:
        "`/home/me/.phax/providers.json` carries fields that phax no longer reads:\n  - providers.x.y: gone\nhelp: run `phax agent setup providers --yes` to drop them, or delete them from the file",
      help: "help: run `phax agent setup providers --yes` to drop them, or delete them from the file, then run `phax validate` to check it again.",
    },
  ])("$refusal", ({ message, help }) => {
    it("keeps the recheck through phax validate and the editor's $schema on its one help line", () => {
      const { out, errors } = makeFakeOut();
      reportConfigError(new ConfigValidationError({ message }), out);
      const lines = errors.join("\n").split("\n");
      const helpLines = lines.filter((line) => line.startsWith("help: "));
      expect(helpLines).toEqual([
        `${help} Your editor checks each layer against the published schema that its \`$schema\` names.`,
      ]);
      expect(lines.findIndex((line) => line.startsWith("help: "))).toBeGreaterThan(0);
      if (message.includes("\nmore: ")) expect(lines.at(-1)).toBe("more: docs/upgrading.md");
    });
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
