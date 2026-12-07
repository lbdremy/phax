import type * as Schema from "effect/Schema";
import { stdinFlagUsage } from "./catalogue.js";
import type { Command, Grouping, Inputs, Program, Source, Topic } from "./command.js";
import {
  argShapes,
  exitCodesOf,
  flagShapes,
  fullName,
  stdinFlagHelp,
  type FlagShape,
  type LabelledExitCode,
} from "./shapes.js";

/** What the runner says of the options it owns, once: Commander's help and the usage spec both
 *  read it, so the two never differ. */
export const OPTION_HELP = {
  json: "Answer in JSON: the output on stdout, messages as JSON lines on stderr",
  jsonSchema: "Print this command's contracts as JSON Schema, and run nothing",
  programJsonSchema: "Print the program's contracts as JSON Schema, and run nothing",
  out: "Write the document to <path> and answer the file written; - writes it to stdout",
  stdin: (flag: string): string =>
    `read the document from stdin, or from the file attached: --${flag}=<path>`,
  /** Gain carried for upstream: the help of a stdin flag whose value is required. */
  stdinValue: (flag: string): string =>
    `read the document from the file named, or from stdin when it is -: --${flag} <file|->`,
  /** Gain carried for upstream: the root `--json-schema` of a program that lists it once. */
  anyJsonSchema:
    "Print the program's contracts as JSON Schema, or a command's after its name, and run nothing",
  /** Gain carried for upstream: the program's usage flag and its format option. */
  usage: "Print the usage spec, and run nothing",
  usageFormat: "The usage spec's format: kdl",
} as const;

const KEYWORDS = new Set(["true", "false", "null", "inf", "-inf", "nan"]);

/** A KDL string: always quoted, with the escapes KDL 2 reads. */
function quoted(text: string): string {
  let out = '"';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\") out += "\\\\";
    else if (char === '"') out += '\\"';
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f) {
      out += `\\u{${code.toString(16)}}`;
    } else out += char;
  }
  return `${out}"`;
}

/** A KDL word: bare when KDL reads it as an identifier, else quoted. */
function word(text: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(text) && !KEYWORDS.has(text) ? text : quoted(text);
}

/** A flag's or argument's usage, bare when KDL reads it as one word (`--json`, `<id>`), else
 *  quoted (`"--mode <mode>"`, `"[note]"`). */
const usageOf = (text: string): string =>
  /^(--?[A-Za-z][A-Za-z0-9-]*|<[A-Za-z0-9_.-]+>)$/.test(text) ? text : quoted(text);

/** `key="value"` for a value, nothing for none. */
const property = (key: string, value: string | undefined): string =>
  value === undefined ? "" : ` ${key}=${quoted(value)}`;

const INDENT = "    ";

/** A node with its properties, and its children when it has any. */
function node(
  depth: number,
  head: string,
  children: ReadonlyArray<string> = [],
): ReadonlyArray<string> {
  const pad = INDENT.repeat(depth);
  return children.length === 0 ? [`${pad}${head}`] : [`${pad}${head} {`, ...children, `${pad}}`];
}

/** The `choices` child node of a flag or an argument. */
const choicesNode = (
  depth: number,
  choices: ReadonlyArray<string> | undefined,
): ReadonlyArray<string> =>
  choices === undefined ? [] : [`${INDENT.repeat(depth)}choices ${choices.map(word).join(" ")}`];

/** One option's node; `global` for a program-wide option. */
function optionNode(flag: FlagShape, depth: number, global: boolean): ReadonlyArray<string> {
  // Gain (a short alias): `--yes -y`, as usage writes a flag's short form after its long one.
  const names = flag.alias === undefined ? `--${flag.option}` : `--${flag.option} -${flag.alias}`;
  // Gain (an option with an optional value): `--hold [selection]`.
  const usage = flag.switch
    ? names
    : flag.valueOptional
      ? `${names} [${flag.valueName}]`
      : `${names} <${flag.valueName}>`;
  // Gain (flags backed by a variable): the variable as the flag's `env`, before its help, and the
  // note of its default after its help.
  return node(
    depth,
    `flag ${usageOf(usage)}${global ? " global=#true" : ""}${property("env", flag.env)}${property("help", withDefaultNote(flag.help, flag.defaultNote))}${property("default", flag.default)}${
      flag.optional || flag.switch ? "" : " required=#true"
    }`,
    choicesNode(depth + 1, flag.choices),
  );
}

