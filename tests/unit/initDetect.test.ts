import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodeNamespace } from "../../src/domain/branded.js";
import {
  detectName,
  detectPackageManager,
  packageManagerNote,
  slugify,
  suggestGateCommands,
  type PackageManager,
  type PackageManagerDetection,
} from "../../src/domain/init/detect.js";
import { decodePackageJson } from "../../src/schemas/packageJson.js";

describe("slugify", () => {
  it("strips @scope/ prefix", () => {
    expect(slugify("@org/foo")).toBe("foo");
    expect(slugify("@my-org/my-package")).toBe("my-package");
  });

  it("lowercases and replaces invalid chars with hyphens", () => {
    expect(slugify("MyProject")).toBe("myproject");
    expect(slugify("my project")).toBe("my-project");
    expect(slugify("my.project")).toBe("my-project");
    expect(slugify("my_project")).toBe("my-project");
    expect(slugify("My.Cool_Project")).toBe("my-cool-project");
  });

  it("collapses runs of invalid chars into a single hyphen", () => {
    expect(slugify("a...b")).toBe("a-b");
    expect(slugify("a   b")).toBe("a-b");
  });

  it("trims leading and trailing hyphens", () => {
    expect(slugify("-foo-")).toBe("foo");
    expect(slugify("...foo...")).toBe("foo");
  });

  it("prefixes p- when result starts with a digit", () => {
    expect(slugify("123project")).toBe("p-123project");
    expect(slugify("1foo")).toBe("p-1foo");
    expect(slugify("@scope/2bar")).toBe("p-2bar");
  });

  it("output always satisfies the Namespace brand", () => {
    const cases = ["@org/foo", "MyProject", "my project", "1foo", "@scope/2bar", "a...b"];
    for (const raw of cases) {
      const s = slugify(raw);
      if (s) {
        expect(Result.isSuccess(decodeNamespace(s))).toBe(true);
      }
    }
  });
});

describe("detectName", () => {
  it("returns slugified pkg.name when present", () => {
    expect(detectName({ name: "my-app" }, "fallback")).toBe("my-app");
    expect(detectName({ name: "@org/my-lib" }, "fallback")).toBe("my-lib");
  });

  it("falls back to slugified cwdBasename when pkg.name is empty", () => {
    expect(detectName({ name: "" }, "my-dir")).toBe("my-dir");
    expect(detectName({}, "my-dir")).toBe("my-dir");
  });

  it("falls back to 'project' when both are empty/invalid", () => {
    expect(detectName({}, "")).toBe("project");
    expect(detectName({ name: "" }, "")).toBe("project");
  });

  it("output satisfies the Namespace brand", () => {
    const name = detectName({ name: "My App" }, "fallback");
    expect(Result.isSuccess(decodeNamespace(name))).toBe(true);
  });
});

const d = (
  name: PackageManager,
  from: PackageManagerDetection["from"],
  lockFiles: ReadonlyArray<string>,
): PackageManagerDetection => ({ name, from, lockFiles });

describe("detectPackageManager", () => {
  const rows: ReadonlyArray<{
    readonly label: string;
    readonly field?: string;
    readonly locks: ReadonlyArray<string>;
    readonly expected: PackageManagerDetection;
  }> = [
    { label: "pnpm field", field: "pnpm@10", locks: [], expected: d("pnpm", "field", []) },
    { label: "yarn field", field: "yarn@4", locks: [], expected: d("yarn", "field", []) },
    { label: "npm field", field: "npm@10", locks: [], expected: d("npm", "field", []) },
    { label: "bun field", field: "bun@1.2", locks: [], expected: d("bun", "field", []) },
    {
      label: "field wins over another manager's lock file",
      field: "pnpm@10",
      locks: ["yarn.lock"],
      expected: d("pnpm", "field", ["yarn.lock"]),
    },
    {
      label: "unknown field falls back to the lock file",
      field: "deno@2",
      locks: ["yarn.lock"],
      expected: d("yarn", "lock-file", ["yarn.lock"]),
    },
    {
      label: "package-lock.json",
      locks: ["package-lock.json"],
      expected: d("npm", "lock-file", ["package-lock.json"]),
    },
    {
      label: "npm-shrinkwrap.json",
      locks: ["npm-shrinkwrap.json"],
      expected: d("npm", "lock-file", ["npm-shrinkwrap.json"]),
    },
    { label: "yarn.lock", locks: ["yarn.lock"], expected: d("yarn", "lock-file", ["yarn.lock"]) },
    {
      label: "pnpm-lock.yaml",
      locks: ["pnpm-lock.yaml"],
      expected: d("pnpm", "lock-file", ["pnpm-lock.yaml"]),
    },
    { label: "bun.lock", locks: ["bun.lock"], expected: d("bun", "lock-file", ["bun.lock"]) },
    { label: "bun.lockb", locks: ["bun.lockb"], expected: d("bun", "lock-file", ["bun.lockb"]) },
    {
      label: "two npm lock files",
      locks: ["npm-shrinkwrap.json", "package-lock.json"],
      expected: d("npm", "lock-file", ["package-lock.json", "npm-shrinkwrap.json"]),
    },
    {
      label: "two bun lock files",
      locks: ["bun.lockb", "bun.lock"],
      expected: d("bun", "lock-file", ["bun.lock", "bun.lockb"]),
    },
    {
      label: "lock files of several managers",
      locks: ["pnpm-lock.yaml", "yarn.lock"],
      expected: d("npm", "assumed", ["yarn.lock", "pnpm-lock.yaml"]),
    },
    { label: "nothing at all", locks: [], expected: d("npm", "assumed", []) },
  ];

  it.each(rows)("$label", ({ field, locks, expected }) => {
    const pkg = field === undefined ? {} : { packageManager: field };
    expect(detectPackageManager(pkg, locks)).toEqual(expected);
  });
});

