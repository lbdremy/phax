import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Every unit and integration suite runs with the provider store variables
// empty, which phax reads as unset (`resolveProviderStoreRoots`), so a
// suite's stubbed HOME governs every provider store, in the test process and
// in any child that inherits its environment. Not used by vitest.e2e.config.ts,
// which also backs `test:e2e:real`: a real provider binary would read an
// empty value.
for (const variable of ["CLAUDE_CONFIG_DIR", "CODEX_HOME"]) {
  process.env[variable] = "";
}

// Vibe's home is an empty folder of its own, so a vibe child (a fake, in these
// suites) and a phax CLI child, which decodes VIBE_HOME from the environment it
// inherits, never look into the real ~/.vibe. The adapter itself checks only
// the accept-edits override path its caller hands it.
process.env["VIBE_HOME"] = mkdtempSync(join(tmpdir(), "phax-test-vibe-home-"));
