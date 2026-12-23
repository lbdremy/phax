/**
 * The command spans a plan's Detailed instructions name (spec run-robustness §4). A span is the
 * text of an inline code node under a phase's `### Detailed instructions` heading that reads as a
 * command: several words, the first a command name. Fenced code and every other section are never
 * read. Pure: no I/O.
 */
import type { Nodes, RootContent } from "mdast";
import { readPlanInstructionNodes } from "./parsePlanMarkdown.js";

const COMMAND_NAME_RE = /^[a-z0-9._-]+$/;

/**
 * True for a span of at least two whitespace-separated words whose first word holds only
 * lowercase letters, digits, `.`, `_` and `-`: so the first word has no `/`, `:`, `(`, `=` or `$`
 * and a path, a file name alone, a call or an assignment is not a command.
 */
function isCommandSpan(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length >= 2 && COMMAND_NAME_RE.test(words[0]!);
}

export interface PhaseCommandSpans {
  readonly phase: string;
  /** The deduplicated command spans, whitespace normalised, in order of appearance. */
  readonly spans: readonly string[];
}

// The inline code values under `nodes`, in document order, walked with an explicit stack so a
// deeply nested plan cannot overflow the call stack. A fenced code node is not inline code.
function inlineCodeValues(nodes: readonly RootContent[]): readonly string[] {
  const values: string[] = [];
  const stack: Nodes[] = nodes.toReversed();
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node.type === "inlineCode") {
      values.push(node.value);
    } else if ("children" in node) {
      for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]!);
    }
  }
  return values;
}

/**
 * For each phase of the plan, in document order, the command spans of the inline code under its
 * `### Detailed instructions` heading. A phase with no such section, or no span, has an empty list.
 */
export function readInstructionCommandSpans(planMd: string): readonly PhaseCommandSpans[] {
  return readPlanInstructionNodes(planMd).map(({ phase, nodes }) => {
    const spans = new Set<string>();
    for (const value of inlineCodeValues(nodes)) {
      if (isCommandSpan(value)) spans.add(value.trim().split(/\s+/).join(" "));
    }
    return { phase, spans: [...spans] };
  });
}
