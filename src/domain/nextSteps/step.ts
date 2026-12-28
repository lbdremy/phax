// The constructors of a next step: one whose command can be run as is, and one whose command
// needs a value phax does not know.
import type { Approval, NextStep } from "../../schemas/nextStep.js";
import { commandLine, shellWord } from "./render.js";

/** A step whose command can be run as is. */
export type RunnableStep = NextStep & { readonly argv: NonNullable<NextStep["argv"]> };

/** `phax` plus the words, each word exactly one argument, unquoted and unescaped. */
export function phaxStep(words: readonly string[], why: string, approval: Approval): RunnableStep {
  return { argv: ["phax", ...words], why, approval };
}

/** The step for a caller that is not in `place`, the only directory its command runs from: `argv`
 *  is null, and the why says where to run the command. */
export function stepRunFrom(step: NextStep, place: string): NextStep {
  const command = step.argv === null ? "" : `: \`${commandLine(step.argv)}\``;
  return {
    argv: null,
    why: `${step.why} Run it from ${place}${command}.`,
    approval: step.approval,
  };
}

/** A value phax does not know, under the name its reader knows it by. */
interface MissingValue {
  readonly missing: string;
  /** What the value is, where `the <missing>` does not say it. */
  readonly named?: string;
}

/** One word of an unwritten command: a known word, or its known and missing parts in order. */
export type TemplateWord = string | readonly (string | MissingValue)[];

/** `a`, then `a and b`, then `a, b and c`. */
function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The step of a command that needs a value phax does not know: `argv` is null, and the why holds
 *  the lead, the command with each missing value written `<name>`, then the missing names, as in
 *  ``Record them with `phax artifact decide a.md --verdicts <verdicts>`: the verdicts.`` */
export function unwrittenStep(
  lead: string,
  template: readonly TemplateWord[],
  approval: Approval,
): NextStep & { readonly argv: null } {
  const missing = new Set<string>();
  const words = template.map((word) => {
    if (typeof word === "string") return shellWord(word);
    return word
      .map((part) => {
        if (typeof part === "string") return shellWord(part);
        missing.add(part.named ?? `the ${part.missing}`);
        return `<${part.missing}>`;
      })
      .join("");
  });
  return {
    argv: null,
    why: `${lead} with \`${["phax", ...words].join(" ")}\`: ${listed([...missing])}.`,
    approval,
  };
}
