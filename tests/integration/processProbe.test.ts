import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { nodeProcessProbe } from "../../src/infra/processProbe.js";

// Only the test's own pid is asked about: the probe never reads another process.
describe("node process probe", () => {
  it("answers running for the test's own pid", async () => {
    expect(await Effect.runPromise(nodeProcessProbe.signal(process.pid))).toBe("running");
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")(
    "reads the same non-null start time twice for the test's own pid",
    async () => {
      const first = await Effect.runPromise(nodeProcessProbe.startedAt(process.pid));
      const second = await Effect.runPromise(nodeProcessProbe.startedAt(process.pid));
      expect(first).not.toBeNull();
      expect(second).toBe(first);
      expect(first).toMatch(process.platform === "linux" ? /^linux:\d+$/ : /^ps:\S/);
    },
  );
});
