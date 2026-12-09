// The one place a proof is minted. A proof is the checked value branded and marked (`Proof<T, K>`):
// a use case that takes it in place of the raw value cannot be called without its preflight. Only
// `definePreflight` brands a proof, and only once its check has succeeded; nothing else, in src or
// tests, builds one.
import type { Brand } from "effect";
import { Effect } from "effect";

/**
 * The mark every proof carries besides its brand. A brand is a property, so an object spread
 * copies it: `{ ...home, path: "/elsewhere" }` would still type as a UsableHome. A class's private
 * member is not an own property of a spread, so a spread of a proof does not carry this mark and
 * is not a proof. Type-only: no value of this class exists at run time. Exported only so the
 * commands' inferred types can name it.
 */
export declare class ProofMark {
  private readonly proofMark: true;
}

/** A proof: the value `T` a preflight checked, branded `K`, and marked so no spread copies it. */
export type Proof<T, K extends string> = T & Brand.Brand<K> & ProofMark;

/**
 * A preflight for the proof `Proof<T, K>`: `definePreflight<T, K>()(check)` answers a function
 * that runs `check` over its input and, when it succeeds, marks the value it succeeded with as the
 * proof. A check that fails fails the preflight with its own error, and nothing is marked.
 *
 * Annotate the check's parameter (`(home: PhaxHome) => …`): left unannotated, `I` is inferred as
 * `unknown` and the preflight then accepts any input, with no type error.
 */
export function definePreflight<T, K extends string>(): <I, E, R>(
  check: (input: I) => Effect.Effect<T, E, R>,
) => (input: I) => Effect.Effect<Proof<T, K>, E, R> {
  // The one assertion to a proof type: the checked value becomes the proof only here, after its
  // check succeeded (oxlint-baseline.json names it).
  const mint = (value: T): Proof<T, K> => value as Proof<T, K>;
  return (check) => (input) => Effect.map(check(input), mint);
}
