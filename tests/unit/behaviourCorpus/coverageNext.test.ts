// The finders of the coverage check, on in-memory fixtures: a format with a released
// snapshot and a `next` snapshot that adds a nested path, a required key, a pattern and an
// enum. What they return is what the coverage test prints.
import { describe, expect, it } from "vitest";
import {
  checkedSnapshots,
  uncoveredConstraints,
  uncoveredConstraintsMessage,
  unsetEncodedPathsMessage,
  unsetPaths,
  unsetPathsMessage,
  type JsonObject,
} from "../../behaviourCorpus/coverage.js";

const released: JsonObject = {
  properties: { $schema: { type: "string" }, name: { type: "string" } },
  required: ["$schema", "name"],
};

const next: JsonObject = {
  properties: {
    $schema: { type: "string" },
    name: { type: "string", pattern: "^[a-z]+$" },
    kind: { enum: ["a", "b"] },
    detail: { properties: { note: { type: "string" } } },
  },
  required: ["$schema", "name", "kind"],
};

const releasedDocument = { $schema: "x", name: "n" };
const nextDocument = { $schema: "x", name: "n", kind: "a", detail: { note: "z" } };

describe("coverage finders on a moved format", () => {
  it("names a next path no accepted next-shaped case sets", () => {
    // Only released-shaped documents are counted for `next`: the next-only paths stay unset.
    expect(unsetPaths(next, [releasedDocument])).toEqual(["detail", "detail.note", "kind"]);
    expect(unsetPathsMessage("fixture", "next")).toBe(
      "fixture next: paths no accepted current case sets",
    );
  });

  it.each([
    ["required", "constraint kind required"],
    ["pattern", "constraint name pattern"],
    ["enum", "constraint kind enum"],
  ])("names a next %s constraint without a refused case", (_keyword, name) => {
    const all = [
      "constraint kind enum",
      "constraint kind required",
      "constraint name pattern",
      "constraint name required",
    ];
    const refused = new Set(all.filter((candidate) => candidate !== name));
    expect(uncoveredConstraints(next, refused)).toEqual([name]);
    expect(uncoveredConstraintsMessage("fixture", "next")).toBe(
      "fixture next: constraints without a refused current case",
    );
  });

  it("does not ask for a case on constraint $schema required", () => {
    const refused = new Set([
      "constraint kind enum",
      "constraint kind required",
      "constraint name pattern",
      "constraint name required",
    ]);
    expect(uncoveredConstraints(next, refused)).toEqual([]);
  });

  it("names a next path no encode case sets", () => {
    expect(unsetPaths(next, [releasedDocument])).toContain("detail.note");
    expect(unsetEncodedPathsMessage("fixture", "next")).toBe(
      "fixture next: paths no encoded case sets",
    );
  });

  it("finds nothing when the cases cover both snapshots", () => {
    expect(unsetPaths(released, [releasedDocument])).toEqual([]);
    expect(unsetPaths(next, [nextDocument])).toEqual([]);
    expect(unsetPaths(next, [releasedDocument, nextDocument])).toEqual([]);
    const refused = new Set([
      "constraint name required",
      "constraint kind required",
      "constraint name pattern",
      "constraint kind enum",
    ]);
    expect(uncoveredConstraints(released, new Set(["constraint name required"]))).toEqual([]);
    expect(uncoveredConstraints(next, refused)).toEqual([]);
  });
});

describe("checkedSnapshots", () => {
  it("checks the highest release alone without next", () => {
    expect(checkedSnapshots(["0.9.0", "0.48.0"])).toEqual(["0.48.0"]);
  });

  it("checks next alone for a format born in the open release", () => {
    expect(checkedSnapshots(["next"])).toEqual(["next"]);
  });

  it("checks the highest release and next for a moved format", () => {
    expect(checkedSnapshots(["next", "0.9.0", "0.48.0"])).toEqual(["0.48.0", "next"]);
  });

  it("ignores pre-schema", () => {
    expect(checkedSnapshots(["pre-schema", "0.48.0"])).toEqual(["0.48.0"]);
    expect(checkedSnapshots(["pre-schema", "next"])).toEqual(["next"]);
  });

  it("throws without a snapshot", () => {
    expect(() => checkedSnapshots([])).toThrow(/no snapshot for/);
    expect(() => checkedSnapshots(["pre-schema"])).toThrow(/no snapshot for/);
  });
});
