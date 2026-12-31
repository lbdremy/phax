// The two documents of a `phax do` run: the task the caller gives and the
// request phax records beside it. Each is born with `$schema`: no pre-schema
// shape, and a document without `$schema` is unreadable. Each refuses a key
// it does not name. The current shape, named by `CURRENT_SHAPES`, is phax's
// own file schema and decoder. The task is a strict input: its const
// `$schema` reads only its own stamp, and it has no frozen release. The
// request lists its 0.51.0 shape, written before `fixes` and `testFirst`, as
// a release, and lifts it with both null.
import {
  DoRequestFileSchema,
  decodeDoRequestFile,
  type DoRequestFile,
} from "../../../../src/schemas/doRequest.js";
import {
  DoRequestV0_51_0Schema,
  decodeDoRequestV0_51_0,
  type DoRequestV0_51_0,
} from "../../../../src/schemas/history/do-request/0.51.0.js";
import {
  DoTaskFileSchema,
  decodeDoTaskFile,
  type DoTaskFile,
} from "../../../../src/schemas/doTask.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// ── task

export type DoTaskShapes = {
  [K in CurrentShapeName<"do-task">]: DoTaskFile;
};

/** The id of every task shape the package reads. */
export type DoTaskShape = keyof DoTaskShapes;

export const doTaskFormat = defineFormat<DoTaskShapes>({
  id: "do-task",
  label: "task",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["do-task"],
    shape: { schema: DoTaskFileSchema, decode: decodeDoTaskFile },
  },
});

/** Reads a task given to `phax do`, or a run folder's or record's `do-task.json`. Never throws. */
export const parseDoTask: (input: unknown) => ParsedShape<DoTaskShapes> = doTaskFormat.parse;

/** The latest task: phax's in-memory value, with no `$schema`. */
export type LatestDoTask = Omit<DoTaskFile, "$schema">;

/** Upgrades a parsed task in memory: drops `$schema`, keeps every other fact. */
export function toLatestDoTask(value: DoTaskFile): LatestDoTask {
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}

// ── task request

export type DoRequestShapes = {
  "0.51.0": DoRequestV0_51_0;
} & {
  [K in CurrentShapeName<"do-request">]: DoRequestFile;
};

/** The id of every task request shape the package reads. */
export type DoRequestShape = keyof DoRequestShapes;

export const doRequestFormat = defineFormat<DoRequestShapes>({
  id: "do-request",
  label: "task request",
  preSchema: null,
  releases: [["0.51.0", { schema: DoRequestV0_51_0Schema, decode: decodeDoRequestV0_51_0 }]],
  current: {
    name: CURRENT_SHAPES["do-request"],
    shape: { schema: DoRequestFileSchema, decode: decodeDoRequestFile },
  },
});

/** Reads a run folder's or record's `do-request.json`. Never throws. */
export const parseDoRequest: (input: unknown) => ParsedShape<DoRequestShapes> =
  doRequestFormat.parse;

/** The latest task request: phax's in-memory value, with no `$schema`. */
export type LatestDoRequest = Omit<DoRequestFile, "$schema">;

/**
 * Upgrades a parsed task request in memory: drops `$schema` and keeps every
 * other fact. A 0.51.0 request predates `fixes` and `testFirst`, which no call
 * could name then, so it lifts with both null.
 */
export function toLatestDoRequest(value: DoRequestV0_51_0 | DoRequestFile): LatestDoRequest {
  if ("fixes" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  const { $schema: _schema, ...recorded } = value;
  return { ...recorded, fixes: null, testFirst: null };
}
