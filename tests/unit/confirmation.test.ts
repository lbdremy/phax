import { describe, expect, it } from "vitest";
import {
  CONFIRMATION_REQUIRED_EXIT,
  type Confirmation,
  confirmationOf,
  confirmationRequiredMessage,
} from "../../src/domain/confirmation.js";

describe("confirmationOf", () => {
  const table: ReadonlyArray<{
    readonly dryRun: boolean;
    readonly yes: boolean;
    readonly expected: Confirmation;
  }> = [
    { dryRun: false, yes: false, expected: "required" },
    { dryRun: false, yes: true, expected: "yes" },
    { dryRun: true, yes: false, expected: "dry-run" },
    // dry-run-beats-yes: a call that asks for both only previews.
    { dryRun: true, yes: true, expected: "dry-run" },
  ];

  it.each(table)("dryRun=$dryRun yes=$yes is $expected", ({ dryRun, yes, expected }) => {
    expect(confirmationOf({ dryRun, yes })).toBe(expected);
  });
});

describe("confirmationRequiredMessage", () => {
  it("names the command, the action, --yes and --dry-run", () => {
    expect(
      confirmationRequiredMessage("resume", 'resume "example.garden-sync" from phase 3: phase-03'),
    ).toBe(
      'resume refused: it would resume "example.garden-sync" from phase 3: phase-03; pass --yes to proceed or --dry-run to preview only',
    );
  });

  it("is refused with exit 15", () => {
    expect(CONFIRMATION_REQUIRED_EXIT).toBe(15);
  });
});
