import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Result, SchemaIssue, type Schema } from "effect";
import { describe, expect, it } from "vitest";
import { judgeEquivalence } from "../../../packages/schemas/build/equivalence.js";
import {
  preSchemaTableEntry,
  renderJsonSchemas,
} from "../../../packages/schemas/build/jsonSchemas.js";
import {
  parseAuthoringRecordManifest,
  parseCodeReviewSession,
  parsePublication,
  parseAgentBinding,
  parseModelResolution,
  parseGlobalFileReconciliation,
  parseConfigSnapshot,
  parseSecurityPosture,
  parseAdjustPlanSession,
  parsePhaxConfig,
  parsePhaxUserOverlay,
  parseComplianceReview,
  parseGateAttribution,
  parsePhaseFileReconciliation,
  parsePhaseRecordManifest,
  parsePhaseStatus,
  parsePhaxPlan,
  parsePlanApprovals,
  parsePlanDocument,
  parseRegistry,
  parseRunStatus,
  parseSpecApprovals,
  parseSpecDocument,
} from "../../../packages/schemas/src/index.js";
import type { ParseFailure } from "../../../packages/schemas/src/parsed.js";
import { readCorpusDocuments } from "../../../scripts/schemas-check.js";
import * as authoringRecordManifest from "../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import * as codeReviewSession from "../../../src/schemas/history/code-review-session/pre-schema.js";
import * as publication from "../../../src/schemas/history/publication/pre-schema.js";
import * as agentBinding from "../../../src/schemas/history/agent-binding/pre-schema.js";
import * as modelResolution from "../../../src/schemas/history/model-resolution/pre-schema.js";
import * as globalFileReconciliation from "../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import * as configSnapshot from "../../../src/schemas/history/config-snapshot/pre-schema.js";
import * as securityPosture from "../../../src/schemas/history/security-posture/pre-schema.js";
import * as adjustPlanSession from "../../../src/schemas/history/adjust-plan-session/pre-schema.js";
import * as phaxConfig from "../../../src/schemas/history/phax-config/pre-schema.js";
import * as phaxUserOverlay from "../../../src/schemas/history/phax-user-overlay/pre-schema.js";
import * as complianceReview from "../../../src/schemas/history/compliance-review/pre-schema.js";
import * as gateAttribution from "../../../src/schemas/history/gate-attribution/pre-schema.js";
import * as phaseFileReconciliation from "../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import * as phaseRecordManifest from "../../../src/schemas/history/phase-record-manifest/pre-schema.js";
import * as phaseStatus from "../../../src/schemas/history/phase-status/pre-schema.js";
import * as phaxPlan from "../../../src/schemas/history/phax-plan/pre-schema.js";
import * as planApprovals from "../../../src/schemas/history/plan-approvals/pre-schema.js";
import * as planDocument from "../../../src/schemas/history/plan-document/pre-schema.js";
import * as registry from "../../../src/schemas/history/registry/pre-schema.js";
import * as runStatus from "../../../src/schemas/history/run-status/pre-schema.js";
import * as specApprovals from "../../../src/schemas/history/spec-approvals/pre-schema.js";
import * as specDocument from "../../../src/schemas/history/spec-document/pre-schema.js";
import {
  PRE_SCHEMA_FORMAT_IDS,
  type Excess,
  type FormatId,
  type PreSchemaFormatId,
} from "../../../src/schemas/schemaUrl.js";
import { preSchemaDocuments, withKey, withoutKey } from "./documents.js";

interface FrozenModule {
  readonly schema: Schema.Top;
  readonly decode: (input: unknown) => Result.Result<unknown, Schema.SchemaError>;
  readonly parse: (input: unknown) => { readonly ok: true; readonly shape: string } | ParseFailure;
}

/**
 * The frozen module of each format with a pre-schema shape, and the package
 * parse function that reads it. A format born with $schema has none.
 */
