// Shiki's Bash grammar reads every argument of a command as a string, and cuts
// `<plan>` in pieces as if it were a redirection. This transformer
// (site/rspress.config.ts) gives a shell line the colours phax.run gives it:
// an option in the constants' colour, a placeholder in the parameters', a bare
// word as plain text; a path or a quoted string stays a string.

/** The part of a Shiki line's tree (hast) this reads and writes. */
export interface ShellNode {
  readonly type: string;
  readonly value?: string;
  properties?: Record<string, unknown>;
  children?: Array<ShellNode>;
}

const SHELLS = new Set(["bash", "sh", "shell", "zsh"]);
const STRING = "color:var(--shiki-token-string)";
const OPTION = "color:var(--shiki-token-constant)";
const PLACEHOLDER = "color:var(--shiki-token-parameter)";
const PLAIN = "color:var(--shiki-foreground)";
/** `<` and up to four pieces, none a space, closed by `>`. */
const PLACEHOLDER_PIECES = 6;

function text(node: ShellNode | undefined): string {
  return node?.value ?? (node?.children ?? []).map((child) => text(child)).join("");
}

function paint(node: ShellNode, style: string): void {
  node.properties = { ...node.properties, style };
}

/** How many of `spans` from `start` spell one `<placeholder>`; 0 when they do not. */
function placeholderLength(spans: ReadonlyArray<ShellNode>, start: number): number {
  if (text(spans[start]).trimStart() !== "<") return 0;
  let spelled = "";
  for (let length = 1; length <= PLACEHOLDER_PIECES; length += 1) {
    const span = spans[start + length - 1];
    if (span === undefined) return 0;
    spelled += text(span);
    if (/^\s*<[\w./:-]+>$/.test(spelled)) return length;
  }
  return 0;
}

/** Recolours one line's spans in place. */
export function colourShellLine(line: ShellNode): void {
  const spans = line.children ?? [];
  let index = 0;
  while (index < spans.length) {
    const length = placeholderLength(spans, index);
    if (length > 0) {
      for (const span of spans.slice(index, index + length)) paint(span, PLACEHOLDER);
      index += length;
      continue;
    }
    const span = spans[index];
    if (span?.properties?.["style"] === STRING) {
      const word = text(span).trim();
      if (/^--?[a-z][\w-]*$/i.test(word)) paint(span, OPTION);
      else if (/^[a-z][a-z-]*$/.test(word)) paint(span, PLAIN);
    }
    index += 1;
  }
}

/** Whether a code block's language is a shell's. */
export function isShell(language: string): boolean {
  return SHELLS.has(language);
}
