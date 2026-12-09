import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { CLI_LAUNCHER, cliArgs } from "../helpers/boundedSpawn.js";
import { printArtifacts } from "./helpers/artifacts.js";
import { snapshotOperatorPhaxHome } from "./helpers/operatorPhaxHome.js";
import { E2E_PROVIDERS, probeProvider } from "./helpers/providers.js";
import { runCli } from "./helpers/runCli.js";
import { createTempEnv, type TempEnv } from "./helpers/tempEnv.js";

// ac-granted, on a real Claude Code session: phax runs the fixture's two-phase plan in secure
// mode, and phase-01's handoff turn fills its draft through the `phax handoff` commands. The
// test reads the turn's own transcript (handoff-generation.jsonl and any corrective resume's):
// `phax handoff check` ran and was answered by phax, not refused by Claude Code's permission
// rules; every `phax handoff` call was let through; and the draft reached phase-handoff.json
// through `phax handoff add`, never through a file edit of `.phax-context/handoff.json`.
//
// The agent's `phax` is this branch's CLI: a `phax` shim on PATH that runs src/cli/main.ts
// through tsx, as runCli does, since an installed release may not know `phax handoff`.
//
// Claude Code only. Codex is told no command list (security.json records the four commands
// degraded, with enforcement none), so it has no permission refusal to prove. Vibe's bash
// allowlist would have one, but its session stream has another shape; the in-process grant test
// (tests/integration/handoffGrants.test.ts) covers what each provider is told.
//
// Opt-in like realFlow (PHAX_E2E_RUN=1): phax runs in a temporary phax home, HOME stays the
// operator's so the claude CLI keeps its sign-in, and the operator's ~/.phax is checked untouched.
const CLAUDE = E2E_PROVIDERS.find((provider) => provider.id === "claude-code");
if (CLAUDE === undefined) throw new Error("E2E_PROVIDERS names claude-code");
const shouldRun = process.env["PHAX_E2E_RUN"] === "1" && probeProvider(CLAUDE.executable);

interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
  /** The tool_result's text, once it arrived. */
  result?: string;
  isError?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringAt = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
};

// The tool calls of a Claude stream-json transcript, each with its result.
function toolCalls(transcript: string): ToolCall[] {
  const calls = new Map<string, ToolCall>();
  for (const raw of transcript.split("\n")) {
    let event: unknown;
    try {
      event = JSON.parse(raw);
    } catch {
      continue;
    }
    const message = isRecord(event) ? event["message"] : undefined;
    const content: unknown = isRecord(message) ? message["content"] : undefined;
    const blocks: readonly unknown[] = Array.isArray(content) ? content : [];
    for (const block of blocks) {
      if (!isRecord(block)) continue;
      const type = stringAt(block, "type");
      const id = stringAt(block, "id");
      if (type === "tool_use" && id !== undefined) {
        calls.set(id, { id, name: stringAt(block, "name") ?? "", input: block["input"] });
      }
      const useId = stringAt(block, "tool_use_id");
      const call = useId === undefined ? undefined : calls.get(useId);
      if (type === "tool_result" && call !== undefined) {
        const result = block["content"];
        call.result = typeof result === "string" ? result : JSON.stringify(result);
        call.isError = block["is_error"] === true;
      }
    }
  }
  return [...calls.values()];
}

const inputOf = (call: ToolCall, key: string): string =>
  (isRecord(call.input) ? stringAt(call.input, key) : undefined) ?? "";

// A tool result Claude Code wrote because a permission rule refused the call, not phax's answer.
const PERMISSION_REFUSAL =
  /requested permissions|haven't granted|requires approval|permission to use|not allowed/i;

