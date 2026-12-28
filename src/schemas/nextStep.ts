// A next step: one phax command an answer or a refusal suggests, as data. The
// one definition of the shape every builder of steps returns and every
// renderer reads. Every key is required. Imports only effect, so the schemas
// package can carry it.
import { Schema } from "effect";

/** A next step: exactly these three keys, in this order. */
export const NextStep = Schema.Struct({
  // `Literals`, not `Literal`: with a lone literal as its first element, Effect drops the array from
  // the union before reading it, and the refusal names neither the first word nor `phax`.
  argv: Schema.NullOr(
    Schema.TupleWithRest(Schema.Tuple([Schema.Literals(["phax"])]), [Schema.String]),
  ).annotate({
    description:
      "The command to run, one argument per element, unquoted, starting with `phax`; null when it cannot be run as is, and `why` says what to do.",
  }),
  // The `u` flag makes Effect export the pattern to the JSON Schema.
  why: Schema.String.check(
    Schema.isPattern(/^\S(?:[\s\S]*\S)?$/u, {
      message: "Expected a non-empty string with no leading or trailing whitespace",
    }),
  ).annotate({ description: "One sentence that says what the step is for." }),
  approval: Schema.Literals(["operator", "none"]).annotate({
    description: "Whether a person must agree before the step is run: `operator`, or `none`.",
  }),
});

export type NextStep = typeof NextStep.Type;

export type Approval = NextStep["approval"];
