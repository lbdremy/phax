// The doctrine a fixture names when the doctrine does not matter: the default doctrine skill
// `name`, with the sha256 of `text`.
import { createHash } from "node:crypto";
import { type DoctrineSource, type SentInstructions } from "../../src/domain/doctrine/sources.js";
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

/** What a session was sent first, when only its text matters: `text`, and its default doctrine. */
export function sentInstructions(text: string, name = "phax-spec-doctrine"): SentInstructions {
  return { text, doctrine: defaultDoctrine(text, name) };
}