describe.skipIf(!shouldRun)(
  "a real Claude Code handoff turn runs the phax handoff commands",
  () => {
    let env: TempEnv;
    let shimDir: string;
    let shortName: string | undefined;
    let failed = false;
    let operatorBefore: readonly string[] = [];

    beforeAll(() => {
      operatorBefore = snapshotOperatorPhaxHome();
      env = createTempEnv({ phaseModel: CLAUDE.phaseModel });
      shimDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-e2e-bin-")));
      const [entry, ...rest] = cliArgs();
      if (entry === undefined || rest.length > 0) throw new Error("cliArgs() names one entry");
      const shim = join(shimDir, "phax");
      writeFileSync(shim, `#!/bin/sh\nexec "${CLI_LAUNCHER}" "${entry}" "$@"\n`);
      chmodSync(shim, 0o755);
    });

    afterAll(() => {
      if (!env) return;
      expect(snapshotOperatorPhaxHome(), "the operator's ~/.phax should be untouched").toEqual(
        operatorBefore,
      );
      if (failed) {
        printArtifacts(
          { repoDir: env.repoDir, phaxHome: env.phaxHome, ...(shortName ? { shortName } : {}) },
          "tests failed",
        );
      } else {
        env.cleanup();
        rmSync(shimDir, { recursive: true, force: true });
      }
    });

    it(
      "phase-01's handoff turn checks its draft and fills it through the commands",
      { timeout: 600_000 },
      () => {
        // Kept for reading unless every expectation below holds.
        failed = true;
        const result = runCli(
          [
            "run",
            "--plan",
            "plan.md",
            "--provider-priority",
            "claude-code",
            "--security",
            "secure",
          ],
          env,
          {
            boundMs: 590_000, // a real provider call
            env: { PATH: `${shimDir}${delimiter}${process.env["PATH"] ?? ""}` },
          },
        );
        const output = `--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`;
        expect(result.exitCode, output).toBe(0);

        const runsDir = join(env.phaxHome, "runs");
        const runDirs = readdirSync(runsDir).filter((d) => !d.startsWith("."));
        expect(runDirs, "one run folder").toHaveLength(1);
        shortName = runDirs[0];
        const phaseFolder = join(runsDir, shortName ?? "", "phase-01");

        const transcripts = readdirSync(phaseFolder)
          .filter((name) => /^handoff-(generation|correction-\d\d)\.jsonl$/.test(name))
          .toSorted();
        expect(transcripts[0], "the handoff turn's transcript").toBe("handoff-generation.jsonl");
        const calls = transcripts.flatMap((name) =>
          toolCalls(readFileSync(join(phaseFolder, name), "utf8")),
        );
        const trace = calls
          .map(
            (call) =>
              `${call.name} ${JSON.stringify(call.input)} → ${call.result ?? "(no result)"}`,
          )
          .join("\n");

        const handoffCalls = calls.filter(
          (call) => call.name === "Bash" && /\bphax handoff\b/.test(inputOf(call, "command")),
        );
        for (const call of handoffCalls) {
          expect(call.result, `${inputOf(call, "command")} has no result\n${trace}`).toBeDefined();
          expect(call.result, `${inputOf(call, "command")} was refused\n${trace}`).not.toMatch(
            PERMISSION_REFUSAL,
          );
        }
        const checks = handoffCalls.filter((call) =>
          /\bphax handoff check\b/.test(inputOf(call, "command")),
        );
        expect(checks.length, `phax handoff check never ran\n${trace}`).toBeGreaterThan(0);
        const adds = handoffCalls.filter((call) =>
          /\bphax handoff add delivered\b/.test(inputOf(call, "command")),
        );
        expect(adds.length, `phax handoff add delivered never ran\n${trace}`).toBeGreaterThan(0);

        // The draft was never written as a file: only the commands wrote it.
        const draftEdits = calls.filter(
          (call) =>
            ["Write", "Edit", "MultiEdit"].includes(call.name) &&
            inputOf(call, "file_path").endsWith(join(".phax-context", "handoff.json")),
        );
        expect(draftEdits, `the draft was edited as a file\n${trace}`).toEqual([]);

        // The accepted document carries what the commands added.
        const documentPath = join(phaseFolder, "phase-handoff.json");
        expect(existsSync(documentPath), "phase-01/phase-handoff.json").toBe(true);
        const document: unknown = JSON.parse(readFileSync(documentPath, "utf8"));
        const delivered = isRecord(document) ? document["delivered"] : undefined;
        expect(Array.isArray(delivered) && delivered.length > 0, "delivered").toBe(true);
        expect(existsSync(join(phaseFolder, "phase-handoff.md")), "its rendering").toBe(true);
        failed = false;
      },
    );
  },
);
