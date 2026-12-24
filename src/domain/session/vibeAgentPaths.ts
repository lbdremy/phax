/** What Vibe's config.toml says about `agent_paths`. */
export type VibeAgentPaths =
  | { readonly kind: "none" }
  | { readonly kind: "paths"; readonly paths: readonly string[] }
  | { readonly kind: "unreadable" };

const UNREADABLE: VibeAgentPaths = { kind: "unreadable" };

const ESCAPES: Readonly<Record<string, string>> = {
  b: "\b",
  t: "\t",
  n: "\n",
  f: "\f",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

/** Reads a basic string whose opening quote is at `start`; null when it is not well formed. */
function readBasic(text: string, start: number): { value: string; end: number } | null {
  let value = "";
  let i = start + 1;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === '"') return { value, end: i + 1 };
    if (ch === "\n") return null;
    if (ch === "\\") {
      const next = text.charAt(i + 1);
      const simple = ESCAPES[next];
      if (simple !== undefined) {
        value += simple;
        i += 2;
        continue;
      }
      const width = next === "u" ? 4 : next === "U" ? 8 : 0;
      if (width === 0) return null;
      const hex = text.slice(i + 2, i + 2 + width);
      if (hex.length !== width || !/^[0-9a-fA-F]+$/.test(hex)) return null;
      const code = Number.parseInt(hex, 16);
      if (code > 0x10ffff) return null;
      value += String.fromCodePoint(code);
      i += 2 + width;
      continue;
    }
    value += ch;
    i += 1;
  }
  return null;
}

/** Reads a literal string whose opening quote is at `start`; null when it is not closed on its line. */
function readLiteral(text: string, start: number): { value: string; end: number } | null {
  let i = start + 1;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === "'") return { value: text.slice(start + 1, i), end: i + 1 };
    if (ch === "\n") return null;
    i += 1;
  }
  return null;
}

/** Reads the array whose `[` is at `start`: strings, comments and commas only. */
function readArray(text: string, start: number): string[] | null {
  const paths: string[] = [];
  let i = start + 1;
  let expectValue = true;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
    } else if (ch === "#") {
      while (i < text.length && text.charAt(i) !== "\n") i += 1;
    } else if (ch === "]") {
      return paths;
    } else if (ch === ",") {
      if (expectValue) return null;
      expectValue = true;
      i += 1;
    } else if (ch === '"' || ch === "'") {
      if (!expectValue) return null;
      if (text.startsWith(ch.repeat(3), i)) return null;
      const read = ch === '"' ? readBasic(text, i) : readLiteral(text, i);
      if (read === null) return null;
      paths.push(read.value);
      expectValue = false;
      i = read.end;
    } else {
      return null;
    }
  }
  return null;
}

/** Whether the rest of the line from `from` is blank or a comment. */
function endsLine(text: string, from: number): boolean {
  const newline = text.indexOf("\n", from);
  const rest = text.slice(from, newline === -1 ? text.length : newline).trim();
  return rest === "" || rest.startsWith("#");
}

/**
 * The top-level `agent_paths` of a Vibe config.toml. Read: a single-line or multi-line array of
 * basic or literal strings, with comments after elements and a trailing comma. Any other value
 * form is `unreadable`; an absent key is `none`. A key inside a `[table]` is not the top-level one.
 */
export function vibeAgentPathsOf(configText: string): VibeAgentPaths {
  let offset = 0;
  let found: VibeAgentPaths = { kind: "none" };
  while (offset < configText.length) {
    const newline = configText.indexOf("\n", offset);
    const lineEnd = newline === -1 ? configText.length : newline;
    const line = configText.slice(offset, lineEnd);
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) break;
    const key = /^(agent_paths|"agent_paths"|'agent_paths')[ \t]*=/.exec(trimmed);
    if (key !== null) {
      const valueAt = offset + line.indexOf(key[0]) + key[0].length;
      let at = valueAt;
      while (configText.charAt(at) === " " || configText.charAt(at) === "\t") at += 1;
      if (configText.charAt(at) !== "[") return UNREADABLE;
      const paths = readArray(configText, at);
      if (paths === null) return UNREADABLE;
      const close = findClose(configText, at);
      if (close === null || !endsLine(configText, close + 1)) return UNREADABLE;
      found = { kind: "paths", paths };
      offset = configText.indexOf("\n", close);
      if (offset === -1) break;
      offset += 1;
      continue;
    }
    offset = lineEnd + 1;
  }
  return found;
}

/** Why a confined Vibe session does not start when phax cannot read the `agent_paths` of `config`. */
export function vibeAgentPathsUnreadableRefusal(config: string): string {
  return `phax cannot read agent_paths in ${config}, so it cannot vouch for the confinement of this Vibe session, because a directory listed there may hold an accept-edits profile. Write agent_paths as a plain array of absolute or Vibe-home-relative strings, for example agent_paths = ["/path/to/agents"], with no "~".`;
}

/** The index of the `]` closing the array at `start`, skipping strings and comments. */
function findClose(text: string, start: number): number | null {
  let i = start + 1;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === "]") return i;
    if (ch === "#") {
      while (i < text.length && text.charAt(i) !== "\n") i += 1;
    } else if (ch === '"' || ch === "'") {
      const read = ch === '"' ? readBasic(text, i) : readLiteral(text, i);
      if (read === null) return null;
      i = read.end;
    } else {
      i += 1;
    }
  }
  return null;
}
