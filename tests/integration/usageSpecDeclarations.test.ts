// The declarations of phax.usage.kdl after command-contracts, against a frozen copy of the file
// as it stood before the spec (tests/fixtures/usage/phax.usage.before-command-contracts.kdl).
// The frozen file was walked from Commander and written in child nodes; the committed one is the
// runner's usage spec of phaxProgram, written in properties. Read node by node through
// tests/helpers/usageKdl.ts, the committed file declares exactly what the frozen one declares,
// apart from the allowlists: the root's `--json-schema` and its exit-code documentation, `--json`
// on every command, and the rewordings and drops plans 1 to 4 named.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fullName } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { generateUsageSpec } from "../../scripts/generate-usage-spec.js";
import { usageDeclarations } from "../helpers/usageKdl.js";

const repoRoot = join(fileURLToPath(import.meta.url), "../../..");
const committed = readFileSync(join(repoRoot, "phax.usage.kdl"), "utf8");
const frozen = readFileSync(
  join(repoRoot, "tests/fixtures/usage/phax.usage.before-command-contracts.kdl"),
  "utf8",
);

/** Every command of phaxProgram, in its order, each allowed the `--json` flag it gains with the
 *  library's help. */
const MIGRATED_COMMANDS: ReadonlyArray<string> = [
  "validate",
  "unlock",
  "enter",
  "enter-phase",
  "session-info",
  "shell",
  "path",
  "open",
  "ls",
  "archive",
  "prune",
  "cost backfill",
  "run",
  "do",
  "review-handoff",
  "publish-pr",
  "review-compliance",
  "review-code",
  "finding list",
  "finding fix",
  "finding dismiss",
  "finding defer",
  "finding post",
  "adjust-plan",
  "brief",
  "architecture",
  "handoff justify",
  "handoff add",
  "handoff check",
  "handoff deviations",
  "init",
  "report",
  "completions",
  "resume",
  "reset-phase",
  "agent models",
  "agent resolve",
  "agent probe",
  "agent setup providers",
  "security status",
  "skills install",
  "schema upgrade",
  "artifact status",
  "artifact approve",
  "artifact stale",
  "artifact abandon",
  "artifact complete",
  "artifact reopen",
  "artifact decide",
  "artifact revise",
  "artifact new spec",
  "artifact new plan",
  "artifact schema",
  "artifact migrate-approvals",
  "artifact migrate-documents",
  "plans status",
  "plans overlap",
  "plans lint",
  "plans overview",
  "plans estimate",
  "records init",
  "records sync",
  "records status",
  "records list",
  "records explain",
];

/** The migrated commands whose argument is a literal union: the runner writes its `choices` in
 *  the usage spec, where the Commander command (which refused an unknown value all the same)
 *  left them out. */
const CHOICES_DECLARED: ReadonlyArray<string> = ["artifact schema"];

/** The migrated commands that declared a `--json` of their own: the frozen file's `--json` is
 *  reworded, its help now the library's. */
const REWORDED_JSON: ReadonlyArray<string> = [
  "ls",
  "prune",
  "agent resolve",
  "artifact decide",
  "plans status",
  "plans overlap",
  "plans lint",
  "plans overview",
  "plans estimate",
];

/** The migrated commands whose long help now describes their versioned answer: `plans
 *  overview`'s document is a plan-overview with its $schema, and `ls`'s rows carry pullRequest;
 *  `artifact decide`'s verdicts paragraph says a bad verdicts file is refused with 64 and its
 *  `--json` object is indented and carries `written` and `record`; `resume`'s first sentence no
 *  longer says it prompts (without --yes it prints its preview and exits 0); `validate` lists
 *  the prefixes partial commands allow; `artifact schema`'s printed schema is rendered from the
 *  decoder, the same documents as the published one, no longer its bytes (Effect 4). */
