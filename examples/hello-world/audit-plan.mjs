// Read the request from the stdin stream rather than opening /dev/stdin:
// on Linux that path fails with ENXIO when the parent hands over a pipe.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const request = JSON.parse(input.trim());

// phax stamps the request with its `$schema` and reads the answer only as a
// `plan-audit-report`: an answer without this `$schema` is refused.
const REPORT_SCHEMA = "https://docs.phax.run/schemas/plan-audit-report/0.52.0.json";

const SRC_FILE = /^src\/(.+)\.ts$/;

const findings = [];
request.phases.forEach((phase, index) => {
  for (const file of phase.files) {
    const match = SRC_FILE.exec(file);
    if (match === null) continue;
    const testFile = `tests/${match[1]}.test.ts`;
    // Same-or-later: a phase that ships its own test is already paired, so the
    // slice starts at this phase rather than the one after it.
    const pairingPhases = request.phases.slice(index);
    const paired = pairingPhases.some((p) => p.files.includes(testFile));
    if (!paired) {
      findings.push({
        message: `${phase.id} touches ${file}; no phase from ${phase.id} onward touches ${testFile}`,
        phases: [phase.id],
      });
    }
  }
});

process.stdout.write(JSON.stringify({ $schema: REPORT_SCHEMA, findings }) + "\n");
