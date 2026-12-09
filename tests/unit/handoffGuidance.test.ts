import { describe, expect, it } from "vitest";
import { REQUIRED_HANDOFF_SECTIONS } from "../../src/app/handoffGuidance.js";

describe("REQUIRED_HANDOFF_SECTIONS", () => {
  it("has exactly four headings", () => {
    expect(REQUIRED_HANDOFF_SECTIONS).toHaveLength(4);
  });

  it("contains the four required headings in order", () => {
    expect(REQUIRED_HANDOFF_SECTIONS[0]).toBe("## What was delivered");
    expect(REQUIRED_HANDOFF_SECTIONS[1]).toBe("## Key decisions and why");
    expect(REQUIRED_HANDOFF_SECTIONS[2]).toBe("## Exact locations (file paths and exported names)");
    expect(REQUIRED_HANDOFF_SECTIONS[3]).toBe("## What the next phase needs to know");
  });
});
