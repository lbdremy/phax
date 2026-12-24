const EDIT_TOOLS = ["Edit", "Write", "MultiEdit"] as const;

const ALLOW_DECISION = JSON.stringify({
  hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } },
});

/** The longest key or `file_path` value the hook builds; a longer one is undecodable. */
const MAX_BUILT_BYTES = 4096;

/** The deepest object or array nesting the hook reads; deeper is a syntax error. */
const MAX_DEPTH = 64;

// The hook's awk program. It must hold no single quote (it sits inside one in the command) and
// use only POSIX awk plus `split` with an empty separator, so it runs unchanged on BSD awk (macOS),
// mawk and gawk. Globals: L the stdin lines, nl their count, li the current line, C its characters,
// n their count, ci the next index, ch the current character ("" at the end of input). A built
// string ends with the global `und` set when it cannot be decoded. `err` is any syntax error.
// Contexts: 1 the top-level object, 2 the value of its `tool_input`, 3 the value of
// `tool_input.file_path`, 0 anything else.
const HOOK_PROGRAM = String.raw`BEGIN {
  for (i = 1; i < 32; i++) CT[sprintf("%c", i)] = 1
  for (i = 0; i < 10; i++) DG[i] = 1
  for (i = 1; i <= 16; i++) { h = substr("0123456789abcdef", i, 1); HX[h] = i - 1; HX[toupper(h)] = i - 1 }
  ES["\""] = "\""; ES["\\"] = "\\"; ES["/"] = "/"; ES["b"] = sprintf("%c", 8)
  ES["f"] = sprintf("%c", 12); ES["n"] = "\n"; ES["r"] = "\r"; ES["t"] = "\t"
}
{ L[++nl] = $0 }
END {
  li = 0; n = 0; ci = 1
  adv()
  val(0, 1)
  if (!err) ws()
  if (ch != "") err = 1
  if (!err && cnt == 1 && !bad && fp != "" && fp == ENVIRON["PHAX_GRANT"]) print "${ALLOW_DECISION.replaceAll('"', '\\"')}"
}
function adv() {
  if (ci <= n) { ch = C[ci++]; return }
  if (li >= nl) { ch = ""; return }
  li++
  n = split(L[li], C, "")
  if (n != length(L[li])) { err = 1; n = 0; nl = li; ch = ""; return }
  ci = 1
  if (li > 1) { ch = "\n"; return }
  adv()
}
function ws() {
  while (ch == " " || ch == "\t" || ch == "\n" || ch == "\r") adv()
}
function val(d, ctx,    s) {
  if (err) return
  ws()
  if (ch == "{") { obj(d + 1, ctx); return }
  if (ch == "[") { arr(d + 1); return }
  if (ch == "\"") {
    if (ctx != 3) { sstr(); return }
    s = bstr()
    if (err) return
    cnt++
    if (und) bad = 1
    else fp = s
    return
  }
  if (ch == "-" || (ch in DG)) { num(); return }
  if (ch == "t") { lit("true"); return }
  if (ch == "f") { lit("false"); return }
  if (ch == "n") { lit("null"); return }
  err = 1
}
function obj(d, ctx,    id, k, nx) {
  if (d > ${MAX_DEPTH}) { err = 1; return }
  id = ++oid
  adv(); ws()
  if (ch == "}") { adv(); return }
  for (;;) {
    if (ch != "\"") { err = 1; return }
    k = bstr()
    if (err) return
    if (und || ((id, k) in SEEN)) { err = 1; return }
    SEEN[id, k] = 1
    ws()
    if (ch != ":") { err = 1; return }
    adv()
    nx = 0
    if (ctx == 1 && k == "tool_input") nx = 2
    else if (ctx == 2 && k == "file_path") nx = 3
    val(d, nx)
    if (err) return
    ws()
    if (ch == ",") { adv(); ws(); continue }
    if (ch == "}") { adv(); return }
    err = 1; return
  }
}
function arr(d) {
  if (d > ${MAX_DEPTH}) { err = 1; return }
  adv(); ws()
  if (ch == "]") { adv(); return }
  for (;;) {
    val(d, 0)
    if (err) return
    ws()
    if (ch == ",") { adv(); continue }
    if (ch == "]") { adv(); return }
    err = 1; return
  }
}
function hex4() {
  if (ci + 3 > n) return 0
  return (C[ci] in HX) && (C[ci + 1] in HX) && (C[ci + 2] in HX) && (C[ci + 3] in HX)
}
function sstr(    c) {
  while (ci <= n) {
    c = C[ci++]
    if (c == "\"") { adv(); return }
    if (c == "\\") {
      if (ci > n) break
      c = C[ci++]
      if (c == "u") { if (!hex4()) break; ci += 4 }
      else if (!(c in ES)) break
    } else if (c in CT) break
  }
  err = 1
}
function bstr(    s, c, k, h) {
  s = ""; und = 0; k = 0
  while (ci <= n) {
    c = C[ci++]
    if (c == "\"") { adv(); return s }
    if (c == "\\") {
      if (ci > n) break
      c = C[ci++]
      if (c == "u") {
        if (!hex4()) break
        h = HX[C[ci]] * 4096 + HX[C[ci + 1]] * 256 + HX[C[ci + 2]] * 16 + HX[C[ci + 3]]
        ci += 4
        if (h < 1 || h > 127) { und = 1; continue }
        c = sprintf("%c", h)
      } else if (c in ES) c = ES[c]
      else break
    } else if (c in CT) break
    if (und) continue
    if (++k > ${MAX_BUILT_BYTES}) { und = 1; s = "" }
    else s = s c
  }
  err = 1
  return ""
}
function num() {
  if (ch == "-") adv()
  if (ch == "0") adv()
  else if (ch in DG) { while (ch in DG) adv() }
  else { err = 1; return }
  if (ch == ".") {
    adv()
    if (!(ch in DG)) { err = 1; return }
    while (ch in DG) adv()
  }
  if (ch == "e" || ch == "E") {
    adv()
    if (ch == "+" || ch == "-") adv()
    if (!(ch in DG)) { err = 1; return }
    while (ch in DG) adv()
  }
}
function lit(w,    i) {
  for (i = 1; i <= length(w); i++) {
    if (ch != substr(w, i, 1)) { err = 1; return }
    adv()
  }
}`;

