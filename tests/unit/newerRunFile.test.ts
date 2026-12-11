import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { newerRunFileMessage } from "../../src/app/newerRunFile.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { readPublicationFile } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { preSchemaDocuments, validDocuments, withKey } from "./schemasPackage/documents.js";

const PATH = "/work/garden/.phax/runs/garden-sync/publication.json";
const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
const NEWER_RELEASE = `${major}.${minor + 1}.0`;
const newer = withKey(
  validDocuments.publication,
  "$schema",
  schemaUrl("publication", NEWER_RELEASE),
);

/** The reader's own message for `input`, which must be a refusal. */
function readerMessage(input: unknown): string {
  const read = readPublicationFile(PATH, input);
  if (Result.isSuccess(read)) throw new Error("the reader accepted the document");
  return read.failure.message;
}

function messageFor(content: string | null): Promise<string | null> {
  const fs = makeFakeFileSystem();
  if (content !== null) fs.impl.setFile(PATH, content);
  return Effect.runPromise(
    newerRunFileMessage(PATH, readPublicationFile).pipe(Effect.provide(fs.layer)),
  );
}

describe("newerRunFileMessage", () => {
  it.each([
    ["absent", null],
    ["not JSON", "garden beds, half written {"],
    ["undecodable", JSON.stringify({ $schema: schemaUrl("publication", PHAX_RELEASE), beds: 3 })],
    ["pre-schema", JSON.stringify(preSchemaDocuments.publication)],
    ["current", JSON.stringify(validDocuments.publication)],
  ])("answers null for a file that is %s", async (_row, content) => {
    expect(await messageFor(content)).toBeNull();
  });

  it("answers the reader's own message for a file stamped by a newer phax", async () => {
    const message = await messageFor(JSON.stringify(newer));
    expect(message).toBe(readerMessage(newer));
    expect(message).toContain("upgrade phax");
  });
});