describe("packageManagerNote", () => {
  it("is null when the field or a lock file named the manager", () => {
    expect(packageManagerNote(d("pnpm", "field", []))).toBeNull();
    expect(packageManagerNote(d("yarn", "lock-file", ["yarn.lock"]))).toBeNull();
  });

  it("says npm was assumed when nothing names a manager", () => {
    const note = packageManagerNote(d("npm", "assumed", []));
    expect(note).toContain("no lock file, so it wrote npm commands");
    expect(note).toContain("phax init --force");
  });

  it("names the lock files when several managers were found", () => {
    const note = packageManagerNote(d("npm", "assumed", ["yarn.lock", "pnpm-lock.yaml"]));
    expect(note).toContain("(yarn.lock, pnpm-lock.yaml)");
    expect(note).toContain("so it wrote npm commands");
  });
});

describe("suggestGateCommands", () => {
  it("returns empty array when no scripts present", () => {
    expect(suggestGateCommands({}, "pnpm")).toEqual([]);
    expect(suggestGateCommands({ scripts: {} }, "pnpm")).toEqual([]);
  });

  it("includes only known scripts that are present", () => {
    const result = suggestGateCommands(
      { scripts: { typecheck: "tsc", build: "tsc -b", start: "node dist/main.js" } },
      "pnpm",
    );
    expect(result.map((r) => r.script)).toEqual(["typecheck", "build"]);
  });

  it.each([
    ["npm", "npm run"],
    ["bun", "bun run"],
    ["pnpm", "pnpm"],
    ["yarn", "yarn"],
  ] as const)("writes the command form %s runs", (pm, prefix) => {
    const scripts = { typecheck: "x", lint: "x", test: "x", "test:unit": "x" };
    const result = suggestGateCommands({ scripts }, pm);
    expect(result.map((r) => r.command)).toEqual([
      `${prefix} typecheck`,
      `${prefix} lint`,
      `${prefix} test:unit`,
      `${prefix} test`,
    ]);
  });

  it("marks typecheck and lint as recommended", () => {
    const result = suggestGateCommands({ scripts: { typecheck: "tsc", lint: "eslint ." } }, "pnpm");
    expect(result.find((r) => r.script === "typecheck")?.recommended).toBe(true);
    expect(result.find((r) => r.script === "lint")?.recommended).toBe(true);
  });

  it("marks test as recommended when test:unit is absent", () => {
    const result = suggestGateCommands({ scripts: { test: "vitest run" } }, "pnpm");
    expect(result.find((r) => r.script === "test")?.recommended).toBe(true);
  });

  it("marks test:unit recommended and test not recommended when both present", () => {
    const result = suggestGateCommands(
      { scripts: { test: "vitest run", "test:unit": "vitest run unit" } },
      "pnpm",
    );
    expect(result.find((r) => r.script === "test:unit")?.recommended).toBe(true);
    expect(result.find((r) => r.script === "test")?.recommended).toBe(false);
  });

  it("orders test:unit before test", () => {
    const result = suggestGateCommands(
      { scripts: { test: "vitest run", "test:unit": "vitest run unit" } },
      "pnpm",
    );
    const testUnitIdx = result.findIndex((r) => r.script === "test:unit");
    const testIdx = result.findIndex((r) => r.script === "test");
    expect(testUnitIdx).toBeLessThan(testIdx);
  });

  it("marks format, format:check, build as not recommended", () => {
    const result = suggestGateCommands(
      {
        scripts: {
          format: "prettier --write .",
          "format:check": "prettier --check .",
          build: "tsc -b",
        },
      },
      "pnpm",
    );
    for (const r of result) {
      expect(r.recommended).toBe(false);
    }
  });

  it("produces stable ordering across full script set", () => {
    const result = suggestGateCommands(
      {
        scripts: {
          build: "tsc -b",
          "format:check": "prettier --check .",
          format: "prettier --write .",
          test: "vitest run",
          "test:unit": "vitest run unit",
          lint: "eslint .",
          typecheck: "tsc",
        },
      },
      "pnpm",
    );
    expect(result.map((r) => r.script)).toEqual([
      "typecheck",
      "lint",
      "test:unit",
      "test",
      "format",
      "format:check",
      "build",
    ]);
  });
});

describe("decodePackageJson", () => {
  it("decodes a realistic package.json with extra unrelated keys", () => {
    const raw = {
      name: "@my-org/my-app",
      version: "1.2.3",
      description: "A cool app",
      main: "dist/index.js",
      license: "MIT",
      private: true,
      scripts: {
        build: "tsc -b",
        test: "vitest run",
        typecheck: "tsc --noEmit",
        start: "node dist/index.js",
      },
      packageManager: "pnpm@10.0.0",
      dependencies: { effect: "^3.0.0" },
      devDependencies: { vitest: "^2.0.0" },
      keywords: ["cli", "ai"],
      author: "Alice",
    };
    const result = decodePackageJson(raw);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.name).toBe("@my-org/my-app");
      expect(result.success.packageManager).toBe("pnpm@10.0.0");
      expect(result.success.scripts?.["typecheck"]).toBe("tsc --noEmit");
    }
  });

  it("decodes a minimal package.json with no relevant fields", () => {
    const result = decodePackageJson({ name: "bare", version: "0.0.1", private: true });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes an empty object", () => {
    const result = decodePackageJson({});
    expect(Result.isSuccess(result)).toBe(true);
  });
});
