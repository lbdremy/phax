// The citable principle ids of a doctrine, and the rules a decide session puts on its session
// doctrine file. Pure.
import { Result } from "effect";
import type { DoctrineInForce, SessionDoctrineFile } from "./instructions.js";

const FENCE = /^\s*(`{3,}|~{3,})/;
// Optional indentation, a bullet (`-`, `*`, `+`) or an ordered marker (`1.`,
// `1)`), then a backticked id as the first thing in the item's content.
const LIST_ITEM_ID = /^\s*(?:[-*+]|\d+[.)])\s+`([A-Za-z][A-Za-z0-9]*)`/;

/**
 * The citable principle ids of a doctrine text: the backticked ids that open
 * list items, in document order, deduplicated. Only the opening id counts — a
 * parenthesised id after it, or an id named later in the item's prose, is not
 * citable. Lines inside fenced code blocks are skipped.
 */
function principleIdsOf(text: string): readonly string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const id = LIST_ITEM_ID.exec(line)?.[1];
    if (id !== undefined && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/** How a refusal names the doctrine in force: the default skill by name, the project's by path. */
const doctrineName = (doctrine: DoctrineInForce): string =>
  doctrine.kind === "default" ? `\`${doctrine.name}\`` : `\`${doctrine.path}\``;

/**
 * The ids a decide verdict may cite: those of the doctrine in force, then the
 * session doctrine file's, in document order. A doctrine in force may define
 * none, and then a verdict cites nothing. A session doctrine file on decide
 * must define at least one id and redefine none of the doctrine in force's:
 * the failure says which rule it breaks, naming the file (and every id it
 * redefines). Spec and plan sessions put no such rule on their file.
 */
export function decidePrincipleIds(input: {
  readonly doctrine: DoctrineInForce;
  readonly sessionFile: SessionDoctrineFile | null;
}): Result.Result<ReadonlySet<string>, string> {
  const { doctrine, sessionFile } = input;
  const inForce = principleIdsOf(doctrine.text);
  if (sessionFile === null) return Result.succeed(new Set(inForce));
  const fileIds = principleIdsOf(sessionFile.text);
  if (fileIds.length === 0) {
    return Result.fail(
      `the doctrine file \`${sessionFile.path}\` defines no principle id: no list item opens with a backticked id\nhelp: open at least one list item with a backticked id, or leave out \`--doctrine\``,
    );
  }
  const defined = new Set(inForce);
  const overlap = fileIds.filter((id) => defined.has(id));
  if (overlap.length > 0) {
    return Result.fail(
      `the doctrine file \`${sessionFile.path}\` redefines ${overlap.map((id) => `\`${id}\``).join(", ")}, already defined by the doctrine in force, ${doctrineName(doctrine)}\nhelp: give the file's principles ids of their own`,
    );
  }
  return Result.succeed(new Set([...inForce, ...fileIds]));
}