const FROZEN: { readonly [F in PreSchemaFormatId]: FrozenModule } = {
  registry: {
    schema: registry.RegistryPreSchemaSchema,
    decode: registry.decodeRegistryPreSchema,
    parse: parseRegistry,
  },
  "run-status": {
    schema: runStatus.RunStatusPreSchemaSchema,
    decode: runStatus.decodeRunStatusPreSchema,
    parse: parseRunStatus,
  },
  "phase-status": {
    schema: phaseStatus.PhaseStatusPreSchemaSchema,
    decode: phaseStatus.decodePhaseStatusPreSchema,
    parse: parsePhaseStatus,
  },
  "phax-plan": {
    schema: phaxPlan.PhaxPlanPreSchemaSchema,
    decode: phaxPlan.decodePhaxPlanPreSchema,
    parse: parsePhaxPlan,
  },
  "compliance-review": {
    schema: complianceReview.ComplianceReviewPreSchemaSchema,
    decode: complianceReview.decodeComplianceReviewPreSchema,
    parse: parseComplianceReview,
  },
  "plan-approvals": {
    schema: planApprovals.PlanApprovalsPreSchemaSchema,
    decode: planApprovals.decodePlanApprovalsPreSchema,
    parse: parsePlanApprovals,
  },
  "spec-approvals": {
    schema: specApprovals.SpecApprovalsPreSchemaSchema,
    decode: specApprovals.decodeSpecApprovalsPreSchema,
    parse: parseSpecApprovals,
  },
  "phase-record-manifest": {
    schema: phaseRecordManifest.PhaseRecordManifestPreSchemaSchema,
    decode: phaseRecordManifest.decodePhaseRecordManifestPreSchema,
    parse: parsePhaseRecordManifest,
  },
  "authoring-record-manifest": {
    schema: authoringRecordManifest.AuthoringRecordManifestPreSchemaSchema,
    decode: authoringRecordManifest.decodeAuthoringRecordManifestPreSchema,
    parse: parseAuthoringRecordManifest,
  },
  "gate-attribution": {
    schema: gateAttribution.GateAttributionPreSchemaSchema,
    decode: gateAttribution.decodeGateAttributionPreSchema,
    parse: parseGateAttribution,
  },
  "phase-file-reconciliation": {
    schema: phaseFileReconciliation.PhaseFileReconciliationPreSchemaSchema,
    decode: phaseFileReconciliation.decodePhaseFileReconciliationPreSchema,
    parse: parsePhaseFileReconciliation,
  },
  "spec-document": {
    schema: specDocument.SpecDocumentPreSchemaSchema,
    decode: specDocument.decodeSpecDocumentPreSchema,
    parse: parseSpecDocument,
  },
  "plan-document": {
    schema: planDocument.PlanDocumentPreSchemaSchema,
    decode: planDocument.decodePlanDocumentPreSchema,
    parse: parsePlanDocument,
  },
  "code-review-session": {
    schema: codeReviewSession.CodeReviewSessionPreSchemaSchema,
    decode: codeReviewSession.decodeCodeReviewSessionPreSchema,
    parse: parseCodeReviewSession,
  },
  publication: {
    schema: publication.PublicationPreSchemaSchema,
    decode: publication.decodePublicationPreSchema,
    parse: parsePublication,
  },
  "agent-binding": {
    schema: agentBinding.AgentBindingPreSchemaSchema,
    decode: agentBinding.decodeAgentBindingPreSchema,
    parse: parseAgentBinding,
  },
  "model-resolution": {
    schema: modelResolution.ModelResolutionPreSchemaSchema,
    decode: modelResolution.decodeModelResolutionPreSchema,
    parse: parseModelResolution,
  },
  "global-file-reconciliation": {
    schema: globalFileReconciliation.GlobalFileReconciliationPreSchemaSchema,
    decode: globalFileReconciliation.decodeGlobalFileReconciliationPreSchema,
    parse: parseGlobalFileReconciliation,
  },
  "config-snapshot": {
    schema: configSnapshot.ConfigSnapshotPreSchemaSchema,
    decode: configSnapshot.decodeConfigSnapshotPreSchema,
    parse: parseConfigSnapshot,
  },
  "security-posture": {
    schema: securityPosture.SecurityPosturePreSchemaSchema,
    decode: securityPosture.decodeSecurityPosturePreSchema,
    parse: parseSecurityPosture,
  },
  "adjust-plan-session": {
    schema: adjustPlanSession.AdjustPlanSessionPreSchemaSchema,
    decode: adjustPlanSession.decodeAdjustPlanSessionPreSchema,
    parse: parseAdjustPlanSession,
  },
  "phax-config": {
    schema: phaxConfig.PhaxConfigPreSchemaSchema,
    decode: phaxConfig.decodePhaxConfigPreSchema,
    parse: parsePhaxConfig,
  },
  "phax-user-overlay": {
    schema: phaxUserOverlay.PhaxUserOverlayPreSchemaSchema,
    decode: phaxUserOverlay.decodePhaxUserOverlayPreSchema,
    parse: parsePhaxUserOverlay,
  },
};