const REWORDED_LONG_HELP: ReadonlyArray<string> = [
  "ls",
  // small-fixes-wave-2: `open` says it uses the system's default opener.
  "open",
  // code-repository: a plan approval also records the code baseline of a linked project.
  "artifact approve",
  "artifact decide",
  // plan-gate-profile: an older plan sidecar migrates only with --gate-profile <id>.
  "artifact migrate-documents",
  "artifact schema",
  "plans overview",
  // code-repository: ground-changed is judged in the code repository under a code link.
  "plans status",
  // code-repository: the files check walks the code root's working tree under a code link.
  "plans lint",
  "records explain",
  "resume",
  // code-repository: a plan of a linked process repository is gated as its artifact.
  "run",
  "validate",
  // agent-cli-ergonomics (help split, phase-10): the long help of every command of the
  // artifact, plans and review families shrinks to fit --help in 300 words, its text moved
  // into topics.
  "artifact status",
  "artifact reopen",
  "artifact new spec",
  "artifact new plan",
  "plans overlap",
  "plans estimate",
  "review-compliance",
  "review-code",
  // agent-cli-ergonomics (help split, phase-11): the long help of every remaining command of
  // the catalogue shrinks to fit --help in 300 words, its text moved into topics.
  "enter-phase",
  "brief",
  "architecture",
];

/** env-at-the-boundary: the commands that build a provider backend, each noting the provider
 *  variables it declares in its help (`artifact revise` is new, so its note is its own). */
const PROVIDER_VARIABLE_COMMANDS: ReadonlyArray<string> = [
  "enter-phase",
  "run",
  "review-compliance",
  "review-code",
  "adjust-plan",
  "resume",
  "artifact decide",
  "artifact new spec",
  "artifact new plan",
  "plans status",
  "plans overlap",
  "plans estimate",
];

const PROVIDER_VARIABLES: ReadonlyArray<string> = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "VIBE_HOME"];

/** agent-cli-ergonomics (confirmation convention): `resume` and `reset-phase` preview only on
 *  --dry-run, act on --yes and refuse with 15 otherwise, so each declares --dry-run, rewords its
 *  --yes, its examples and the long-help sentence about the old preview. */
const CONFIRMATION_REWORDINGS: ReadonlyArray<readonly [string, string]> = [
  ["resume", "flag --yes "],
  ["resume", 'example "phax resume usage-cli'],
  ["reset-phase", "flag --yes "],
  ["reset-phase", 'example "phax reset-phase usage-cli'],
  ["reset-phase", "long_help "],
  // `prune` no longer asks y/N: its --yes, --dry-run, first example and confirmation paragraph
  // are reworded.
  ["prune", "flag --yes "],
  ["prune", "flag --dry-run "],
  ["prune", 'example "phax prune old-idea'],
  ["prune", "long_help "],
  // `agent setup providers` retires --write (refused with 64) for --yes and --dry-run.
  ["agent setup providers", "flag --write "],
];

const CONFIRMATION_ADDITIONS: ReadonlyArray<readonly [string, string]> = [
  ...CONFIRMATION_REWORDINGS,
  ["resume", "flag --dry-run "],
  ["reset-phase", "flag --dry-run "],
  ["agent setup providers", "flag --dry-run "],
  ["agent setup providers", "flag --yes "],
];

/** stamped-phax-json: `phax init` writes phax.json alone, stamped with its published format, and
 *  `phax schema upgrade` stamps the configuration layers instead of writing local editor schemas;
 *  their summaries (and init's long help) say so. */
const STAMPED_CONFIG_REWORDINGS: ReadonlyArray<readonly [string, string]> = [
  ["init", 'help "'],
  ["init", "long_help "],
  ["schema", 'help "'],
  ["schema upgrade", 'help "'],
];

/** docs-rewrite (pilot): the option lines of `run` are rewritten with the write-docs skill, each
 *  starting with an imperative verb. Only their help text changes. */
const DOCS_REWRITE_RUN_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ["run", "flag --plan "],
  ["run", "flag --allow-dirty "],
  ["run", "flag --provider-priority "],
  ["run", "flag --dry-run "],
  ["run", "flag --security "],
  ["run", "flag --allow-skill-edits "],
];

/** docs-rewrite (phase-12): the help of every command family is rewritten with the write-docs
 *  skill. Only the help text of these declarations changes, never a flag, argument, choice or
 *  default. */
