// The one place a proof is minted. A proof is the checked value branded (`T & Brand.Brand<"Name">`):
// a use case that takes it in place of the raw value cannot be called without its preflight. Only
// `definePreflight` brands a proof, and only once its check has succeeded; nothing else, in src or
// tests, builds one.
import { Brand, Effect } from "effect";

/** The brand names a proof `P` carries. */
type ProofKeys<P> = P extends Brand.Brand<infer K> ? K : never;

/**
 * A preflight for the proof `P`: `definePreflight<P>()(check)` answers a function that runs
 * `check` over its input and, when it succeeds, brands the value it succeeded with as a `P`. A
 * check that fails fails the preflight with its own error, and nothing is branded.
 *
 * Annotate the check's parameter (`(home: PhaxHome) => …`): left unannotated, `I` is inferred as
 * `unknown` and the preflight then accepts any input, with no type error.
 */
export function definePreflight<P extends Brand.Brand<ProofKeys<P>>>(): <I, E, R>(
  check: (input: I) => Effect.Effect<Brand.Brand.Unbranded<P>, E, R>,
) => (input: I) => Effect.Effect<P, E, R> {
  const mint = Brand.nominal<P>();
  return (check) => (input) => Effect.map(check(input), mint);
}
