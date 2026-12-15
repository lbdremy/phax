import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { Result } from "effect";
import { ConfigValidationError } from "../domain/errors.js";
import { decodeTelemetryConfig, type TelemetryConfig } from "../schemas/telemetryConfig.js";
import { formatParseError } from "../schemas/formatError.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import type { UsableHome } from "./phaxHome.js";

const DEFAULT_TELEMETRY_CONFIG: TelemetryConfig = { enabled: true };
const DEFAULT_TELEMETRY_CONFIG_JSON = JSON.stringify(DEFAULT_TELEMETRY_CONFIG, null, 2) + "\n";

export type LoadTelemetryConfigError = ConfigValidationError;

/**
 * The telemetry config of `home` (its telemetry.json). A missing file is scaffolded there,
 * enabled, creating its directory.
 */
export function loadTelemetryConfig(
  home: UsableHome,
): Result.Result<TelemetryConfig, LoadTelemetryConfigError> {
  const configPath = phaxHomeFile(home, "telemetry.json");
  if (!existsSync(configPath)) {
    try {
      mkdirSync(dirname(configPath), { recursive: true });
      // "wx" flag: write-only exclusive — fails silently if file was created concurrently
      writeFileSync(configPath, DEFAULT_TELEMETRY_CONFIG_JSON, { flag: "wx" });
    } catch {
      // swallow: another process may have scaffolded the file between existsSync and writeFileSync
    }
    return Result.succeed(DEFAULT_TELEMETRY_CONFIG);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err) {
    return Result.fail(
      new ConfigValidationError({
        message: `\`${configPath}\` cannot be read or parsed: ${String(err)}`,
        path: configPath,
      }),
    );
  }

  const decoded = decodeTelemetryConfig(raw);
  if (Result.isFailure(decoded)) {
    return Result.fail(
      new ConfigValidationError({
        message: `\`${configPath}\` does not match the telemetry.json format:\n${formatParseError(decoded.failure)}`,
        path: configPath,
      }),
    );
  }

  return Result.succeed(decoded.success);
}
