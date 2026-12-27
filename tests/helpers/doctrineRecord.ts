// The doctrine a fixture names when the doctrine does not matter: the default doctrine skill
// `name`, with the sha256 of `text`.
import { createHash } from "node:crypto";
import type { BundledInstructions } from "../../src/domain/doctrine/instructions.js";
import { type DoctrineSource } from "../../src/domain/doctrine/sources.js";
import type { CodeReviewDoctrineSource } from "../../src/schemas/doctrineSource.js";

export function defaultDoctrine(
  text = "# doctrine\n",
  name = "phax-spec-doctrine",
): readonly DoctrineSource[] {
  return [{ kind: "default", name, sha256: createHash("sha256").update(text).digest("hex") }];
}

/** The doctrine a code-review fixture names when it does not matter: the default review skill. */
export function defaultReviewDoctrine(
  text = "# review\n",
  name = "phax-review",
): readonly CodeReviewDoctrineSource[] {
  return [{ kind: "default", name, sha256: createHash("sha256").update(text).digest("hex") }];
}

/**
 * What a use case reads from the bundle, when only the doctrine's text matters: an empty
 * contract and `text` as the default doctrine skill `name`. With no project doctrine in the
 * test's repository, the session is sent `text` and its record names `defaultDoctrine(text, name)`.
 */
export function sentInstructions(text: string, name = "phax-spec-doctrine"): BundledInstructions {
  return { contract: "", defaultDoctrine: { name, text } };
}