const DOCS_REWRITE_HELP_HEADS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["", ["flag --usage-format "]],
  [
    "adjust-plan",
    ["arg <plan> ", "flag --effort ", "flag --landed ", "flag --model ", "long_help "],
  ],
  ["agent probe", ['help "', "long_help "]],
  ["agent resolve", ["flag --effort ", "flag --model ", 'help "', "long_help "]],
  [
    "agent setup providers",
    [
      "flag --dry-run ",
      "flag --prune ",
      "flag --with-routing ",
      "flag --yes ",
      'help "',
      "long_help ",
    ],
  ],
  ["architecture", ["arg [path]... ", 'help "', "long_help "]],
  ["archive", ['help "', "long_help "]],
  ["artifact abandon", ['help "', "long_help "]],
  ["artifact approve", ["flag --by ", "long_help "]],
  ["artifact complete", ['help "', "long_help "]],
  ["artifact decide", ["flag --by ", "flag --model ", "flag --question ", "long_help "]],
  ["artifact migrate-approvals", ['help "', "long_help "]],
  ["artifact migrate-documents", ["flag --gate-profile ", 'help "', "long_help "]],
  [
    "artifact new plan",
    [
      "flag --brief ",
      "flag --effort ",
      "flag --headless ",
      "flag --last ",
      "flag --model ",
      "flag --not-last ",
      "flag --spec ",
      "long_help ",
    ],
  ],
  [
    "artifact new spec",
    ["flag --brief ", "flag --effort ", "flag --headless ", "flag --model ", "long_help "],
  ],
  ["artifact new", ["long_help "]],
  ["artifact reopen", ["flag --by ", "long_help "]],
  ["artifact revise", ["flag --amendment ", "flag --by ", "flag --model ", 'help "', "long_help "]],
  ["artifact schema", ['help "', "long_help "]],
  ["artifact stale", ['help "', "long_help "]],
  ["artifact status", ['help "', "long_help "]],
  ["artifact", ["long_help "]],
  ["brief", ["arg [path]... ", 'help "', "long_help "]],
  ["completions", ["arg <shell> ", 'help "', "long_help "]],
  ["cost backfill", ["long_help "]],
  ["cost", ["long_help "]],
  ["enter", ["long_help "]],
  ["enter-phase", ["arg <phase-id> ", "flag --new-session ", "long_help "]],
  ["finding defer", ["arg [id]... ", "flag --by ", "flag --to ", "flag --why ", "long_help "]],
  ["finding dismiss", ["arg [id]... ", "flag --by ", "flag --why ", "long_help "]],
  [
    "finding fix",
    ["arg [operand]... ", "flag --body ", "flag --by ", "flag --message ", "long_help "],
  ],
  ["finding list", ["long_help "]],
  ["finding post", ["arg [id]... ", "long_help "]],
  [
    "handoff add",
    ["arg <field> ", "arg <value> ", "flag --names ", "flag --why ", 'help "', "long_help "],
  ],
  ["handoff check", ["arg [file] ", 'help "', "long_help "]],
  ["handoff deviations", ["long_help "]],
  ["handoff justify", ["arg <path>... ", "flag --replace ", "flag --why ", "long_help "]],
  ["handoff", ['help "', "long_help "]],
  ["init", ["long_help "]],
  ["ls", ["flag --linked ", "long_help "]],
  ["open", ["long_help "]],
  ["path", ['help "', "long_help "]],
  ["plans estimate", ["long_help "]],
  ["plans lint", ["long_help "]],
  ["plans overlap", ["long_help "]],
  ["plans overview", ["long_help "]],
  ["plans status", ["flag --apply ", "long_help "]],
  ["plans", ["long_help "]],
  [
    "prune",
    [
      "arg [short-name]... ",
      "flag --dry-run ",
      "flag --force ",
      "flag --yes ",
      'help "',
      "long_help ",
    ],
  ],
  ["publish-pr", ['help "', "long_help "]],
  ["records explain", ["arg <sha> ", "flag --briefs ", 'help "', "long_help "]],
  ["records init", ["flag --force ", 'help "', "long_help "]],
  ["records list", ["flag --run ", 'help "', "long_help "]],
  ["records status", ['help "', "long_help "]],
  ["records sync", ["flag --replay "]],
  ["report", ['help "', "long_help "]],
  ["reset-phase", ["arg [phase-id] ", "flag --dry-run ", "flag --yes ", "long_help "]],
  [
    "resume",
    [
      "flag --dry-run ",
      "flag --provider-priority ",
      "flag --skip-acceptance ",
      "flag --yes ",
      "long_help ",
    ],
  ],
  // `--model` names its built-in default (claude-opus-5-6 since the 2026-12-22 refresh).
  ["review-code", ["flag --effort ", "flag --headless ", "flag --model ", "long_help "]],
  ["review-compliance", ["long_help "]],
  ["schema upgrade", ['help "', "long_help "]],
  ["security", ['help "']],
  ["session-info", ["flag --debug ", 'help "', "long_help "]],
  ["shell", ["flag --shell ", "long_help "]],
  ["skills install", ["arg [skill] ", "flag --scope ", "flag --target "]],
  ["unlock", ['help "', "long_help "]],
  ["validate", ["flag --plan ", 'help "', "long_help "]],
];

