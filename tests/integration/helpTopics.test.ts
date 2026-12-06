// phax run's help split: its --help is short, with its exit codes and topic names; one topic is
// printed by `phax help run <topic>`, an unknown one is refused with 64; docs/cli/reference.md
// keeps every topic in full; and completion after `phax help run ` offers the topic names.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fullName } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { boundedSpawn, SCRIPT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { phaxCall } from "../helpers/runnerCall.js";

const repoRoot = join(fileURLToPath(import.meta.url), "../../..");

const run = phaxProgram.commands.find((command) => fullName(command).join(" ") === "run");
const topics = run?.topics ?? [];

const REQUIRED_TOPICS = [
  "gates",
  "acceptance",
  "hold",
  "protected-paths",
  "linked-plans",
  "configuration",
];

/** What `phax help run <topic>` prints after its heading and the blank line under it. */
async function printedTopic(name: string): Promise<string> {
  const result = await phaxCall(["help", "run", name]);
  expect(result.code).toBe(0);
  const heading = `phax run — ${name}\n\n`;
  expect(result.out.startsWith(heading)).toBe(true);
  return result.out.slice(heading.length);
}

describe("phax run's help topics", () => {
  it("declares the required topics", () => {
    expect(topics.map((topic) => topic.name)).toEqual(expect.arrayContaining(REQUIRED_TOPICS));
  });

  it("run-help-short: --help holds the usage, options, exit codes and topic names, in at most 300 words", async () => {
    const result = await phaxCall(["run", "--help"]);
    expect(result.code).toBe(0);
    const text = result.out;
    expect(text).toContain("Usage: phax run [options] [short-name]");
    expect(text).toContain("--plan <path>");
    expect(text).toContain("--hold [selection]");
    const exits: Readonly<Record<string, number>> = run?.exits ?? {};
    const codes = [0, ...Object.values(exits), ...Object.keys(run?.verdicts ?? {}).map(Number)];
    const section = text.slice(text.indexOf("\nExit codes:\n"));
    expect(text).toContain("\nExit codes:\n");
    for (const code of new Set(codes)) {
      expect(section).toMatch(new RegExp(`\\n  ${code} +\\S`));
    }
    expect(text).toContain("Topics (phax help run <topic>):");
    const listed = text.slice(text.indexOf("Topics (phax help run <topic>):"));
    for (const name of REQUIRED_TOPICS) expect(listed).toContain(name);
    expect(text.split(/\s+/).filter((word) => word !== "").length).toBeLessThanOrEqual(300);
    // No topic's text is in the short help.
    for (const topic of topics) expect(text).not.toContain(topic.text.slice(0, 60));
  });

  it("help-topic-prints: phax help run hold prints the --hold text alone and exits 0", async () => {
    const result = await phaxCall(["help", "run", "hold"]);
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toContain("--hold [selection] stops the run for review at headless phases");
    const hold = topics.find((topic) => topic.name === "hold");
    expect(result.out).toBe(`phax run — hold\n\n${hold?.text ?? ""}\n`);
    for (const other of topics.filter((topic) => topic.name !== "hold")) {
      expect(result.out).not.toContain(other.text.slice(0, 60));
    }
  });

  it("help-unknown-topic-refused: phax help run holds exits 64 and lists run's topics", async () => {
    const result = await phaxCall(["help", "run", "holds"]);
    expect(result.code).toBe(64);
    expect(result.out).toBe("");
    expect(result.err).toContain("error: phax run has no topic 'holds'; topics: ");
    for (const topic of topics) expect(result.err).toContain(topic.name);
  });

  it("reference-keeps-topics: docs/cli/reference.md's phax run section holds the short help, then each topic in full under its heading", async () => {
    const reference = readFileSync(join(repoRoot, "docs/cli/reference.md"), "utf8");
    const start = reference.indexOf("\n## `phax run`\n");
    expect(start).toBeGreaterThan(-1);
    const end = reference.indexOf("\n## `", start + 1);
    const section = reference.slice(start, end === -1 ? undefined : end);

    // The short help: run's help, then its exit codes, one list item per code `--help` lists.
    const help = run?.help ?? "";
    expect(help).not.toBe("");
    const helpAt = section.indexOf(`\n${help}\n\nExit codes:\n\n`);
    expect(helpAt).toBeGreaterThan(-1);
    const exits: Readonly<Record<string, number>> = run?.exits ?? {};
    const codes = [0, ...Object.values(exits), ...Object.keys(run?.verdicts ?? {}).map(Number)];
    const exitBlock = section.slice(helpAt, section.indexOf("\n### ", helpAt));
    for (const code of new Set(codes))
      expect(exitBlock).toMatch(new RegExp(`\\n- \`${code}\` \\S`));

    // Then each topic, in order, under a `### <topic>` heading, the text `phax help run <topic>`
    // prints.
    let previous = helpAt;
    for (const topic of topics) {
      const printed = await printedTopic(topic.name);
      const at = section.indexOf(`\n### ${topic.name}\n\n${printed}`);
      expect(at, topic.name).toBeGreaterThan(previous);
      previous = at;
    }
  });

  it("topics-complete: completion after phax help run offers the topic names", () => {
    const result = boundedSpawn(
      "usage",
      ["complete-word", "-f", join(repoRoot, "phax.usage.kdl"), "phax", "help", "run", ""],
      { boundMs: SCRIPT_BOUND_MS, env: { ...process.env } },
    );
    expect(result.status).toBe(0);
    const offered = result.stdout.split("\n").map((line) => line.trim());
    expect(offered).toEqual(expect.arrayContaining(REQUIRED_TOPICS));
  });
});