/** Gain carried for upstream (flags backed by a variable): a help, then `(default: <note>)` when
 *  a note is given. */
const withDefaultNote = (help: string | undefined, note: string | undefined): string | undefined =>
  note === undefined
    ? help
    : [help, `(default: ${note})`].filter((part) => part !== undefined).join(" ");

/** The variables a command reads beside its flags: the fields of the command's own `env` that
 *  back none of its flags, in declared order, each with its description. */
function unbackedVariables(inputs: Inputs): ReadonlyArray<FlagShape> {
  if (inputs.env === undefined) return [];
  const backing = new Set(
    (inputs.flags === undefined ? [] : flagShapes(inputs.flags.contract)).map((flag) => flag.env),
  );
  return flagShapes(inputs.env.contract).filter((field) => !backing.has(field.field));
}

function stdinNode(stdin: Source<Schema.Top>, depth: number): ReadonlyArray<string> {
  const flag = stdin.flag;
  if (flag === undefined) return [];
  const usage =
    stdin.valueRequired === true ? (stdinFlagUsage(stdin) ?? `--${flag}`) : `--${flag} [path]`;
  const help =
    stdinFlagHelp(stdin.contract) ??
    (stdin.valueRequired === true ? OPTION_HELP.stdinValue(flag) : OPTION_HELP.stdin(flag));
  return node(
    depth,
    `flag ${usageOf(usage)}${property("help", help)}${stdin.required === true ? " required=#true" : ""}`,
  );
}

function flagNodes(command: Command<unknown>, depth: number, listsJsonSchema: boolean): string[] {
  const inputs: Inputs = command.input;
  const lines: string[] = [];
  const flags = inputs.flags === undefined ? [] : flagShapes(inputs.flags.contract);
  for (const flag of flags) lines.push(...optionNode(flag, depth, false));
  if (inputs.stdin !== undefined) lines.push(...stdinNode(inputs.stdin, depth));
  if (command.writesDocument === true) {
    lines.push(
      ...node(depth, `flag ${usageOf("--out <path>")}${property("help", OPTION_HELP.out)}`),
    );
  }
  lines.push(...node(depth, `flag --json${property("help", OPTION_HELP.json)}`));
  if (listsJsonSchema) {
    lines.push(...node(depth, `flag --json-schema${property("help", OPTION_HELP.jsonSchema)}`));
  }
  return lines;
}

function argNodes(command: Command<unknown>, depth: number): string[] {
  const inputs: Inputs = command.input;
  const args = inputs.args === undefined ? [] : argShapes(inputs.args.contract);
  // Gain (variadic arguments): `<plan>...` or `[path]...`, as usage writes one.
  return args.flatMap((arg) =>
    node(
      depth,
      `arg ${usageOf(`${arg.optional ? `[${arg.name}]` : `<${arg.name}>`}${arg.variadic ? "..." : ""}`)}${property("help", arg.help)}${property(
        "default",
        arg.default,
      )}`,
      choicesNode(depth + 1, arg.choices),
    ),
  );
}

/** The `example` child nodes of a command or a group. */
const exampleNodes = (
  depth: number,
  examples: ReadonlyArray<string> | undefined,
): ReadonlyArray<string> =>
  (examples ?? []).flatMap((each) => node(depth, `example ${quoted(each)}`));

/** Gain (exit codes in a command's help): the short help's `Exit codes:` block as Markdown, a
 *  list item per code, so the reference generated from the spec renders one line per code. */
const exitCodesText = (codes: ReadonlyArray<LabelledExitCode>): string =>
  ["Exit codes:", "", ...codes.map(({ code, label }) => `- \`${code}\` ${label}`)].join("\n");