/** `value` as one POSIX shell word: single-quoted, each `'` written as `'\''`. */
const shellSingleQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Builds the inline `--settings` object that lets a headless secure-mode Claude
 * session edit exactly the granted `.claude/skills/**` files (repo-relative).
 *
 * Probed on Claude Code 2.1.280: `.claude/` is a protected path, checked before
 * `permissions.allow` rules, and a `PreToolUse` hook returning allow does NOT
 * bypass it — only a `PermissionRequest` allow does. The handler `if` rule
 * matches by tool name (`Edit(...)` does not match a `Write` call), so each
 * file gets one handler per edit tool. `//abs/path` is the absolute-path form.
 *
 * Each handler checks the edited path itself (SEC-15): its command is
 * `LC_ALL=C PHAX_GRANT='<granted file>' /usr/bin/awk '<program>'`, and the program
 * prints the allow decision only when the PermissionRequest JSON on stdin parses as
 * one JSON value whose top-level `tool_input` holds exactly one `file_path` string
 * equal to the granted file byte for byte. A malformed input, a duplicate key, a
 * missing path, a `\u` escape outside ASCII in the path, or a granted path that
 * sits in the edit's content or under another key prints nothing, which leaves the
 * edit refused. So the grant does not rest on Claude Code's `if` field alone,
 * which stays as a second filter.
 *
 * - awk is named by its absolute path, so an `awk` planted earlier on PATH is never run.
 * - The grant comes through ENVIRON, not `-v`, because `-v` rewrites backslashes.
 * - The input carries the edit's content (hundreds of kilobytes), so the program walks
 *   it in time linear in its length: each stdin line is kept as its own array element,
 *   never concatenated; a cursor splits a line into characters once, when it reaches
 *   it, and reads them by index; a string it does not need is skipped without being
 *   built; a key or candidate path it builds is capped at 4096 bytes.
 * - The comparison is exact equality with no filesystem check, so a granted directory
 *   never equals a file beneath it (§5.10).
 */
export function buildSkillEditGrantSettings(
  worktreeRoot: string,
  grants: readonly string[],
): object | undefined {
  if (grants.length === 0) return undefined;
  const root = worktreeRoot.replace(/\/+$/, "");
  const handlers = grants.flatMap((grant) =>
    EDIT_TOOLS.map((tool) => ({
      type: "command",
      if: `${tool}(/${root}/${grant})`,
      command: `LC_ALL=C PHAX_GRANT=${shellSingleQuote(`${root}/${grant}`)} /usr/bin/awk '${HOOK_PROGRAM}'`,
    })),
  );
  return {
    hooks: {
      PermissionRequest: [{ matcher: EDIT_TOOLS.join("|"), hooks: handlers }],
    },
  };
}

/**
 * The one inline `--settings` object of a secure Claude session: the skill-edit
 * hooks (when there are grants) merged with `permissions.deny` holding the
 * protected-path rules (when there are any). Undefined when both are empty, so
 * a session with neither passes no `--settings`.
 */
export function buildClaudeSessionSettings(
  worktreeRoot: string,
  grants: readonly string[],
  denyRules: readonly string[],
): object | undefined {
  const hooks = buildSkillEditGrantSettings(worktreeRoot, grants);
  if (denyRules.length === 0) return hooks;
  return { ...hooks, permissions: { deny: [...denyRules] } };
}
