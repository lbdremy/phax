import { Result } from "effect";

// A contract skill holds its kind's rules and two sorts of marked blocks. A
// layout block holds what only an interactive agent needs: the Markdown it
// writes by hand, and how it names, approves and archives the file. A headless
// session answers JSON that phax renders, names and moves through its
// lifecycle, so it gets the contract without those blocks. A pointer block
// tells an agent that loaded the skill by itself where to find the doctrine. No
// session phax starts gets it: phax sends the doctrine in force, and the file
// or skill the pointer names may have been changed by the very agent whose work
// is under review. Pure text functions.

type BlockKind = "layout" | "pointer";

const BLOCKS = [
  { kind: "layout", begin: "<!-- BEGIN layout -->", end: "<!-- END layout -->" },
  { kind: "pointer", begin: "<!-- BEGIN pointer -->", end: "<!-- END pointer -->" },
] as const satisfies ReadonlyArray<{ kind: BlockKind; begin: string; end: string }>;

/** The lines of the skill after its leading YAML frontmatter block (`---` … `---`), if it has one. */
function bodyStart(lines: readonly string[]): number {
  if (lines[0] !== "---") return 0;
  const close = lines.indexOf("---", 1);
  return close === -1 ? 0 : close + 1;
}

const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === "";

/**
 * The contract the headless sessions phax starts receive: the skill text
 * without its YAML frontmatter and without every layout and pointer block,
 * marker lines included. Every other line is kept, in order, except the blank
 * lines that would double one already kept where a block or the frontmatter was
 * cut. A marker counts only as a whole line. Fails, naming the line (1-based,
 * in the skill file), on an end marker without its begin, a begin inside an open
 * block, or a block left open.
 */
export function headlessContract(skillText: string): Result.Result<string, string> {
  return withoutBlocks(skillText, ["layout", "pointer"]);
}

/**
 * The contract the interactive sessions phax starts receive: as
 * `headlessContract`, but with the layout blocks and their marker lines kept.
 */
export function interactiveContract(skillText: string): Result.Result<string, string> {
  return withoutBlocks(skillText, ["pointer"]);
}

function withoutBlocks(
  skillText: string,
  dropped: readonly BlockKind[],
): Result.Result<string, string> {
  const lines = skillText.split("\n");
  const kept: string[] = [];
  let open: { readonly block: (typeof BLOCKS)[number]; readonly at: number } | null = null;
  let afterCut = true;
  for (let index = bodyStart(lines); index < lines.length; index++) {
    const line = lines[index] ?? "";
    const number = index + 1;
    const begins = BLOCKS.find((block) => block.begin === line);
    const ends = BLOCKS.find((block) => block.end === line);
    if (begins !== undefined && open !== null) {
      return Result.fail(
        `line ${number}: ${line} inside the ${open.block.kind} block opened on line ${open.at}`,
      );
    }
    if (ends !== undefined && open?.block.kind !== ends.kind) {
      return Result.fail(`line ${number}: ${line} without a ${ends.begin} before it`);
    }
    if (begins !== undefined) open = { block: begins, at: number };
    const cut = open !== null && dropped.includes(open.block.kind);
    if (ends !== undefined) open = null;
    if (cut) {
      afterCut = true;
      continue;
    }
    if (afterCut && isBlank(line) && isBlank(kept.at(-1))) continue;
    afterCut = false;
    kept.push(line);
  }
  if (open !== null) {
    return Result.fail(`line ${open.at}: ${open.block.begin} is never closed by ${open.block.end}`);
  }
  return Result.succeed(kept.join("\n"));
}