const DOCS_REWRITE_HELP: ReadonlyArray<readonly [string, string]> = DOCS_REWRITE_HELP_HEADS.flatMap(
  ([path, heads]) => heads.map((each) => [path, each] as const),
);

/** What the committed file may declare beyond the frozen one: a path and a declaration's head
 *  (its kind and key). */
const GROUP_PATHS: ReadonlyArray<string> = [
  ...new Set(
    phaxProgram.commands.flatMap((command) => {
      const names = fullName(command);
      return names.slice(0, -1).map((_, index) => names.slice(0, index + 1).join(" "));
    }),
  ),
];

const ALLOWED_ADDITIONS: ReadonlyArray<readonly [string, string]> = [
  // Every group requires a subcommand, as the runner refuses a group called alone.
  ...GROUP_PATHS.map((path) => [path, "subcommand_required "] as const),
  ...STAMPED_CONFIG_REWORDINGS,
  ...DOCS_REWRITE_RUN_FLAGS,
  ...DOCS_REWRITE_HELP,
  // The program's version follows package.json from release to release.
  ["", 'version "'],
  // positioning: the root `about` is now the agent pitch from the positioning store.
  ["", 'about "'],
  ["", "after_long_help "],
  ["", "flag --json-schema "],
  ...MIGRATED_COMMANDS.map((path) => [path, "flag --json "] as const),
  ...CHOICES_DECLARED.map((path) => [path, "arg <kind> "] as const),
  ...REWORDED_LONG_HELP.map((path) => [path, "long_help "] as const),
  // records-branch-tip: `records sync --replay` replays local-only records onto the remote tip.
  ["records sync", "flag --replay "],
  // records-branch-tip: the summary says sync now also brings the local records branch level.
  ["records sync", 'help "'],
  // small-fixes-wave-2: the summary of `open` names the system's default opener.
  ["open", 'help "'],
  // small-fixes-wave-2: `agent setup providers --write` enables only on a first write.
  ["agent setup providers", 'help "'],
  // e2e-phax-home: the flag names the phax home, not ~/.phax.
  ["agent setup providers", "flag --with-routing "],
  // plan-gate-profile (q-older-sidecar): migrate-documents names the profile an older plan
  // sidecar declares once migrated.
  ["artifact migrate-documents", "flag --gate-profile "],
  ["artifact migrate-documents", 'example "phax artifact migrate-documents --gate-profile '],
  // env-at-the-boundary: PHAX_HOME is the program's variable, a root config prop read only from
  // the environment.
  ["", "config home "],
  // env-at-the-boundary: `phax shell` takes --shell, backed by SHELL.
  ["shell", 'flag --shell {"arg":"<path>","env":"SHELL",'],
  // env-at-the-boundary, small-fixes-0-47: the commands that build a provider backend declare
  // each provider variable as a usage `env` node with its description.
  ...PROVIDER_VARIABLE_COMMANDS.flatMap((path) =>
    PROVIDER_VARIABLES.map((name) => [path, `env ${name} `] as const),
  ),
  // gate-tolerances: `resume --reload-config` replaces the run's configuration snapshot.
  ["resume", "flag --reload-config "],
  ...CONFIRMATION_ADDITIONS,
  // agent-cli-ergonomics: `phax ls` lists the current project, --all the whole registry, and
  // --linked adds the linked code repository's runs.
  ["ls", "flag --all "],
  ["ls", "flag --linked "],
  ["ls", 'example "phax ls --all"'],
  ["ls", 'example "phax ls --linked"'],
  // customizable-authoring-skills: `--doctrine` appends a session doctrine file to a headless
  // authoring session.
  ["artifact new spec", "flag --doctrine "],
  ["artifact new plan", "flag --doctrine "],
  // run-profiles: `run --finish <id>` applies a finish of phax.json.
  ["run", "flag --finish "],
];

/** q-security-bare (refuse-bare): `security` and `security status` no longer declare their own
 *  `--verbose` and `--trace`; the program's options cover them anywhere in the call. Exactly
 *  these four declarations go. */
