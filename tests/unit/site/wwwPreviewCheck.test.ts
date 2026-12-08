import { describe, expect, it } from "vitest";
import type { Fetch } from "../../../site/build/deploy-guard.js";
import { TITLE } from "../../../site/build/positioning.js";
import { runWwwPreviewCheck } from "../../../site/build/www-preview-check.js";
import { COMPARISONS } from "../../../site/www/pages.js";

const PREVIEW = "https://v0-18-0-phax-www.example.workers.dev";
const VERSION = "0f1e2d3c-aaaa-bbbb-cccc-000000000000";
const UPLOAD = JSON.stringify({
  type: "version-upload",
  version: 1,
  worker_name: "phax-www",
  version_id: VERSION,
  preview_alias_url: PREVIEW,
});

const fakeFetch =
  (missing: ReadonlySet<string>): Fetch =>
  (url) => {
    const path = url.slice(PREVIEW.length);
    if (missing.has(path)) return Promise.resolve(new Response("not found", { status: 404 }));
    return Promise.resolve(new Response(path === "/" ? `<h1>${TITLE}</h1>` : "ok"));
  };

const run = async (missing: ReadonlySet<string>) => {
  const output: Array<string> = [];
  const errors: Array<string> = [];
  const code = await runWwwPreviewCheck({
    argv: ["--upload-output", "upload.ndjson", "--tag", "v0.18.0"],
    readFile: () => `${UPLOAD}\n`,
    fetch: fakeFetch(missing),
    sleep: () => Promise.resolve(),
    appendOutput: (line) => output.push(line),
    stderr: (text) => errors.push(text),
    attempts: 2,
  });
  return { code, output, errors: errors.join("") };
};

describe("runWwwPreviewCheck", () => {
  it("fails naming the missing comparison and writes no version id", async () => {
    expect(COMPARISONS.map((c) => c.route)).toContain("/compare/spec-kit-vs-phax");
    const result = await run(new Set(["/compare/spec-kit-vs-phax"]));
    expect(result.code).toBe(1);
    expect(result.errors).toContain("/compare/spec-kit-vs-phax");
    expect(result.output).toEqual([]);
  });

  it("fails when Work with us is missing", async () => {
    const result = await run(new Set(["/work-with-us"]));
    expect(result.code).toBe(1);
    expect(result.errors).toContain("/work-with-us");
    expect(result.output).toEqual([]);
  });

  it("fails when the home lacks the title", async () => {
    const output: Array<string> = [];
    const code = await runWwwPreviewCheck({
      argv: ["--upload-output", "u", "--tag", "v0.18.0"],
      readFile: () => UPLOAD,
      fetch: () => Promise.resolve(new Response("<h1>other</h1>")),
      sleep: () => Promise.resolve(),
      appendOutput: (line) => output.push(line),
      attempts: 1,
    });
    expect(code).toBe(1);
    expect(output).toEqual([]);
  });

  it("passes a preview serving every route and writes the version id", async () => {
    const result = await run(new Set());
    expect(result.code).toBe(0);
    expect(result.output).toEqual([`version-id=${VERSION}\n`]);
  });

  it("refuses bad arguments", async () => {
    const code = await runWwwPreviewCheck({
      argv: ["--tag", "latest"],
      readFile: () => UPLOAD,
      fetch: fakeFetch(new Set()),
      sleep: () => Promise.resolve(),
      appendOutput: () => undefined,
    });
    expect(code).toBe(1);
  });
});
