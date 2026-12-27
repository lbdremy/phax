// The doctrine a fixture names when the doctrine does not matter: the default doctrine skill
// `name`, with the sha256 of `text`.
import { createHash } from "node:crypto";
import { Result } from "effect";
import type {
  BundledInstructions,
  ReviewInstructions,
} from "../../src/domain/doctrine/instructions.js";
import { decidePrincipleIds } from "../../src/domain/doctrine/principles.js";
import { type DoctrineSource } from "../../src/domain/doctrine/sources.js";
import type { CodeReviewDoctrineSource } from "../../src/schemas/doctrineSource.js";

export function defaultDoctrine(
  text = "# doctrine\n",
  name = "phax-spec-doctrine",
): readonly DoctrineSource[] {
  return [{ kind: "default", name, sha256: createHash("sha256").update(text).digest("hex") }];
}

/** The doctrine a code-review fixture names when it does not matter: the default review doctrine. */
export function defaultReviewDoctrine(
  text = "# review\n",
  name = "phax-review-doctrine",
): readonly CodeReviewDoctrineSource[] {
  return [{ kind: "default", name, sha256: createHash("sha256").update(text).digest("hex") }];
}

/**
 * What a code review reads from the bundle, when only the doctrine's text matters: an empty
 * contract and `text` as the default review doctrine. With no project doctrine at the run base,
 * the review is sent `text` and its record names `defaultReviewDoctrine(text)`.
 */
export function reviewInstructions(text: string): ReviewInstructions {
  return {
    contract: { interactive: "", headless: "" },
    defaultDoctrine: { name: "phax-review-doctrine", text },
  };
}

/**
 * What a use case reads from the bundle, when only the doctrine's text matters: an empty
 * contract and `text` as the default doctrine skill `name`. With no project doctrine in the
 * test's repository, the session is sent `text` and its record names `defaultDoctrine(text, name)`.
 */
export function sentInstructions(text: string, name = "phax-spec-doctrine"): BundledInstructions {
  return { contract: "", defaultDoctrine: { name, text } };
}

/** The ids a decide verdict may cite under a doctrine in force that reads `text`, in document order. */
export function citableIds(text: string): readonly string[] {
  const ids = decidePrincipleIds({
    doctrine: { kind: "default", name: "phax-decide-spec-doctrine", text },
    sessionFile: null,
  });
  if (Result.isFailure(ids)) throw new Error(ids.failure);
  return [...ids.success];
}
