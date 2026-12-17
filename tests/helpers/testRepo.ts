import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boundedOutput, GIT_BOUND_MS } from "./boundedSpawn.js";

// One isolated test repository in one git process. `git init` runs once, with its own config
// isolation; every repository-local key is then written into the new config file in one Node write.
// A repository git made another way (a clone, a worktree's main checkout) gets the same keys from
// configureTestRepo, with no git process.

interface TestRepoIdentity {
  readonly name: string;
  readonly email: string;
}

interface TestRepoConfig {
  /** Written as user.name / user.email; null writes none. Defaults to Ada Example. */
  readonly identity?: TestRepoIdentity | null;
  /** Further repository-local keys, written after the defaults. */
  readonly keys?: Readonly<Record<string, string>>;
}

interface TestRepoOptions extends TestRepoConfig {
  readonly initialBranch?: string;
  readonly bare?: boolean;
}

const DEFAULT_IDENTITY: TestRepoIdentity = { name: "Ada Example", email: "ada@example.test" };

/** The keys every helper-made repository gets. */
const DEFAULT_KEYS: Readonly<Record<string, string>> = {
  "maintenance.auto": "false",
  "gc.auto": "0",
  "commit.gpgsign": "false",
};

let emptyGlobalConfig: string | undefined;

/** An empty file the helper owns, so `git init` reads no global config. */
function ownedEmptyConfig(): string {
  if (emptyGlobalConfig === undefined || !existsSync(emptyGlobalConfig)) {
    const dir = mkdtempSync(join(tmpdir(), "phax-test-repo-"));
    emptyGlobalConfig = join(dir, "gitconfig");
    writeFileSync(emptyGlobalConfig, "");
  }
  return emptyGlobalConfig;
}

const WORD = /^[A-Za-z][A-Za-z0-9-]*$/;
const SUBSECTION = /^[A-Za-z0-9._/-]+$/;

function splitKey(key: string): { section: string; subsection: string | null; name: string } {
  const parts = key.split(".");
  const section = parts[0];
  const name = parts[parts.length - 1];
  if (
    parts.length < 2 ||
    section === undefined ||
    name === undefined ||
    !WORD.test(section) ||
    !WORD.test(name)
  ) {
    throw new Error(`setLocalConfig: "${key}" is not a section.name or section.sub.name key`);
  }
  const subsection = parts.length > 2 ? parts.slice(1, -1).join(".") : null;
  if (subsection !== null && !SUBSECTION.test(subsection)) {
    throw new Error(`setLocalConfig: "${key}" has a subsection with unsafe characters`);
  }
  return { section: section.toLowerCase(), subsection, name };
}

function quote(key: string, value: string): string {
  if (/[\n\r\0]/.test(value)) {
    throw new Error(`setLocalConfig: the value of "${key}" holds a newline or NUL`);
  }
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function configFileOf(repoDir: string): string {
  const dotGit = join(repoDir, ".git");
  if (existsSync(dotGit) && statSync(dotGit).isDirectory()) return join(dotGit, "config");
  if (existsSync(join(repoDir, "HEAD")) && existsSync(join(repoDir, "objects"))) {
    return join(repoDir, "config");
  }
  throw new Error(
    `setLocalConfig: ${repoDir} is neither a work tree with .git/ nor a bare repository`,
  );
}

/** Append repository-local keys to an existing repository's config file, with no git process. */
export function setLocalConfig(repoDir: string, keys: Readonly<Record<string, string>>): void {
  const groups = new Map<string, string[]>();
  for (const [key, value] of Object.entries(keys)) {
    const { section, subsection, name } = splitKey(key);
    const header = subsection === null ? `[${section}]` : `[${section} ${quote(key, subsection)}]`;
    const lines = groups.get(header) ?? [];
    lines.push(`\t${name} = ${quote(key, value)}`);
    groups.set(header, lines);
  }
  if (groups.size === 0) return;
  const file = configFileOf(repoDir);
  const existing = readFileSync(file, "utf8");
  const text = [...groups].map(([header, lines]) => [header, ...lines].join("\n")).join("\n");
  appendFileSync(file, `${existing === "" || existing.endsWith("\n") ? "" : "\n"}${text}\n`);
}

/**
 * Write the keys initTestRepo gives a repository (the defaults, the identity, `keys`) into an
 * existing repository, such as a clone, with no git process.
 */
export function configureTestRepo(repoDir: string, config: TestRepoConfig = {}): void {
  const identity = config.identity === undefined ? DEFAULT_IDENTITY : config.identity;
  setLocalConfig(repoDir, {
    ...DEFAULT_KEYS,
    ...(identity === null ? {} : { "user.name": identity.name, "user.email": identity.email }),
    ...config.keys,
  });
}

/** Make an isolated repository at `dir`, created when missing, in one git process. */
export function initTestRepo(dir: string, options: TestRepoOptions = {}): void {
  mkdirSync(dir, { recursive: true });
  const args = ["init", "--quiet"];
  if (options.initialBranch !== undefined) args.push(`--initial-branch=${options.initialBranch}`);
  if (options.bare === true) args.push("--bare");
  boundedOutput("git", args, {
    boundMs: GIT_BOUND_MS,
    cwd: dir,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: ownedEmptyConfig(),
    },
  });
  configureTestRepo(dir, options);
}
