import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { guardWww } from "../../../site/build/www-deploy-guard.js";

const dirs: Array<string> = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const build = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "www-guard-"));
  dirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<h1>phax</h1>");
  return dir;
};

describe("guardWww", () => {
  it("refuses a build holding an LFS pointer, naming it", () => {
    const dir = build();
    writeFileSync(
      join(dir, "assets", "tour.mp4"),
      "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 10\n",
    );
    expect(guardWww(dir)).toContain("/assets/tour.mp4");
  });

  it("passes a clean build", () => {
    expect(guardWww(build())).toBeUndefined();
  });
});