/** Gain carried for upstream (help topics): a command's long help as the usage spec writes it —
 *  its short help (its help, or its summary when it has none, then its `Exit codes:` block when
 *  the program labels its codes), then each topic in full under a Markdown heading of its name
 *  (`### <topic>`, below the command's own heading in the reference), all separated by blank
 *  lines; its help alone when it has neither codes nor topics. */
function longHelpOf(
  command: Command<unknown>,
  codes: ReadonlyArray<LabelledExitCode> | undefined,
): string | undefined {
  const topics: ReadonlyArray<Topic> = command.topics ?? [];
  const after = [
    ...(codes === undefined || codes.length === 0 ? [] : [exitCodesText(codes)]),
    ...topics.map((topic) => `### ${topic.name}\n\n${topic.text}`),
  ];
  if (after.length === 0) return command.help;
  // A long help replaces the summary where a reader of the spec shows one: a command with no
  // help of its own opens with its summary.
  return [command.help ?? command.summary, ...after].join("\n\n");
}

/** A command's block: the variables it reads beside its flags', its examples, then its options,
 *  then its positionals. */
function commandNode(command: Command<unknown>, depth: number, writing: Writing): string[] {
  const examples = exampleNodes(depth + 1, command.examples);
  // The variables a command reads beside its flags: usage 7.5.0 has a per-command `env` node,
  // documentation only, so each is one `env "NAME" help="<description>"` node, with its field's
  // `defaultNote` as `default_note` when it declares one. A flag's variable stays the flag's `env`.
  const variables = unbackedVariables(command.input);
  return [
    ...node(
      depth,
      `cmd ${word(command.name)}${property("help", command.summary)}${property("long_help", longHelpOf(command, exitCodesOf(writing, command)))}`,
      [
        ...variables.flatMap((field) =>
          node(
            depth + 1,
            `env ${quoted(field.field)}${property("help", field.help)}${property("default_note", field.defaultNote)}`,
          ),
        ),
        ...examples,
        ...flagNodes(command, depth + 1, writing.listsJsonSchema),
        ...argNodes(command, depth + 1),
      ],
    ),
  ];
}

/** A command's chain of groups, outermost first. */
function chainOf(command: Command<unknown>): ReadonlyArray<Grouping> {
  const chain: Grouping[] = [];
  for (let group = command.group; group !== undefined; group = group.parent) chain.unshift(group);
  return chain;
}

/** A command, or a group with what it holds, in the order first declared. */
type Entry =
  | { readonly kind: "command"; readonly command: Command<unknown> }
  | {
      readonly kind: "group";
      readonly group: Grouping;
      readonly entries: Entry[];
    };

/** The program's commands as the tree of groups they were declared in. */
function treeOf(commands: ReadonlyArray<Command<unknown>>): ReadonlyArray<Entry> {
  const root: Entry[] = [];
  for (const command of commands) {
    let level = root;
    for (const group of chainOf(command)) {
      let found = level.find(
        (entry): entry is Extract<Entry, { kind: "group" }> =>
          entry.kind === "group" && entry.group.name === group.name,
      );
      if (found === undefined) {
        found = { kind: "group", group, entries: [] };
        level.push(found);
      }
      level = found.entries;
    }
    level.push({ kind: "command", command });
  }
  return root;
}

/** A group's block: its summary and long help (gain), its examples (gain), then its commands. */
function entryNode(entry: Entry, depth: number, writing: Writing): ReadonlyArray<string> {
  if (entry.kind === "command") return commandNode(entry.command, depth, writing);
  const { group } = entry;
  return node(
    depth,
    `cmd ${word(group.name)}${property("help", group.summary)}${property("long_help", group.help)}${
      writing.plainGroups ? "" : " subcommand_required=#true"
    }`,
    [
      ...exampleNodes(depth + 1, group.examples),
      ...entry.entries.flatMap((each) => entryNode(each, depth + 1, writing)),
    ],
  );
}

/** The help command's word. */
const HELP_WORD = "help";