const MODULES = {
  registry,
  "run-status": runStatus,
  "phase-status": phaseStatus,
  "phax-plan": phaxPlan,
  "compliance-review": complianceReview,
  "plan-approvals": planApprovals,
  "spec-approvals": specApprovals,
  "phase-record-manifest": phaseRecordManifest,
  "authoring-record-manifest": authoringRecordManifest,
  "gate-attribution": gateAttribution,
  "phase-file-reconciliation": phaseFileReconciliation,
  "spec-document": specDocument,
  "plan-document": planDocument,
  "code-review-session": codeReviewSession,
  publication,
  "agent-binding": agentBinding,
  "model-resolution": modelResolution,
  "global-file-reconciliation": globalFileReconciliation,
  "config-snapshot": configSnapshot,
  "security-posture": securityPosture,
  "adjust-plan-session": adjustPlanSession,
  "phax-config": phaxConfig,
  "phax-user-overlay": phaxUserOverlay,
} satisfies { readonly [F in PreSchemaFormatId]: object };

const snapshotsDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "packages",
  "schemas",
  "snapshots",
);

/** The table entry `schemas-check --write` renders the format's pre-schema snapshot from. */
function preSchemaEntry(id: FormatId) {
  const entry = preSchemaTableEntry(id);
  if (entry === null) throw new Error(`no frozen pre-schema table entry for ${id}`);
  return entry;
}

/**
 * The excess policy the frozen decoder applies to `document`: the format's
 * one policy, or, per member, the policy of the member the document's
 * `version` names (members are versions 1, 2, … in order).
 */
function excessOf(id: FormatId, document: Readonly<Record<string, unknown>>): Excess {
  const { excess } = preSchemaEntry(id);
  if (typeof excess === "string") return excess;
  const version = document["version"];
  const policy = typeof version === "number" ? excess.members[version - 1] : undefined;
  if (policy === undefined)
    throw new Error(`${id}: no member policy for version ${String(version)}`);
  return policy;
}

