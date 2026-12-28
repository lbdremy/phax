// The constructor of a next step whose command can be run as is.
import type { Approval, NextStep } from "../../schemas/nextStep.js";

/** `phax` plus the words, each word exactly one argument, unquoted and unescaped. */
export function phaxStep(
  words: readonly string[],
  why: string,
  approval: Approval,
): NextStep & { readonly argv: NonNullable<NextStep["argv"]> } {
  return { argv: ["phax", ...words], why, approval };
}
