// No captured refusal carries Effect's description of a whole type: a value that
// should have been an object or an array reads in phax's words (`Expected an
// object, actual …`), so the Effect 4 migration never has to reproduce Effect 3's
// type printer (operator decision of 2026-11-07, at the corpus review). Effect-free
// like the replay test: it reads the case files and the format snapshots only.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { asRecord, nullTagPaths } from "../../behaviourCorpus/coverage.js";
import { listCaseFiles, parseCaseFile } from "../../behaviourCorpus/corpus.js";

const casesRoot = fileURLToPath(new URL("../../behaviourCorpus/cases/", import.meta.url));
const snapshotsRoot = fileURLToPath(
  new URL("../../../packages/schemas/snapshots/", import.meta.url),
);
// Effect's descriptions of a whole type: an object or array type, a tuple, or one
// side of a transformed struct.
const WHOLE_TYPE = /Expected (\{ |ReadonlyArray<|readonly \[)|\((Encoded|Type) side\)/;
// A member of a union of JSON literals, which keeps today's `"a" | "b"` form;
// `null` and `undefined` count as literals.
const LITERAL = /^("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|true|false|null|undefined)$/;
// A refusal's label, after the path it sits at when it has one.
const EXPECTED = /(?:([^\s:]+): )?Expected (.+?), actual /g;

// A refusal path (`entries.0.phase`) in the snapshots' path notation (`entries[].phase`).
function schemaPath(path: string): string {
  return path
    .split(".")
    .reduce(
      (prefix, segment) =>
        /^\d+$/.test(segment) ? `${prefix}[]` : prefix === "" ? segment : `${prefix}.${segment}`,
      "",
    );
}

// The null tags of a subject: for a format, every path some snapshot of it declares as a
// null tag; none for any other subject.
function nullTagsOf(subject: string): ReadonlySet<string> {
  if (!subject.startsWith("formats/")) return new Set();
  const dir = join(snapshotsRoot, subject.slice("formats/".length));
  if (!existsSync(dir)) return new Set();
  return new Set(
    readdirSync(dir)
      .filter((name) => name.endsWith(".schema.json"))
      .flatMap((name) => {
        const snapshot: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
        return nullTagPaths(asRecord(snapshot) ?? {});
      }),
  );
}

// A union with a member that is not a literal reads `Expected one of …`; any other
// `a | b` label with such a member is an unprefixed Effect union description. The one
// exception is the null-tag rule's line, the non-null labels then `null`
// (`PhaseId | null`), and only at a key the subject's snapshots declare a null tag: a key
// one member of a union of objects declares null and another declares non-null.
function unprefixedUnion(refusal: string, nullTags: ReadonlySet<string>): boolean {
  return [...refusal.matchAll(EXPECTED)].some(([, path, label = ""]) => {
    if (label.startsWith("one of ")) return false;
    const members = label.split(" | ");
    if (members.at(-1) === "null" && path !== undefined && nullTags.has(schemaPath(path))) {
      return false;
    }
    return members.length > 1 && !members.every((member) => LITERAL.test(member));
  });
}

describe("behaviour corpus wording", () => {
  for (const path of listCaseFiles(casesRoot)) {
    const file = parseCaseFile(readFileSync(path, "utf8"), path);
    const nullTags = nullTagsOf(file.subject);
    it(`${file.subject} captures no Effect whole-type or union description`, () => {
      const offending = file.cases
        .filter(({ expected }) => expected !== null && !expected.ok)
        .filter(
          ({ expected }) =>
            expected !== null &&
            !expected.ok &&
            (WHOLE_TYPE.test(expected.refusal) || unprefixedUnion(expected.refusal, nullTags)),
        )
        .map(({ name }) => name);
      expect(offending).toEqual([]);
    });
  }
});

describe("the null-tag exception of the wording guard", () => {
  // A union of objects told apart by `kind`: `x` is a null tag with two differently
  // labelled non-null declarations; `y` is a plain nullable property of one member.
  const snapshot = {
    type: "object",
    properties: {
      item: {
        anyOf: [
          {
            type: "object",
            required: ["kind", "x", "y"],
            properties: {
              kind: { type: "string", enum: ["a"] },
              x: { type: "string", pattern: "^phase-\\d{2}$" },
              y: { anyOf: [{ type: "string" }, { type: "null" }] },
            },
          },
          {
            type: "object",
            required: ["kind", "x"],
            properties: { kind: { type: "string", enum: ["b"] }, x: { type: "number" } },
          },
          {
            type: "object",
            required: ["kind", "x"],
            properties: { kind: { type: "string", enum: ["c"] }, x: { type: "null" } },
          },
        ],
      },
    },
  };
  const nullTags = new Set(nullTagPaths(snapshot));

  it("reads the null tag from the snapshot, and only it", () => {
    expect([...nullTags]).toEqual(["item.x"]);
  });

  it("lets the null-tag rule's `A | B | null` through at the null tag", () => {
    expect(unprefixedUnion("item.x: Expected PhaseId | number | null, actual true", nullTags)).toBe(
      false,
    );
  });

  it("flags a plain nullable property's unprefixed `string | null`", () => {
    expect(unprefixedUnion("item.y: Expected string | null, actual 1", nullTags)).toBe(true);
  });

  it("flags the same label at a key that is no null tag", () => {
    expect(
      unprefixedUnion("item.x: Expected PhaseId | number | null, actual true", new Set()),
    ).toBe(true);
  });

  it("keeps `one of …` and literal unions as they are", () => {
    expect(unprefixedUnion("item.y: Expected one of string | null, actual 1", nullTags)).toBe(
      false,
    );
    expect(unprefixedUnion('kind: Expected "a" | "b" | null, actual 1', nullTags)).toBe(false);
  });
});