const DROPPED_SECURITY_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ["security", "flag --verbose "],
  ["security", "flag --trace "],
  ["security status", "flag --verbose "],
  ["security status", "flag --trace "],
];

/** q-local-trace-flags (drop-local): `resume` and `reset-phase` no longer declare their own
 *  `--verbose` and `--trace`; the program's options cover them anywhere in the call. Exactly
 *  these four declarations go. */
const DROPPED_LOCAL_TRACE_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ["resume", "flag --verbose "],
  ["resume", "flag --trace "],
  ["reset-phase", "flag --verbose "],
  ["reset-phase", "flag --trace "],
];

/** The command the frozen file declares and phax no longer has: the Vibe alias installer. */
const REMOVED_COMMAND = "agent setup mistral-vibe";

/** What the committed file may no longer declare as the frozen one did: each reworded
 *  `--json` and long help, the four security flags q-security-bare drops and the four local
 *  trace flags q-local-trace-flags drops. */
const ALLOWED_REWORDINGS: ReadonlyArray<readonly [string, string]> = [
  ["", 'version "'],
  // positioning: the root `about` is now the agent pitch from the positioning store.
  ["", 'about "'],
  ...DROPPED_SECURITY_FLAGS,
  ...DROPPED_LOCAL_TRACE_FLAGS,
  ...REWORDED_JSON.map((path) => [path, "flag --json "] as const),
  ...CHOICES_DECLARED.map((path) => [path, "arg <kind> "] as const),
  ...REWORDED_LONG_HELP.map((path) => [path, "long_help "] as const),
  ["records sync", 'help "'],
  ["open", 'help "'],
  ["agent setup providers", 'help "'],
  // e2e-phax-home: the flag names the phax home, not ~/.phax.
  ["agent setup providers", "flag --with-routing "],
  ...CONFIRMATION_REWORDINGS,
  ...STAMPED_CONFIG_REWORDINGS,
  ...DOCS_REWRITE_RUN_FLAGS,
  ...DOCS_REWRITE_HELP,
  // run-profiles: `run --help` keeps two examples, so that `--finish` fits its 300 words.
  ["run", 'example "phax run my-feature --plan plan.md"'],
  ["run", 'example "phax run --plan plan.md --refresh"'],
];

/** agent-cli-ergonomics §5.15: every command's long help now holds its short help, so it carries
 *  the command's `Exit codes:` block (a Markdown list, one item per code) after its help, and a
 *  command with no help of its own opens it with its summary. That block, and a long help left
 *  holding only the summary, are taken out before the comparison with the frozen file, so every
 *  other word of a long help is held to the frozen file as before. */
const EXIT_CODES_BLOCK = /\n\nExit codes:\n\n(?:- `\d+` [^\n]*(?:\n|$))+/;

/** The string a declaration's JSON value holds. */
function jsonString(json: string): string {
  const value: unknown = JSON.parse(json);
  if (typeof value !== "string") throw new Error(`not a JSON string: ${json}`);
  return value;
}

function withoutExitCodes(
  declarations: ReadonlyMap<string, ReadonlyArray<string>>,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const out = new Map<string, ReadonlyArray<string>>();
  for (const [path, each] of declarations) {
    const summary = each.find((declaration) => declaration.startsWith('help "'));
    out.set(
      path,
      each.flatMap((declaration) => {
        if (!declaration.startsWith("long_help ")) return [declaration];
        const text = jsonString(declaration.slice("long_help ".length));
        const rest = text.replace(EXIT_CODES_BLOCK, (block) => (block.endsWith("\n") ? "\n" : ""));
        if (summary !== undefined && `help ${JSON.stringify(rest)}` === summary) return [];
        return [`long_help ${JSON.stringify(rest)}`];
      }),
    );
  }
  return out;
}

function difference(
  from: ReadonlyMap<string, ReadonlyArray<string>>,
  minus: ReadonlyMap<string, ReadonlyArray<string>>,
): ReadonlyArray<readonly [string, string]> {
  const out: (readonly [string, string])[] = [];
  for (const [path, declarations] of from) {
    const other = minus.get(path) ?? [];
    for (const declaration of declarations) {
      if (!other.includes(declaration)) out.push([path, declaration]);
    }
  }
  return out;
}