/** A command or a group of the help command's tree, by its full name, with a command's topics. */
interface HelpEntry {
  readonly words: ReadonlyArray<string>;
  readonly topics: ReadonlyArray<Topic>;
  readonly entries: HelpEntry[];
}

/** Gain carried for upstream (help topics): the help command's tree, for completion — a `cmd help`
 *  node holding, for each command that declares topics, a `cmd` node per word of its full name,
 *  the last with an optional `[topic]` argument whose choices are its topic names. Nothing when
 *  the program has no help command (or a command of its own named `help`) or no command declares
 *  a topic. */
function helpTreeNode(program: Program<unknown>): ReadonlyArray<string> {
  const helped =
    program.helpCommand === true &&
    !program.commands.some((command) => fullName(command)[0] === HELP_WORD);
  if (!helped) return [];
  const root: HelpEntry[] = [];
  for (const command of program.commands) {
    const topics = command.topics ?? [];
    if (topics.length === 0) continue;
    let level = root;
    const words: string[] = [];
    for (const group of chainOf(command)) {
      words.push(group.name);
      let found = level.find((entry) => entry.words.join(" ") === words.join(" "));
      if (found === undefined) {
        found = { words: [...words], topics: [], entries: [] };
        level.push(found);
      }
      level = found.entries;
    }
    level.push({ words: fullName(command), topics, entries: [] });
  }
  if (root.length === 0) return [];
  const entryLines = (entry: HelpEntry, depth: number): ReadonlyArray<string> => {
    const name = `${program.name} ${entry.words.join(" ")}`;
    const help =
      entry.topics.length === 0
        ? `The commands of ${name} that have topics`
        : `Print the help of ${name}, or one of its topics`;
    return node(depth, `cmd ${word(entry.words.at(-1) ?? "")}${property("help", help)}`, [
      ...entry.entries.flatMap((each) => entryLines(each, depth + 1)),
      ...(entry.topics.length === 0
        ? []
        : node(
            depth + 1,
            `arg ${usageOf("[topic]")}${property("help", "The topic to print")}`,
            choicesNode(
              depth + 2,
              entry.topics.map((topic) => topic.name),
            ),
          )),
    ]);
  };
  return node(
    0,
    `cmd ${HELP_WORD}${property("help", "Print the help of a command, or one of its topics")}`,
    root.flatMap((entry) => entryLines(entry, 1)),
  );
}

/** How the spec writes commands and groups: where it lists `--json-schema`, whether a group
 *  says it needs a subcommand (gain, plain groups), and the program's labels of the codes a
 *  command's long help lists (gain, exit codes in a command's help). */
interface Writing {
  readonly listsJsonSchema: boolean;
  readonly plainGroups: boolean;
  readonly exitLabels?: Readonly<Record<number, string>>;
}

/** Gain carried for upstream (completers): one top-level `complete` node per distinct identifier
 *  whose element declares a completer, in declaration order. */
function completeNodes(program: Program<unknown>): ReadonlyArray<string> {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const command of program.commands) {
    const inputs: Inputs = command.input;
    if (inputs.args === undefined) continue;
    for (const arg of argShapes(inputs.args.contract)) {
      if (arg.completer === undefined || seen.has(arg.name)) continue;
      seen.add(arg.name);
      lines.push(
        `complete ${quoted(arg.name)}${property("run", arg.completer.run)}${
          arg.completer.descriptions ? " descriptions=#true" : ""
        }`,
      );
    }
  }
  return lines;
}

/** The program's own flags: its usage flag (gain) or the library's hidden `--usage-spec`, its
 *  `--json-schema`, and its options (gain), global. */
