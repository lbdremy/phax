// The pure half of the behaviour corpus coverage check: path notation, constraint
// listing, snapshot choice and the finders the coverage test prints, and the null tags
// the wording guard reads. Effect-free: it
// imports nothing from `effect`, directly or through another module.
//
// Path notation, one string per declared property: `a.b` for a property, `a[]` for the
// items of an array, `a.*` for the values of a record (`additionalProperties` or
// `patternProperties` holding a schema). `$ref` is followed into `$defs` with a cycle
// guard, and the branches of `anyOf`, `oneOf` and `allOf` all count. A document sets a
// path when it holds a value there: a key present, an array with an element, a record
// with an entry.

export type JsonObject = Readonly<Record<string, unknown>>;

/** The value as a plain object (a shallow copy), or undefined when it is not one. */
export function asRecord(value: unknown): JsonObject | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value));
}

export function compareReleases(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The snapshots of a format the coverage check holds its cases to, from the stems of its
 * snapshot files (`0.48.0`, `pre-schema`, `next`, …). `pre-schema` is ignored. With a
 * release and `next`: the highest release and `next`. With releases only: the highest.
 * With `next` alone (a format born in the release being developed): `next`.
 */
export function checkedSnapshots(names: ReadonlyArray<string>): ReadonlyArray<string> {
  const release = names
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .toSorted(compareReleases)
    .at(-1);
  const hasNext = names.includes("next");
  if (release !== undefined) return hasNext ? [release, "next"] : [release];
  if (hasNext) return ["next"];
  throw new Error(`no snapshot for ${names.length === 0 ? "the format" : names.join(", ")}`);
}

function child(prefix: string, key: string): string {
  return prefix === "" ? key : `${prefix}.${key}`;
}

function asNodes(value: unknown): JsonObject[] {
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((item) => {
    const record = asRecord(item);
    return record === undefined ? [] : [record];
  });
}

/** Every property path the schema declares, in the notation above. */
export function schemaPaths(schema: JsonObject): string[] {
  const defs = asRecord(schema["$defs"]) ?? {};
  const found = new Set<string>();
  const walk = (node: JsonObject, prefix: string, refs: ReadonlyArray<string>): void => {
    const ref = node["$ref"];
    if (typeof ref === "string") {
      const name = ref.replace("#/$defs/", "");
      const target = asRecord(defs[name]);
      if (refs.includes(name) || target === undefined) return;
      walk(target, prefix, [...refs, name]);
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      for (const branch of asNodes(node[key])) walk(branch, prefix, refs);
    }
    const properties = asRecord(node["properties"]);
    if (properties !== undefined) {
      for (const [key, sub] of Object.entries(properties)) {
        const path = child(prefix, key);
        found.add(path);
        for (const subNode of asNodes(sub)) walk(subNode, path, refs);
      }
    }
    const records: unknown[] = [];
    const additional = asRecord(node["additionalProperties"]);
    if (additional !== undefined) records.push(additional);
    const patterned = asRecord(node["patternProperties"]);
    if (patterned !== undefined) records.push(...Object.values(patterned));
    for (const sub of records) {
      const path = child(prefix, "*");
      found.add(path);
      for (const subNode of asNodes(sub)) walk(subNode, path, refs);
    }
    // `items: false` (an empty tuple) admits no item: its path is unreachable.
    if (node["items"] !== undefined && node["items"] !== false) {
      const path = `${prefix}[]`;
      found.add(path);
      for (const subNode of asNodes(node["items"])) walk(subNode, path, refs);
    }
  };
  walk(schema, "", []);
  return [...found].toSorted();
}

/** Every path a document sets. */
export function documentPaths(value: unknown, prefix = "", into = new Set<string>()): Set<string> {
  const record = asRecord(value);
  if (Array.isArray(value)) {
    if (value.length > 0) {
      const path = `${prefix}[]`;
      into.add(path);
      for (const item of value) documentPaths(item, path, into);
    }
  } else if (record !== undefined) {
    for (const [key, item] of Object.entries(record)) {
      for (const path of [child(prefix, key), child(prefix, "*")]) {
        into.add(path);
        documentPaths(item, path, into);
      }
    }
  }
  return into;
}

const CONSTRAINT_KEYWORDS = ["pattern", "minLength", "maxLength", "minItems", "enum", "const"];

export interface Constraint {
  readonly path: string;
  readonly keyword: string;
}

/**
 * Every distinct constraint of a snapshot, in the notation above: pattern, minLength,
 * maxLength, minItems, enum and const at the node's own path, `required` at each listed
 * key's own path. Sorted, each (path, keyword) once.
 */
export function constraintPaths(schema: JsonObject): Constraint[] {
  const defs = asRecord(schema["$defs"]) ?? {};
  const found = new Map<string, Constraint>();
  const add = (path: string, keyword: string): void => {
    found.set(`${path}\u0000${keyword}`, { path, keyword });
  };
  const walk = (node: JsonObject, prefix: string, refs: ReadonlyArray<string>): void => {
    const ref = node["$ref"];
    if (typeof ref === "string") {
      const name = ref.replace("#/$defs/", "");
      const target = asRecord(defs[name]);
      if (!refs.includes(name) && target !== undefined) walk(target, prefix, [...refs, name]);
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      for (const branch of asNodes(node[key])) walk(branch, prefix, refs);
    }
    for (const keyword of CONSTRAINT_KEYWORDS) {
      if (node[keyword] !== undefined && prefix !== "") add(prefix, keyword);
    }
    if (Array.isArray(node["required"])) {
      for (const key of node["required"]) {
        if (typeof key === "string") add(child(prefix, key), "required");
      }
    }
    const properties = asRecord(node["properties"]);
    if (properties !== undefined) {
      for (const [key, sub] of Object.entries(properties)) {
        for (const subNode of asNodes(sub)) walk(subNode, child(prefix, key), refs);
      }
    }
    const records: unknown[] = [];
    const additional = asRecord(node["additionalProperties"]);
    if (additional !== undefined) records.push(additional);
    const patterned = asRecord(node["patternProperties"]);
    if (patterned !== undefined) records.push(...Object.values(patterned));
    for (const sub of records) {
      for (const subNode of asNodes(sub)) walk(subNode, child(prefix, "*"), refs);
    }
    if (node["items"] !== undefined) {
      for (const subNode of asNodes(node["items"])) walk(subNode, `${prefix}[]`, refs);
    }
  };
  walk(schema, "", []);
  return [...found.values()].toSorted(
    (a, b) => a.path.localeCompare(b.path) || a.keyword.localeCompare(b.keyword),
  );
}

/**
 * Every null tag of a snapshot, in the notation above: a key that one object branch of an
 * `anyOf` or `oneOf` requires as `{"type": "null"}` while another requires it with any
 * other type (a cost-ledger entry's `phase`). The refusal adapter names a non-null value
 * at such a key with the non-null labels then `null` (`PhaseId | null`). A nested union's
 * branches count as the union's own, as Effect flattens them. Sorted.
 */
export function nullTagPaths(schema: JsonObject): string[] {
  const defs = asRecord(schema["$defs"]) ?? {};
  const found = new Set<string>();
  const deref = (node: JsonObject, refs: ReadonlyArray<string>): JsonObject => {
    const ref = node["$ref"];
    if (typeof ref !== "string") return node;
    const name = ref.replace("#/$defs/", "");
    const target = asRecord(defs[name]);
    return refs.includes(name) || target === undefined ? node : deref(target, [...refs, name]);
  };
  const objectBranches = (node: JsonObject): JsonObject[] =>
    ["anyOf", "oneOf"].flatMap((key) =>
      asNodes(node[key]).flatMap((branch) => {
        const target = deref(branch, []);
        return asRecord(target["properties"]) === undefined ? objectBranches(target) : [target];
      }),
    );
  const requiredTypes = (branch: JsonObject): Array<readonly [string, boolean]> => {
    const properties = asRecord(branch["properties"]) ?? {};
    const required = Array.isArray(branch["required"]) ? branch["required"] : [];
    return required.flatMap((key) => {
      const property = typeof key === "string" ? asRecord(properties[key]) : undefined;
      if (typeof key !== "string" || property === undefined) return [];
      return [[key, deref(property, [])["type"] === "null"] as const];
    });
  };
  const walk = (node: JsonObject, prefix: string, refs: ReadonlyArray<string>): void => {
    const ref = node["$ref"];
    if (typeof ref === "string") {
      const name = ref.replace("#/$defs/", "");
      const target = asRecord(defs[name]);
      if (!refs.includes(name) && target !== undefined) walk(target, prefix, [...refs, name]);
    }
    const declared = objectBranches(node).flatMap(requiredTypes);
    for (const [key, isNull] of declared) {
      if (isNull && declared.some(([other, otherNull]) => other === key && !otherNull)) {
        found.add(child(prefix, key));
      }
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      for (const branch of asNodes(node[key])) walk(branch, prefix, refs);
    }
    const properties = asRecord(node["properties"]);
    if (properties !== undefined) {
      for (const [key, sub] of Object.entries(properties)) {
        for (const subNode of asNodes(sub)) walk(subNode, child(prefix, key), refs);
      }
    }
    const records: unknown[] = [];
    const additional = asRecord(node["additionalProperties"]);
    if (additional !== undefined) records.push(additional);
    const patterned = asRecord(node["patternProperties"]);
    if (patterned !== undefined) records.push(...Object.values(patterned));
    for (const sub of records) {
      for (const subNode of asNodes(sub)) walk(subNode, child(prefix, "*"), refs);
    }
    if (node["items"] !== undefined) {
      for (const subNode of asNodes(node["items"])) walk(subNode, `${prefix}[]`, refs);
    }
  };
  walk(schema, "", []);
  return [...found].toSorted();
}

export function constraintCaseName(c: Constraint): string {
  return `constraint ${c.path} ${c.keyword}`;
}

/** The name of the current case that holds a format's current document without `$schema`. */
export const SCHEMA_REQUIRED_CASE = "constraint $schema required";

/** The paths of the snapshot that no document sets, sorted. */
export function unsetPaths(snapshot: JsonObject, documents: ReadonlyArray<unknown>): string[] {
  const set = new Set<string>();
  for (const document of documents) {
    for (const path of documentPaths(document)) set.add(path);
  }
  return schemaPaths(snapshot).filter((path) => !set.has(path));
}

/**
 * The `constraint <path> <keyword>` names of the snapshot's constraints that no refused
 * case carries, sorted. `constraint $schema required` is guarded by its own test.
 */
export function uncoveredConstraints(
  snapshot: JsonObject,
  refusedCaseNames: ReadonlySet<string>,
): string[] {
  return constraintPaths(snapshot)
    .map(constraintCaseName)
    .filter((name) => name !== SCHEMA_REQUIRED_CASE && !refusedCaseNames.has(name))
    .toSorted();
}

/** The message of the path check: names the format and the snapshot (a release or `next`). */
export function unsetPathsMessage(id: string, snapshot: string): string {
  return `${id} ${snapshot}: paths no accepted current case sets`;
}

/** The message of the constraint check. */
export function uncoveredConstraintsMessage(id: string, snapshot: string): string {
  return `${id} ${snapshot}: constraints without a refused current case`;
}

/** The message of the encode check. */
export function unsetEncodedPathsMessage(id: string, snapshot: string): string {
  return `${id} ${snapshot}: paths no encoded case sets`;
}
