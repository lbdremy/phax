import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { PhaxConfig } from "../schemas/phaxConfig.js";
import { encodePhaxConfigFile } from "../schemas/phaxConfigFormat.js";
import { currentSchemaUrl, withSchemaUrl } from "../schemas/persisted.js";

export type InitResult =
  | { kind: "already_initialized"; configPath: string }
  | { kind: "created"; configPath: string; schemaReference: string };

/** phax.json's text as phax writes it: `$schema` first, at phax-config's current stamp. */
export function serializePhaxConfig(config: PhaxConfig): string {
  return JSON.stringify(encodePhaxConfigFile(withSchemaUrl("phax-config", config)), null, 2) + "\n";
}

export function initProject(input: { cwd: string; force?: boolean }): InitResult {
  const { cwd, force } = input;
  const configPath = join(cwd, "phax.json");
  const schemaReference = currentSchemaUrl("phax-config");

  if (existsSync(configPath) && !force) {
    return { kind: "already_initialized", configPath };
  }

  const name = basename(cwd) || "project";
  const config: PhaxConfig = {
    name,
    beforeGate: [],
    gateProfiles: {
      fast: {
        protectedPaths: [],
        beforeGate: [],
        steps: [
          {
            command: "echo 'replace with your gate commands in phax.json'",
            surface: "local",
            firing: "every-phase",
            output: "log",
          },
        ],
      },
    },
  };

  writeFileSync(configPath, serializePhaxConfig(config), "utf8");

  return { kind: "created", configPath, schemaReference };
}
