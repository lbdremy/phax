import { Result } from "effect";
import { open, readFile, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import type { ClaudeSessionId } from "../../domain/branded.js";
import { readPhaseStatusFile, withSchemaUrl } from "../../schemas/persisted.js";
import { encodePhaseStatus } from "../../schemas/status.js";
import { PRIVATE_FILE_MODE, mkdirPrivate } from "../privateFiles.js";

async function writeAtomic(filePath: string, content: string): Promise<void> {
  await mkdirPrivate(dirname(filePath));
  const rand = randomBytes(6).toString("hex");
  const tmpPath = `${filePath}.tmp.${rand}`;
  const handle = await open(tmpPath, "w", PRIVATE_FILE_MODE);
  try {
    await handle.chmod(PRIVATE_FILE_MODE);
    await handle.writeFile(content, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmpPath, filePath);
}

export async function persistSessionId(
  sessionId: ClaudeSessionId,
  phaseFolderPath: string,
): Promise<void> {
  const sessionIdPath = join(phaseFolderPath, "claude-session-id.txt");
  const statusPath = join(phaseFolderPath, "status.json");

  await writeAtomic(sessionIdPath, sessionId);

  try {
    const text = await readFile(statusPath, "utf8");
    const decoded = readPhaseStatusFile(statusPath, JSON.parse(text) as unknown);
    if (Result.isSuccess(decoded)) {
      const updated = {
        ...decoded.success,
        claudeSessionId: sessionId,
        updatedAt: new Date().toISOString(),
      };
      await writeAtomic(
        statusPath,
        JSON.stringify(encodePhaseStatus(withSchemaUrl("phase-status", updated)), null, 2),
      );
    }
  } catch {
    // Status file absent or malformed — session-id.txt already written, continue.
  }
}
