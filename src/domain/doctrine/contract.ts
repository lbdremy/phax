import { Result } from "effect";

// A contract skill holds its kind's rules and, between marker lines, what only
// an interactive agent needs: the Markdown it writes by hand, and how it names,
// approves and archives the file. A headless session answers JSON that phax
// renders, names and moves through its lifecycle, so it gets the contract
// without those blocks. Pure text functions.

const LAYOUT_BEGIN = "<!-- BEGIN layout -->";
const LAYOUT_END = "<!-- END layout -->";

/** The lines of the skill after its leading YAML frontmatter block (`---` … `---`), if it has one. */
function bodyStart(lines: readonly string[]): number {
  if (lines[0] !== "---") return 0;
  const close = lines.indexOf("---", 1);
  return close === -1 ? 0 : close + 1;
}

const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === "";

/**
 * The contract a headless session receives: the skill text without its YAML
 * frontmatter and without every layout block, marker lines included. Every
 * other line is kept, in order, except the blank lines that would double one
 * already kept where a block or the frontmatter was cut. A marker counts only
 * as a whole line. Fails, naming the line (1-based, in the skill file), on an
 * end marker without a begin, a begin inside an open block, or a block left
 * open.
 */
export function headlessContract(skillText: string): Result.Result<string, string> {
  const lines = skillText.split("\n");
  const kept: string[] = [];
  let openedAt: number | null = null;
  let afterCut = true;
  for (let index = bodyStart(lines); index < lines.length; index++) {
    const line = lines[index] ?? "";
    const number = index + 1;
    if (line === LAYOUT_BEGIN) {
      if (openedAt !== null) {
        return Result.fail(
          `line ${number}: ${LAYOUT_BEGIN} inside the layout block opened on line ${openedAt}`,
        );
      }
      openedAt = number;
    } else if (line === LAYOUT_END) {
      if (openedAt === null) {
        return Result.fail(`line ${number}: ${LAYOUT_END} without a ${LAYOUT_BEGIN} before it`);
      }
      openedAt = null;
      afterCut = true;
    } else if (openedAt === null) {
      if (afterCut && isBlank(line) && isBlank(kept.at(-1))) continue;
      afterCut = false;
      kept.push(line);
    }
  }
  if (openedAt !== null) {
    return Result.fail(`line ${openedAt}: ${LAYOUT_BEGIN} is never closed by ${LAYOUT_END}`);
  }
  return Result.succeed(kept.join("\n"));
}