describe("phax.usage.kdl's declarations against the frozen file", () => {
  const declaredNow = usageDeclarations(committed);
  const now = withoutExitCodes(declaredNow);
  const before = usageDeclarations(frozen);

  it("is the generator's output", () => {
    expect(committed).toBe(generateUsageSpec());
  });

  it("drops nothing the frozen file declares", () => {
    // Every command of the frozen file is read, nested ones included.
    expect(before.size).toBeGreaterThan(50);
    expect(before.get("artifact new spec")?.length).toBeGreaterThan(0);
    const dropped = difference(before, now).filter(
      ([path, declaration]) =>
        !path.startsWith(REMOVED_COMMAND) &&
        !ALLOWED_REWORDINGS.some(([where, head]) => where === path && declaration.startsWith(head)),
    );
    expect(dropped).toEqual([]);
  });

  it("rewords each allowlisted --json, which the file still declares", () => {
    for (const path of REWORDED_JSON) {
      const declared = (now.get(path) ?? []).filter((each) => each.startsWith("flag --json "));
      const frozenJson = (before.get(path) ?? []).filter((each) => each.startsWith("flag --json "));
      expect(declared, path).toHaveLength(1);
      expect(frozenJson, path).toHaveLength(1);
      expect(declared, path).not.toEqual(frozenJson);
    }
  });

  it("adds only the allowlisted declarations", () => {
    // A command the frozen file does not have at all (`artifact revise`) is new, not an
    // addition to a frozen command: its whole declaration is its own.
    const added = difference(now, before).filter(
      ([path, declaration]) =>
        before.has(path) &&
        !ALLOWED_ADDITIONS.some(([where, head]) => where === path && declaration.startsWith(head)),
    );
    expect(added).toEqual([]);
  });

  it("writes every command's exit codes in its long help", () => {
    for (const path of MIGRATED_COMMANDS) {
      const longHelp = (declaredNow.get(path) ?? []).filter((each) =>
        each.startsWith("long_help "),
      );
      expect(longHelp, path).toHaveLength(1);
      const text = jsonString((longHelp[0] ?? "").slice("long_help ".length));
      expect(text, path).toMatch(EXIT_CODES_BLOCK);
      expect(text, path).toContain("\n- `0` success");
    }
  });

  it("adds each allowlisted root declaration", () => {
    const root = now.get("") ?? [];
    expect(root.some((each) => each.startsWith("after_long_help "))).toBe(true);
    expect(root.some((each) => each.startsWith("flag --json-schema "))).toBe(true);
    expect(root.some((each) => each.startsWith("config home "))).toBe(true);
  });

  it("allows --json on exactly the commands on the runner", () => {
    expect(phaxProgram.commands.map((command) => fullName(command).join(" "))).toEqual(
      MIGRATED_COMMANDS,
    );
  });

  it("marks every group, nested ones included, as requiring a subcommand, and no leaf", () => {
    const groupPaths = new Set<string>();
    for (const command of phaxProgram.commands) {
      const names = fullName(command);
      for (let length = 1; length < names.length; length += 1) {
        groupPaths.add(names.slice(0, length).join(" "));
      }
    }
    expect(groupPaths.size).toBeGreaterThan(0);
    const lines = committed.split("\n").filter((line) => line.includes("subcommand_required"));
    const cmdLines = committed.split("\n").filter((line) => /^\s*cmd /.test(line));
    for (const path of groupPaths) {
      const leafName = path.split(" ").at(-1) ?? "";
      const line = cmdLines.find((each) => new RegExp(`^\\s*cmd "?${leafName}"? `).test(each));
      expect(line, path).toBeDefined();
      expect(line, path).toMatch(/subcommand_required=#true \{$/);
    }
    expect(lines).toHaveLength(groupPaths.size);
    for (const path of MIGRATED_COMMANDS) {
      expect(groupPaths.has(path), path).toBe(false);
    }
  });

  it("reads both styles to the same declarations", () => {
    const children = usageDeclarations(
      'cmd "x" {\n    help "Do x"\n    flag "--plan" {\n        arg "<path>"\n        required #true\n        help "A plan"\n    }\n    arg "<id>" {\n        help "An id"\n    }\n}\n',
    );
    const properties = usageDeclarations(
      'cmd x help="Do x" {\n    flag "--plan <path>" help="A plan" required=#true\n    arg <id> help="An id"\n}\n',
    );
    expect(properties.get("x")).toEqual(children.get("x"));
    expect(children.get("x")).toHaveLength(3);
  });
});
