// stampLayerText: the byte-keeping text edit of `phax schema upgrade` (ac-upgrade-rewrites).
import * as fc from "fast-check";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { stampLayerText } from "../../../src/domain/config/stampLayerText.js";

const URL = "https://example.test/schemas/garden-config/9.9.9.schema.json";
const STAMP = `"$schema": ${JSON.stringify(URL)}`;

function stamped(text: string): string {
  const result = stampLayerText(text, URL);
  if (Result.isFailure(result)) throw new Error(result.failure.message);
  return result.success;
}

describe("stampLayerText examples", () => {
  it("multi-line: drops $schema and version with their lines, the stamp takes the first member's indentation", () => {
    const text =
      '{\n  "$schema": "./phax.schema.json",\n  "version": 1,\n  "name": "garden",\n  "publish": {\n    "auto": false\n  }\n}\n';
    expect(stamped(text)).toBe(
      `{\n  ${STAMP},\n  "name": "garden",\n  "publish": {\n    "auto": false\n  }\n}\n`,
    );
  });

  it("one line: the stamp follows the brace", () => {
    expect(stamped('{ "version": 1, "name": "garden" }')).toBe(`{ ${STAMP}, "name": "garden" }`);
    expect(stamped('{"version":1,"name":"garden"}')).toBe(`{ ${STAMP}, "name":"garden"}`);
  });

  it("an empty object, or one left empty, becomes the stamp alone", () => {
    expect(stamped("{}")).toBe(`{ ${STAMP} }`);
    expect(stamped("{}\n")).toBe(`{ ${STAMP} }\n`);
    expect(stamped('{\n  "version": 1\n}\n')).toBe(`{ ${STAMP} }\n`);
    expect(stamped('{ "$schema": "./phax.schema.json", "version": 1 }')).toBe(`{ ${STAMP} }`);
  });

  it("version last: the comma before it goes", () => {
    expect(stamped('{\n  "name": "garden",\n  "version": 1\n}\n')).toBe(
      `{\n  ${STAMP},\n  "name": "garden"\n}\n`,
    );
    expect(stamped('{ "name": "garden", "version": 1 }')).toBe(`{ ${STAMP}, "name": "garden" }`);
  });

  it("$schema and version both last: every comma before them goes", () => {
    expect(
      stamped('{\n  "name": "garden",\n  "version": 1,\n  "$schema": "./phax.schema.json"\n}'),
    ).toBe(`{\n  ${STAMP},\n  "name": "garden"\n}`);
  });

  it("$schema between kept members: only its own line goes", () => {
    expect(stamped('{\n  "name": "garden",\n  "$schema": "./x",\n  "agent": {}\n}')).toBe(
      `{\n  ${STAMP},\n  "name": "garden",\n  "agent": {}\n}`,
    );
  });

  it("both absent: only the stamp is inserted", () => {
    const text = '{\n  "state": {\n    "root": "/work/garden"\n  }\n}\n';
    expect(stamped(text)).toBe(
      `{\n  ${STAMP},\n  "state": {\n    "root": "/work/garden"\n  }\n}\n`,
    );
  });

  it("tabs keep their indentation", () => {
    expect(stamped('{\n\t"version": 1,\n\t"name": "garden"\n}')).toBe(
      `{\n\t${STAMP},\n\t"name": "garden"\n}`,
    );
  });

  it("CRLF line ends are kept, and the stamp's line ends with one", () => {
    expect(stamped('{\r\n  "version": 1,\r\n  "name": "garden"\r\n}\r\n')).toBe(
      `{\r\n  ${STAMP},\r\n  "name": "garden"\r\n}\r\n`,
    );
  });

  it("strings holding $schema, braces, quotes and escapes are left alone", () => {
    const text =
      '{\n  "version": 1,\n  "name": "garden",\n  "note": "\\"$schema\\": {not a member} ]",\n  "path": "C:\\\\garden\\\\"\n}';
    expect(stamped(text)).toBe(
      `{\n  ${STAMP},\n  "name": "garden",\n  "note": "\\"$schema\\": {not a member} ]",\n  "path": "C:\\\\garden\\\\"\n}`,
    );
  });

  it("a nested version or $schema key is kept", () => {
    const text =
      '{\n  "version": 1,\n  "agent": {\n    "version": 2,\n    "$schema": "x"\n  },\n  "steps": [{ "version": 3 }]\n}';
    expect(stamped(text)).toBe(
      `{\n  ${STAMP},\n  "agent": {\n    "version": 2,\n    "$schema": "x"\n  },\n  "steps": [{ "version": 3 }]\n}`,
    );
  });

  it("an escaped key naming $schema is a $schema member", () => {
    expect(stamped('{ "\\u0024schema": "./x", "name": "garden" }')).toBe(
      `{ ${STAMP}, "name": "garden" }`,
    );
  });

  it("a stamped text stamps to itself", () => {
    const once = stamped(
      '{\n  "$schema": "./phax.schema.json",\n  "version": 1,\n  "name": "garden"\n}\n',
    );
    expect(stamped(once)).toBe(once);
  });

  it("refuses a text that is not a single top-level JSON object", () => {
    for (const text of ["", "[]", '"garden"', "null", "{", '{ "name": "garden" } {}', "{,}"]) {
      expect(Result.isFailure(stampLayerText(text, URL)), JSON.stringify(text)).toBe(true);
    }
  });
});

const jsonValue = fc.jsonValue({ maxDepth: 3 });
// An array-index key is enumerated before every other, and `__proto__` is no own key of a
// literal: neither can follow the stamp in an object's key order.
const memberKey = fc
  .string({ maxLength: 8 })
  .filter((key) => !/^(0|[1-9]\d*)$/.test(key) && key !== "__proto__");
const layerObject = fc.dictionary(
  fc.oneof(fc.constantFrom("$schema", "version", "name", "agent"), memberKey),
  jsonValue,
  { maxKeys: 6 },
);

describe("stampLayerText property", () => {
  it("parses to the input minus version and $schema with the new $schema first, and stamping twice equals stamping once", () => {
    fc.assert(
      fc.property(layerObject, fc.constantFrom(0, 1, 2, 4, "\t"), (object, indent) => {
        const text = JSON.stringify(object, null, indent);
        const once = stamped(text);
        const { $schema: _schema, version: _version, ...kept } = object;
        const parsed: unknown = JSON.parse(once);
        expect(parsed).toEqual({ $schema: URL, ...kept });
        expect(Object.keys(parsed ?? {})[0]).toBe("$schema");
        expect(stamped(once)).toBe(once);
      }),
      { seed: 20_261_214, numRuns: 300 },
    );
  });
});