function programFlags(program: Program<unknown>, listsJsonSchema: boolean): ReadonlyArray<string> {
  const lines: string[] = [];
  const usage = program.usage;
  if (usage === undefined) {
    lines.push("flag --usage-spec hide=#true");
  } else {
    // Gain (the usage flags' help): the program's own sentences and default, else the library's.
    // Gain (global usage flags): declared global when the program's edge reads them anywhere.
    const global = usage.global === true ? " global=#true" : "";
    lines.push(
      `flag ${usageOf(`--${usage.flag}`)}${global}${property("help", usage.help ?? OPTION_HELP.usage)}`,
    );
    if (usage.format !== undefined) {
      lines.push(
        `flag ${usageOf(`--${usage.format} <format>`)}${global}${property("help", usage.formatHelp ?? OPTION_HELP.usageFormat)}${property("default", usage.formatDefault ?? "kdl")}`,
      );
    }
  }
  lines.push(
    listsJsonSchema
      ? `flag --json-schema${property("help", OPTION_HELP.programJsonSchema)}`
      : `flag --json-schema global=#true${property("help", OPTION_HELP.anyJsonSchema)}`,
  );
  if (program.options !== undefined) {
    for (const flag of flagShapes(program.options.contract))
      lines.push(...optionNode(flag, 0, true));
  }
  return lines;
}

/** Gain carried for upstream (the program's exits documented): the runner's two codes, said
 *  after the root's help. */
const exitsNode = (program: Program<unknown>): string =>
  `after_long_help ${quoted(
    `Exit codes:\n  ${program.exits.refused}  refused: an unknown command, an undeclared argument or option, an input that does not decode\n  ${program.exits.defect}  defect: what no command declared, a bug`,
  )}`;

/** Gain carried for upstream (the program's variables): one root `config` node holding a prop per
 *  variable, read only from the environment (`scope="env"`), with its description and its default
 *  note; nothing for a program that declares none. */
function configNode(program: Program<unknown>): ReadonlyArray<string> {
  const env = program.env;
  if (env === undefined) return [];
  const props = flagShapes(env.source.contract).flatMap((field) => {
    const declared = env.variables[field.field];
    return node(
      1,
      `prop ${word(declared?.prop ?? field.field.toLowerCase())} scope="env"${property("help", field.help)}${property("default_note", declared?.defaultNote)}`,
      [`${INDENT.repeat(2)}env ${quoted(field.field)}`],
    );
  });
  return props.length === 0 ? [] : node(0, "config", props);
}

/** The program's usage spec, in KDL, the format `usage` reads (clap_usage writes the same): the
 *  program's name, binary and version, then each command with its summary, long help, examples,
 *  options (`--json` and `--json-schema` on every one) and positionals by name; a group is a
 *  command that needs a subcommand and holds its commands. Written from the definitions alone.
 *
 *  Gains carried for upstream: the program's exits after its help, its usage flag, `--json-schema`
 *  listed once at the root when the program says so, its options as global flags, the arguments'
 *  completers as `complete` nodes, groups nested in groups, the root's `license`,
 *  `min_usage_version` and `about` after its version, the usage flags' own help and default, and
 *  groups written plain, without `subcommand_required`. */
export function usageSpec(program: Program<unknown>): string {
  const listsJsonSchema = (program.usage?.jsonSchema ?? "every-command") === "every-command";
  const writing: Writing = {
    listsJsonSchema,
    plainGroups: program.usage?.groups === "plain",
    ...(program.exitLabels === undefined ? {} : { exitLabels: program.exitLabels }),
  };
  const minUsageVersion = program.usage?.minUsageVersion;
  const lines: string[] = [
    `name ${word(program.name)}`,
    `bin ${word(program.name)}`,
    `version ${quoted(program.version)}`,
    // Gain (the usage header): in the order usage's own specs write them.
    ...(program.license === undefined ? [] : [`license ${quoted(program.license)}`]),
    ...(minUsageVersion === undefined ? [] : [`min_usage_version ${quoted(minUsageVersion)}`]),
    ...(program.summary === undefined ? [] : [`about ${quoted(program.summary)}`]),
    exitsNode(program),
    ...configNode(program),
    ...programFlags(program, listsJsonSchema),
    ...completeNodes(program),
    ...treeOf(program.commands).flatMap((entry) => entryNode(entry, 0, writing)),
    ...helpTreeNode(program),
  ];
  return `${lines.join("\n")}\n`;
}
