// The pipes of a configuration layer, checked as written before the decode so
// each refusal names the step that holds the pipe (piped-writers §5.13–§5.15).
// Pure: it reads the layer's JSON and answers one line per refusal.
//
// Contract:
//
// - A pipe is any object in a step command's slot: a gate step's `command`, a
//   before-gate step's `command`, or an element of a before-gate step's
//   `command` list, in every gate profile (top-level and per workspace) and in
//   the layer's top-level `beforeGate`. Other non-string values are left to the
//   decode, and a plain string command is never checked here.
// - A malformed pipe is refused naming the step and the pipe: a missing `pipe`
//   or `exit`, any other key, other than exactly two command strings, a
//   command string that is empty or only whitespace, an `exit` other than
//   `last` or `first-failure`.
// - A word of a pipe's command string that is a shell operator word or a
//   placeholder word (`<name>`) is refused naming the step and the word.
// - A gate step whose command is a pipe and that declares
//   `input: "gate-request"` is refused naming the step.
// - A gate step is named `gate step N of profile "<id>"`, a before-gate step
//   `before-gate step "<id>"` (its place when it has no id), each followed by
//   ` of profile "<id>"` for a profile's list and ` in workspace "<id>"` for a
//   workspace entry's profile; an element of a list adds `, command N`.
import { commandWords } from "./commandWords.js";

const SHELL_OPERATOR_WORDS: ReadonlySet<string> = new Set([
  "|",
  "||",
  "&&",
  ";",
  "&",
  "<",
  ">",
  ">>",
  "2>",
  "2>&1",
]);

const PLACEHOLDER_WORD = /^<[A-Za-z0-9-]+>$/;

const PIPE_KEYS: ReadonlySet<string> = new Set(["pipe", "exit"]);
const EXITS: ReadonlySet<unknown> = new Set(["last", "first-failure"]);
const SIDES = ["producer", "consumer"] as const;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const quoted = (value: string): string => JSON.stringify(value);

/** The refusals of one pipe, each without the step's name. */
function refusalsOfPipe(pipe: Readonly<Record<string, unknown>>): readonly string[] {
  const refusals: string[] = [];
  for (const key of Object.keys(pipe)) {
    if (!PIPE_KEYS.has(key)) {
      refusals.push(`a pipe takes only \`pipe\` and \`exit\`, but it also has ${quoted(key)}`);
    }
  }
  if (!Object.hasOwn(pipe, "pipe")) {
    refusals.push('a pipe needs `"pipe": [producer, consumer]`');
  } else {
    const commands = pipe["pipe"];
    if (!Array.isArray(commands)) {
      refusals.push("a pipe's `pipe` is a list of exactly two commands");
    } else if (commands.length !== 2) {
      refusals.push(`a pipe holds exactly two commands, but this one holds ${commands.length}`);
    } else {
      for (const [index, command] of commands.entries()) {
        const side = SIDES[index]!;
        if (typeof command !== "string") {
          refusals.push(`a pipe's ${side} is a command string`);
        } else if (command.trim() === "") {
          refusals.push(`a pipe's ${side} is empty`);
        } else {
          refusals.push(...wordRefusals(command));
        }
      }
    }
  }
  if (!Object.hasOwn(pipe, "exit")) {
    refusals.push('a pipe needs `"exit": "last"` or `"exit": "first-failure"`');
  } else if (!EXITS.has(pipe["exit"])) {
    refusals.push(
      `a pipe's \`exit\` is ${JSON.stringify(pipe["exit"])}, and it takes "last" or "first-failure"`,
    );
  }
  return refusals;
}

/** The shell operator and placeholder words of one command string of a pipe. */
function wordRefusals(command: string): readonly string[] {
  return commandWords(command).flatMap((word) => {
    if (SHELL_OPERATOR_WORDS.has(word)) {
      return [`${quoted(word)} is shell syntax, but phax runs a pipe with no shell`];
    }
    if (PLACEHOLDER_WORD.test(word)) {
      return [`${quoted(word)} is a placeholder, but a pipe's commands run as written`];
    }
    return [];
  });
}

/** Where a list of steps sits: a profile's (and its workspace's), or the layer's top level. */
interface ListPlace {
  readonly profile?: string;
  readonly workspace?: string;
}

function suffixOf(place: ListPlace): string {
  const profile = place.profile === undefined ? "" : ` of profile ${quoted(place.profile)}`;
  const workspace = place.workspace === undefined ? "" : ` in workspace ${quoted(place.workspace)}`;
  return `${profile}${workspace}`;
}

function beforeGateRefusals(steps: unknown, path: string, place: ListPlace): readonly string[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step: unknown, index) => {
    if (!isRecord(step)) return [];
    const id = step["id"];
    const name =
      typeof id === "string"
        ? `before-gate step ${quoted(id)}${suffixOf(place)}`
        : `before-gate step ${path}[${index}]`;
    const command = step["command"];
    if (Array.isArray(command)) {
      return command.flatMap((element: unknown, position) =>
        isRecord(element)
          ? refusalsOfPipe(element).map((refusal) => `${name}, command ${position + 1}: ${refusal}`)
          : [],
      );
    }
    return isRecord(command) ? refusalsOfPipe(command).map((refusal) => `${name}: ${refusal}`) : [];
  });
}

function gateStepRefusals(steps: unknown, place: ListPlace): readonly string[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step: unknown, index) => {
    if (!isRecord(step)) return [];
    const command = step["command"];
    if (!isRecord(command)) return [];
    const name = `gate step ${index + 1}${suffixOf(place)}`;
    const refusals = refusalsOfPipe(command).map((refusal) => `${name}: ${refusal}`);
    if (step["input"] === "gate-request") {
      refusals.push(
        `${name}: a pipe takes no gate request, but the step declares \`input: "gate-request"\``,
      );
    }
    return refusals;
  });
}

function profilesRefusals(
  profiles: unknown,
  prefix: string,
  workspace: string | undefined,
): readonly string[] {
  if (!isRecord(profiles)) return [];
  return Object.entries(profiles).flatMap(([profile, entry]) => {
    if (!isRecord(entry)) return [];
    const place: ListPlace = { profile, ...(workspace === undefined ? {} : { workspace }) };
    return [
      ...beforeGateRefusals(entry["beforeGate"], `${prefix}.${profile}.beforeGate`, place),
      ...gateStepRefusals(entry["steps"], place),
    ];
  });
}

/**
 * Every refusal of the pipes of one configuration layer as written (phax.json
 * or a user overlay), one line each, in the order the layer declares them:
 * its top-level `beforeGate`, its top-level gate profiles, then each
 * workspace entry's. None when the layer holds no faulty pipe.
 */
export function pipeRefusals(layer: unknown): readonly string[] {
  if (!isRecord(layer)) return [];
  const refusals: string[] = [
    ...beforeGateRefusals(layer["beforeGate"], "beforeGate", {}),
    ...profilesRefusals(layer["gateProfiles"], "gateProfiles", undefined),
  ];
  const workspaces = layer["workspaces"];
  if (Array.isArray(workspaces)) {
    for (const [index, workspace] of workspaces.entries()) {
      if (!isRecord(workspace)) continue;
      const id = typeof workspace["id"] === "string" ? workspace["id"] : String(index);
      refusals.push(
        ...profilesRefusals(workspace["gateProfiles"], `workspaces[${id}].gateProfiles`, id),
      );
    }
  }
  return refusals;
}
