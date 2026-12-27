// The doctrine sources a session followed, as its record names them: each with
// the sha256 of the exact text sent. Pure.
import { createHash } from "node:crypto";
import type { SessionInstructionsInput } from "./instructions.js";

/**
 * One doctrine a session followed: the bundled default doctrine skill, the
 * project's `.phax/doctrine/<kind>.md`, or the `--doctrine` file. Its own type:
 * a type test keeps it equal to the schema's.
 */
export type DoctrineSource =
  | { readonly kind: "default"; readonly name: string; readonly sha256: string }
  | { readonly kind: "project"; readonly path: string; readonly sha256: string }
  | { readonly kind: "file"; readonly path: string; readonly sha256: string };

/** What a session was sent first, and the doctrine sources that text holds, in the order sent. */
export interface SentInstructions {
  readonly text: string;
  readonly doctrine: readonly DoctrineSource[];
}

/** The sha256, in lowercase hex, of `text` encoded as UTF-8. */
export function sha256Of(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * The doctrine sources `sessionInstructions(input)` sent, in the order it sent
 * them: the doctrine in force (`default` by name, `project` by path), then the
 * session doctrine file (`file`, by path) when there is one, each with the
 * sha256 of the text sent.
 */
export function doctrineSourcesOf(input: SessionInstructionsInput): readonly DoctrineSource[] {
  const { doctrine } = input;
  const inForce: DoctrineSource =
    doctrine.kind === "default"
      ? { kind: "default", name: doctrine.name, sha256: sha256Of(doctrine.text) }
      : { kind: "project", path: doctrine.path, sha256: sha256Of(doctrine.text) };
  const sessionFile = input.sessionFile ?? null;
  return sessionFile === null
    ? [inForce]
    : [inForce, { kind: "file", path: sessionFile.path, sha256: sha256Of(sessionFile.text) }];
}
