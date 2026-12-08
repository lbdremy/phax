// phax.run's deploy guard: the release workflow runs it before any upload. A
// deploy must never serve a Git LFS pointer in place of the file it stands for
// (the tour video, from a checkout without LFS), so it refuses a build holding
// one. It checks no schema URL (that guard is docs-only), reads no credential
// and uploads nothing. Exits 1 on refusal.
//   tsx site/build/www-deploy-guard.ts
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guardLfsPointers } from "./deploy-guard.js";

export const WWW_BUILD_DIR = resolve(import.meta.dirname, "../www/doc_build");

/** The finding naming the first Git LFS pointer in `buildDir`, or undefined. */
export function guardWww(buildDir: string = WWW_BUILD_DIR): string | undefined {
  return guardLfsPointers(buildDir);
}

function main(): void {
  const finding = guardWww();
  if (finding !== undefined) {
    process.stderr.write(`${finding}\n`);
    process.exit(1);
  }
  process.stdout.write("deploy guard: site/www/doc_build holds no Git LFS pointer\n");
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) main();
