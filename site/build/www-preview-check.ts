// phax.run's preview check: the release workflow runs it between
// `wrangler versions upload` and `wrangler versions deploy`. It reads the
// uploaded version's id and preview alias URL from wrangler's ND-JSON output
// file, requires the preview's home to show the title and every comparison
// and Work with us to answer 200, then hands the version id to the promote
// step as the step output `version-id`. It reads no credential. Exits 1 on
// failure, naming the failing path.
//   tsx site/build/www-preview-check.ts --upload-output <file> --tag vX.Y.Z
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { COMPARISONS } from "../www/pages.js";
import type { Fetch } from "./deploy-guard.js";
import { TITLE } from "./positioning.js";
import { readUpload, type Upload } from "./preview-check.js";

const ATTEMPTS = 12;
const RETRY_DELAY_MS = 5_000;
const FETCH_TIMEOUT_MS = 30_000;

/** The paths that must answer 200 besides the home. */
const REQUIRED_PATHS: ReadonlyArray<string> = [
  ...COMPARISONS.map((comparison) => comparison.route),
  "/work-with-us",
];

/** What one probe of the preview saw that fails the check, or undefined when it passes. */
async function probe(fetch: Fetch, previewUrl: string): Promise<string | undefined> {
  const base = previewUrl.replace(/\/+$/, "");
  let path = "/";
  try {
    const home = await fetch(`${base}/`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const body = await home.text();
    if (home.status !== 200) return `/ answered ${home.status}`;
    if (!body.includes(TITLE)) return `/ does not show the title "${TITLE}"`;
    for (const required of REQUIRED_PATHS) {
      path = required;
      const response = await fetch(`${base}${required}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.status !== 200) return `${required} answered ${response.status}`;
    }
    return undefined;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `${path} could not be fetched from ${base}: ${reason}`;
  }
}

/**
 * Probes the preview up to `attempts` times, sleeping between probes, until
 * it serves phax.run; returns the last failure seen, or undefined.
 */
export async function checkWwwPreview(options: {
  readonly fetch: Fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly previewUrl: string;
  readonly attempts?: number;
}): Promise<string | undefined> {
  const attempts = options.attempts ?? ATTEMPTS;
  let seen: string | undefined;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    seen = await probe(options.fetch, options.previewUrl);
    if (seen === undefined) return undefined;
    if (attempt < attempts) await options.sleep(RETRY_DELAY_MS);
  }
  return `✗ www preview check: after ${attempts} attempts, ${seen}`;
}

/** The whole check on injected I/O; returns the exit code. */
export async function runWwwPreviewCheck(options: {
  readonly argv: ReadonlyArray<string>;
  readonly readFile: (path: string) => string;
  readonly fetch: Fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly appendOutput: (line: string) => void;
  readonly stdout?: (text: string) => void;
  readonly stderr?: (text: string) => void;
  readonly attempts?: number;
}): Promise<number> {
  const out = options.stdout ?? (() => undefined);
  const err = options.stderr ?? (() => undefined);
  let values: { readonly "upload-output"?: string | undefined; readonly tag?: string | undefined };
  try {
    values = parseArgs({
      args: [...options.argv],
      options: { "upload-output": { type: "string" }, tag: { type: "string" } },
    }).values;
  } catch {
    values = {};
  }
  const tag = values.tag ?? "";
  const uploadOutput = values["upload-output"];
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || uploadOutput === undefined) {
    err("✗ www preview check: usage: www-preview-check.ts --upload-output <file> --tag vX.Y.Z\n");
    return 1;
  }
  let upload: Upload;
  try {
    upload = readUpload(options.readFile(uploadOutput));
  } catch (error) {
    err(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  const failure = await checkWwwPreview({
    fetch: options.fetch,
    sleep: options.sleep,
    previewUrl: upload.previewUrl,
    ...(options.attempts === undefined ? {} : { attempts: options.attempts }),
  });
  if (failure !== undefined) {
    err(`${failure}\n`);
    return 1;
  }
  options.appendOutput(`version-id=${upload.versionId}\n`);
  out(`www preview check: ${upload.previewUrl} serves phax.run (version ${upload.versionId})\n`);
  return 0;
}

async function main(): Promise<void> {
  const githubOutput = process.env["GITHUB_OUTPUT"];
  const code = await runWwwPreviewCheck({
    argv: process.argv.slice(2),
    readFile: (path) => readFileSync(path, "utf8"),
    fetch: globalThis.fetch,
    sleep: (ms) => setTimeout(ms),
    appendOutput: (line) => {
      if (githubOutput !== undefined && githubOutput !== "") appendFileSync(githubOutput, line);
    },
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
  if (code !== 0) process.exit(code);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) void main();
