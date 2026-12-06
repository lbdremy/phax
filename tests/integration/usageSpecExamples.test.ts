import { describe, expect, it } from "vitest";
import { generateUsageSpec } from "../../scripts/generate-usage-spec.js";
import { exitCodesOf, fullName } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";

// Commands that must have both long_help and every example in the spec: each runner command
// whose definition declares a long help and examples (cliDocs held them before the commands
// moved onto the runner). This gate prevents a regression where the generator fails to emit the
// metadata a definition declares.
const DOCUMENTED_COMMANDS = phaxProgram.commands.filter(
  (command) => command.help !== undefined && (command.examples?.length ?? 0) > 0,
);

describe("usageSpec examples gate", () => {
  const spec = generateUsageSpec();

  it("covers the commands cliDocs documented before they moved", () => {
    const names = DOCUMENTED_COMMANDS.map((command) => fullName(command).join(" "));
    for (const name of ["run", "resume", "reset-phase", "enter-phase", "artifact decide"]) {
      expect(names).toContain(name);
    }
  });

  for (const command of DOCUMENTED_COMMANDS) {
    const cmdName = fullName(command).join(" ");
    it(`cmd "${cmdName}" has its long_help in the generated spec`, () => {
      // Its short help opens the long_help: its help, then its `Exit codes:` block, one list item
      // per code it declares; then each topic follows in full under a `### <topic>` heading.
      const topics = command.topics ?? [];
      const codes = exitCodesOf(phaxProgram, command) ?? [];
      expect(codes.length).toBeGreaterThan(0);
      const exitBlock = [
        "Exit codes:",
        "",
        ...codes.map(({ code, label }) => `- \`${code}\` ${label}`),
      ].join("\n");
      const shortHelp = JSON.stringify(`${command.help ?? ""}\n\n${exitBlock}`);
      expect(spec, `cmd "${cmdName}" is missing its long_help`).toContain(
        `long_help=${topics.length === 0 ? shortHelp : shortHelp.slice(0, -1)}`,
      );
      const topicTexts = topics.map((topic) =>
        JSON.stringify(`\n\n### ${topic.name}\n\n${topic.text}`).slice(1, -1),
      );
      expect(
        spec,
        `cmd "${cmdName}" is missing its topics, in order, right after its exit codes`,
      ).toContain(`${shortHelp.slice(0, -1)}${topicTexts.join("")}"`);
    });

    it(`cmd "${cmdName}" has its example nodes in the generated spec`, () => {
      for (const example of command.examples ?? []) {
        expect(spec, `cmd "${cmdName}" is missing an example node`).toContain(
          `example ${JSON.stringify(example)}`,
        );
      }
    });
  }
});
