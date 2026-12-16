import { Result } from "effect";
import { open, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  readAgentBindingFile,
  withSchemaUrl,
  type PersistedReadError,
} from "../schemas/persisted.js";
import { encodeAgentBindingFile, type PhaseAgentBinding } from "../schemas/phaseAgentBinding.js";

async function writeAtomic(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const rand = randomBytes(6).toString("hex");
  const tmpPath = `${filePath}.tmp.${rand}`;
  const handle = await open(tmpPath, "w");
  try {
    await handle.writeFile(content, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmpPath, filePath);
}

// The binding as phax writes it: `$schema` first, at agent-binding's current stamp.
function bindingText(binding: PhaseAgentBinding): string {
  return JSON.stringify(encodeAgentBindingFile(withSchemaUrl("agent-binding", binding)), null, 2);
}

// The binding at `filePath` in any shape phax wrote, or null when it is
// absent, is not JSON, or does not read (a binding stamped by a newer phax
// included): a patch never rewrites a binding it cannot read.
async function readPatchable(filePath: string): Promise<PhaseAgentBinding | null> {
  try {
    const text = await readFile(filePath, "utf8");
    const read = readAgentBindingFile(filePath, JSON.parse(text) as unknown);
    return Result.isSuccess(read) ? read.success.value : null;
  } catch {
    return null;
  }
}

export async function writeAgentBinding(
  phaseFolderPath: string,
  binding: PhaseAgentBinding,
): Promise<void> {
  const filePath = join(phaseFolderPath, "agent-binding.json");
  await writeAtomic(filePath, bindingText(binding));
}

export async function patchAgentBindingSession(
  phaseFolderPath: string,
  patch: { sessionId: string; status: PhaseAgentBinding["status"] },
): Promise<void> {
  const filePath = join(phaseFolderPath, "agent-binding.json");
  try {
    const binding = await readPatchable(filePath);
    if (binding !== null) {
      await writeAtomic(
        filePath,
        bindingText({ ...binding, sessionId: patch.sessionId, status: patch.status }),
      );
    }
  } catch {
    // Absent or malformed binding — no-op, mirrors persistSessionId's try/catch
  }
}

export async function patchAgentBindingStatus(
  phaseFolderPath: string,
  status: PhaseAgentBinding["status"],
): Promise<void> {
  const filePath = join(phaseFolderPath, "agent-binding.json");
  try {
    const binding = await readPatchable(filePath);
    if (binding !== null) await writeAtomic(filePath, bindingText({ ...binding, status }));
  } catch {
    // Absent or malformed binding — no-op
  }
}

/**
 * Why a phase's binding could not be read. `newer-release`: the binding is
 * stamped by a newer phax, and a caller refuses it with `message` (it names
 * the file and says to upgrade phax), never answering it as absent.
 * `unreadable`: every other failure (absent, not JSON, does not decode), which
 * each caller answers as no binding.
 */
export interface AgentBindingReadFailure {
  readonly reason: PersistedReadError["reason"];
  readonly message: string;
}

/**
 * The phase's binding in any shape phax wrote, without `version` or
 * `$schema`. A failure carries the bridge's message (it names the file; a
 * binding stamped by a newer phax says to upgrade phax) or the read error,
 * and its reason.
 */
export async function readAgentBinding(
  phaseFolderPath: string,
): Promise<Result.Result<PhaseAgentBinding, AgentBindingReadFailure>> {
  const filePath = join(phaseFolderPath, "agent-binding.json");
  try {
    const text = await readFile(filePath, "utf8");
    const read = readAgentBindingFile(filePath, JSON.parse(text) as unknown);
    if (Result.isSuccess(read)) {
      return Result.succeed(read.success.value);
    }
    return Result.fail({ reason: read.failure.reason, message: read.failure.message });
  } catch (err) {
    return Result.fail({
      reason: "unreadable",
      message: `\`agent-binding.json\` cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