function pascal(id: FormatId): string {
  return id
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

/**
 * The frozen shapes that require no key: phax 0.47's user overlay, every key optional. Its
 * document without its first key still decodes.
 */
const EVERY_KEY_OPTIONAL: ReadonlyArray<PreSchemaFormatId> = ["phax-user-overlay"];

/** The path of a decoder's first violation, joined with `.`. */
function firstViolationPath(result: Result.Result<unknown, Schema.SchemaError>): string {
  if (Result.isSuccess(result)) throw new Error("expected the frozen decoder to reject");
  const [first] = SchemaIssue.makeFormatterStandardSchemaV1()(result.failure.issue).issues;
  return first === undefined ? "" : (first.path ?? []).map(String).join(".");
}

const corpusDocuments = readCorpusDocuments(
  resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", ".."),
);

describe("the frozen pre-schema modules", () => {
  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "%s: exports exactly its schema and its Either decoder at runtime",
    (id) => {
      expect(Object.keys(MODULES[id]).toSorted()).toEqual(
        [`${pascal(id)}PreSchemaSchema`, `decode${pascal(id)}PreSchema`].toSorted(),
      );
    },
  );

  it.each(PRE_SCHEMA_FORMAT_IDS)("%s: renders the committed pre-schema snapshot", (id) => {
    const entry = preSchemaEntry(id);
    expect(entry.schema).toBe(FROZEN[id].schema);
    const { files, failures } = renderJsonSchemas([entry]);
    expect(failures).toEqual([]);
    const rendered = files.get(entry.fileName);
    expect(rendered).toBeDefined();
    const snapshot = readFileSync(join(snapshotsDir, id, "pre-schema.schema.json"), "utf8");
    // Effect 4's generator renders the snapshot's contract in its own form: the
    // equivalence judge holds the two equal over the format's corpus documents.
    const verdict = judgeEquivalence({
      released: JSON.parse(snapshot),
      generated: JSON.parse(rendered ?? "null"),
      documents: corpusDocuments.get(id) ?? [],
    });
    expect(verdict.disagreements).toEqual([]);
    expect(verdict.equivalent).toBe(true);
  });

  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "%s: the package reads its pre-schema document as pre-schema",
    (id) => {
      expect(FROZEN[id].parse(preSchemaDocuments[id])).toMatchObject({
        ok: true,
        shape: "pre-schema",
      });
    },
  );

  it.each(PRE_SCHEMA_FORMAT_IDS)("%s: the frozen decoder rejects a wrong type at its key", (id) => {
    const document = preSchemaDocuments[id];
    const [key] = Object.keys(document);
    if (key === undefined) throw new Error(`${id}: empty test document`);
    const wrong = typeof document[key] === "string" ? 42 : "wrong";
    expect(firstViolationPath(FROZEN[id].decode(withKey(document, key, wrong)))).toBe(key);
  });

  it.each(PRE_SCHEMA_FORMAT_IDS)("%s: the frozen decoder rejects a missing required key", (id) => {
    const document = preSchemaDocuments[id];
    const [key] = Object.keys(document);
    if (key === undefined) throw new Error(`${id}: empty test document`);
    const decoded = FROZEN[id].decode(withoutKey(document, key));
    if (EVERY_KEY_OPTIONAL.includes(id)) {
      expect(Result.isSuccess(decoded)).toBe(true);
      return;
    }
    expect(firstViolationPath(decoded)).toBe(key);
  });

  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "%s: the frozen decoder treats an unknown key as phax did",
    (id) => {
      const extra = withKey(preSchemaDocuments[id], "unexpectedKey", true);
      if (excessOf(id, preSchemaDocuments[id]) === "error") {
        expect(firstViolationPath(FROZEN[id].decode(extra))).toBe("unexpectedKey");
      } else {
        expect(Result.isSuccess(FROZEN[id].decode(extra))).toBe(true);
      }
    },
  );
});

describe("a frozen pre-schema module and its pre-schema snapshot", () => {
  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "%s: the snapshot treats an unknown key in each corpus document both read as the frozen decoder does",
    (id) => {
      const snapshot: unknown = JSON.parse(
        readFileSync(join(snapshotsDir, id, "pre-schema.schema.json"), "utf8"),
      );
      if (typeof snapshot !== "object" || snapshot === null) throw new Error(`${id}: no snapshot`);
      const validate = new Ajv({ strict: false }).compile(snapshot);
      const read = (document: unknown): readonly [boolean, boolean] => [
        validate(document),
        Result.isSuccess(FROZEN[id].decode(document)),
      ];
      const documents = (corpusDocuments.get(id) ?? []).filter(
        (document): document is Readonly<Record<string, unknown>> =>
          typeof document === "object" &&
          document !== null &&
          !Array.isArray(document) &&
          !("$schema" in document) &&
          read(document).every(Boolean),
      );
      expect(documents.length).toBeGreaterThan(0);
      const disagreements = documents
        .map((document) => withKey(document, "unexpectedKey", true))
        .filter((document) => new Set(read(document)).size > 1);
      expect(disagreements).toEqual([]);
    },
  );
});
