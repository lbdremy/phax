# Brief — every way out of the type checker is refused by default, and allowed only by name

Status: brief, 2026-12-01, spec to author. Owner: roadmap session.

## Why

A type is a claim the compiler checks. Several constructs let the code make that claim without
the compiler checking it, and a wrong claim then travels as far as a value does: a proof
(`docs/briefs/archive/preflight-proofs.md`, landed in #289) is only unforgeable if nothing can claim a value is one.
phax already refuses one of these constructs by default; the others pass unseen.

The inventory of 2026-12-01 (oxlint 1.93.0, type-aware, `.oxlintrc.json` with the
`correctness` and `suspicious` categories as errors, checked on a probe file and counted over the
repository):

| Escape | Rule | Today | `src/` / `tests/` |
| --- | --- | --- | --- |
| a narrowing assertion (`x as T`, `<T>x`, `x as unknown as T`) | `typescript/no-unsafe-type-assertion` | on; every existing one is a `lint-baseline.json` entry with reason `debt` | 153 / 1 804 |
| a widening assertion (`x as unknown`), `as const` | — | allowed, and safe | — |
| a non-null assertion (`x!`) | `typescript/no-non-null-assertion` | off | 147 / 889 |
| an `any` that flows (`JSON.parse(s).path`) | `typescript/no-unsafe-assignment`, `-member-access`, `-argument`, `-return`, `-call` | off; `no-explicit-any` only refuses the word `any` | 41 / 945 |
| a `@ts-ignore` or `@ts-nocheck` | `typescript/ban-ts-comment` | off | 0 / 22 |
| a user-defined type predicate (`x is T`, `asserts x is T`) | none in oxlint or typescript-eslint | unseen | 81 / not counted |

A predicate is an assertion in another syntax: the compiler believes the function's `boolean`, so
a body that checks less than it claims narrows a value to a type it does not have.

## The direction (the operator, 2026-12-01)

1. **Refused by default, allowed by name.** Every escape in the table fails `pnpm lint` unless
   `lint-baseline.json` accepts it, as narrowing assertions already do. The existing ones are
   written into the baseline as `debt` when each rule is turned on, so no run is stopped by the
   change, and the tightening of `gate-tolerances` lowers them as they are paid.
2. **`as unknown` stays free**: widening loses information and claims nothing.
3. **A wanted exception is not debt.** An escape that is meant to stay (a proof's constructor, a
   test of the type checker itself under `tests/type/`) carries its own reason in the baseline, so
   a clean-up never "pays" it, and a reader sees why it is there.
4. **Predicates get a rule of phax's own**, since no linter has one: an oxlint JS plugin, or an
   architectural guard reading the syntax tree as the `process.env` guard does (#287). Whichever
   the spec chooses, its exceptions live in a baseline the operator owns.

## The routes that need neither an assertion nor a predicate

What code is asked to use instead, which the spec turns into the rules' help text:

- **A schema decode** for any value from outside (`unknown` from a file, a process, JSON): the
  schema checks the value at run time and returns it typed, branded with `Schema.brand` when it
  is a nominal type (`src/domain/branded.ts` does this today). The one assertion lives in Effect,
  behind a check. This is already the repository's rule for external input (`AGENTS.md`).
- **The compiler's own narrowing** (`typeof`, `instanceof`, `in`, `Array.isArray`, a discriminant,
  an equality), and building a new value from the narrowed fields rather than asserting the
  original one: `if (typeof x === "object" && x !== null && "path" in x && typeof x.path ===
  "string") return { path: x.path };`.
- **Effect's brand constructors** (`Brand.nominal`, `Brand.make` with a filter, `Brand.check`
  with schema checks; Effect 4.1.4): the constructor holds the assertion, the code calls it. A
  `nominal` constructor checks nothing, so whoever can call it can mint the brand: for a proof it
  must stay module-private, and only an architectural guard can say so, since the lint sees no
  assertion in the code. `preflight-proofs` (#289) settled how phax mints a proof: one named `as`
  in `definePreflight` (`src/app/proof.ts`, a lint-baseline entry with its own reason), a class
  mark no spread copies, and the guard of #290 on where `definePreflight` is called.

## What the spec must cover

- Each rule turned on, its options (`ban-ts-comment` keeps `@ts-expect-error` with a description,
  which `tests/type/` relies on), and the baseline written for it.
- The reasons a baseline entry may carry besides `debt`, and who may write each.
- The predicate rule: where it lives, what it counts (a predicate, an `asserts` function), and
  whether a predicate whose body is one schema's `is` is exempt.
- The order: the rules are cheap to turn on (one baseline each) and cross-cutting to pay; a
  turn-on touches only the configuration and the baseline, so it runs alone and touches no code.

## Out of scope

- Paying the debt: the folder-by-folder clean-ups, as for the existing lint and knip baselines.
- `preflight-proofs` itself, which only needs to know how a proof is minted.

## Constraints

- `.oxlintrc.json`, `lint-baseline.json` and the architectural guards are protected: the spec
  names the configuration and the rule; the operator writes them.
- No rule is turned on without its baseline in the same change: `main` stays green.
