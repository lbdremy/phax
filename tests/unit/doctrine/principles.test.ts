// The citable principle ids of a doctrine, and the decide rules on the session doctrine file.
// Moved from tests/unit/decide/doctrine.test.ts when src/domain/decide/doctrine.ts gave way to
// src/domain/doctrine/principles.ts; the doctrines here are made up, but for the default decide
// doctrine skills, read as the bundle holds them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import type { DoctrineInForce } from "../../../src/domain/doctrine/instructions.js";
import { decidePrincipleIds } from "../../../src/domain/doctrine/principles.js";
import { citableIds } from "../../helpers/doctrineRecord.js";

const range = (prefix: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i)}`);

const DOCTRINE = [
  "# Made-up doctrine",
  "",
  "1. **Weigh the loss** (`K0`). Name it first.",
  "2. `G0` opens this numbered item.",
  "3) `G1` opens this one too.",
  "",
  "- `K1` (`G0`) **Keep the default.**",
  "* `K2` **Refuse, don't warn.**",
  "+ `K3` **Be total.**",
  "  - `K4` nested bullet",
  "- **Prose first** then `K5` later",
  "- `K1` again, deduplicated",
  "- `9x` not an id",
  "",
  "```md",
  "- `K6` inside a fence",
  "```",
  "",
  "~~~",
  "- `K7` inside a tilde fence",
  "~~~",
  "",
  "Not a list `K8`.",
].join("\n");

describe("the citable ids of a doctrine", () => {
  it("returns the ids that open list items, in order, deduplicated, outside fences", () => {
    expect(citableIds(DOCTRINE)).toEqual(["G0", "G1", "K1", "K2", "K3", "K4"]);
  });

  it("counts only the opening id, never a parenthesised or prose one", () => {
    expect(citableIds("- `S1` (`C1`) **Adopt…**")).toEqual(["S1"]);
    expect(citableIds("3. **Adopt the recommendation** (`S1`)")).toEqual([]);
  });

  it("returns nothing for text without list items", () => {
    expect(citableIds("# Title\n\nJust `X1` prose.\n")).toEqual([]);
  });
});

const skillIds = (name: string): readonly string[] =>
  citableIds(
    readFileSync(join(import.meta.dirname, "../../../.claude/skills", name, "SKILL.md"), "utf8"),
  );

describe("the default decide doctrines", () => {
  // The same ids, in the same order, as the phax-decide-spec and phax-decide-plan skills
  // defined before their principles moved to the default doctrines.
  it("phax-decide-spec-doctrine defines C1–C5, E0 and S1–S10, in document order (S0 stays prose)", () => {
    expect(skillIds("phax-decide-spec-doctrine")).toEqual([
      ...range("C", 1, 5),
      "E0",
      ...range("S", 1, 10),
    ]);
  });

  it("phax-decide-plan-doctrine defines C1–C5, E0 and P1–P9, in document order", () => {
    expect(skillIds("phax-decide-plan-doctrine")).toEqual([
      ...range("C", 1, 5),
      "E0",
      ...range("P", 1, 9),
    ]);
  });

  it("leaves the decide contracts with no citable id", () => {
    expect(skillIds("phax-decide-spec")).toEqual([]);
    expect(skillIds("phax-decide-plan")).toEqual([]);
  });
});

describe("decidePrincipleIds", () => {
  const inForce: DoctrineInForce = {
    kind: "default",
    name: "phax-decide-spec-doctrine",
    text: DOCTRINE,
  };

  it("answers the doctrine in force's ids when there is no session file", () => {
    const ids = decidePrincipleIds({ doctrine: inForce, sessionFile: null });
    if (Result.isFailure(ids)) throw new Error(ids.failure);
    expect([...ids.success]).toEqual(["G0", "G1", "K1", "K2", "K3", "K4"]);
  });

  it("answers no id for a doctrine in force that defines none", () => {
    const ids = decidePrincipleIds({
      doctrine: { kind: "project", path: ".phax/doctrine/decide-spec.md", text: "Prose only.\n" },
      sessionFile: null,
    });
    if (Result.isFailure(ids)) throw new Error(ids.failure);
    expect([...ids.success]).toEqual([]);
  });

  it("adds the session file's ids after the doctrine in force's", () => {
    const ids = decidePrincipleIds({
      doctrine: inForce,
      sessionFile: { path: "docs/doctrine/spec.md", text: "- `X1` **Project rule.**\n" },
    });
    if (Result.isFailure(ids)) throw new Error(ids.failure);
    expect([...ids.success]).toEqual(["G0", "G1", "K1", "K2", "K3", "K4", "X1"]);
  });

  it("refuses a session file that defines no principle id, naming its path", () => {
    const ids = decidePrincipleIds({
      doctrine: inForce,
      sessionFile: { path: "docs/doctrine/empty.md", text: "Prose naming `X1` only.\n" },
    });
    if (Result.isSuccess(ids)) throw new Error("expected a refusal");
    expect(ids.failure).toContain("`docs/doctrine/empty.md` defines no principle id");
  });

  it("refuses a session file that redefines ids of the doctrine in force, naming every overlap and the doctrine", () => {
    const ids = decidePrincipleIds({
      doctrine: { kind: "project", path: ".phax/doctrine/decide-spec.md", text: DOCTRINE },
      sessionFile: {
        path: "docs/doctrine/clash.md",
        text: "- `K1` mine\n- `X1` ok\n- `K3` mine too\n",
      },
    });
    if (Result.isSuccess(ids)) throw new Error("expected a refusal");
    expect(ids.failure).toContain("`docs/doctrine/clash.md` redefines `K1`, `K3`");
    expect(ids.failure).toContain("`.phax/doctrine/decide-spec.md`");
    expect(ids.failure).not.toContain("`X1`");
  });
});
