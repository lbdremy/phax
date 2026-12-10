// The compile-time agreement between the run-file formats of spec
// stamped-run-files and the domain types they record. Each format module under
// src/schemas/ imports only `effect` and the modules the schemas package may
// carry, so it cannot name a domain type itself; `pnpm test:type` compiles
// these checks instead, and a drift on either side fails it.
import type { Schema } from "effect";
import type { PublicationRecord } from "../../src/domain/publish/types.js";
import type {
  ModelFamily,
  ProviderId,
  Relationship,
  RoutingResolution,
  ThinkingLevel,
} from "../../src/domain/routing/types.js";
import type { ModelResolution } from "../../src/schemas/modelResolution.js";
import type { ProviderIdSchema as RoutingProviderIdSchema } from "../../src/schemas/modelRouting.js";
import type { Publication } from "../../src/schemas/publication.js";
import type { SecurityConfig } from "../../src/schemas/securityConfig.js";
import type { SecurityPostureValue } from "../../src/schemas/securityPosture.js";

// Each assignable to the other: for two unions of literals, the same set.
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// ── publication: the record publishRun writes is the domain's PublicationRecord, both ways.

declare const publication: Publication;
declare const publicationRecord: PublicationRecord;

const publicationAsRecord: PublicationRecord = publication;
const recordAsPublication: Publication = publicationRecord;
void publicationAsRecord;
void recordAsPublication;

// ── model-resolution: the resolution resolvePhaseAgent writes is a ModelResolution, and each
// literal set the format module declares is exactly the routing domain's union.

declare const routingResolution: RoutingResolution;

const resolutionAsFile: ModelResolution = routingResolution;
void resolutionAsFile;

type AnchorRoute = Extract<ModelResolution["route"], { readonly kind: "anchor" }>;

const modelResolutionSets: [
  Equals<ModelResolution["requested"]["family"], ModelFamily>,
  Equals<ModelResolution["selected"]["family"], ModelFamily>,
  Equals<ModelResolution["requested"]["effort"], ThinkingLevel>,
  Equals<NonNullable<ModelResolution["selected"]["thinking"]>, ThinkingLevel>,
  Equals<AnchorRoute["anchor"]["effort"], ThinkingLevel>,
  Equals<ModelResolution["relationship"], Relationship>,
  Equals<AnchorRoute["toAnchor"], Relationship>,
  Equals<AnchorRoute["fromAnchor"], Relationship>,
  Equals<ModelResolution["route"]["kind"], RoutingResolution["route"]["kind"]>,
  Equals<ModelResolution["selected"]["provider"], ProviderId>,
  Equals<NonNullable<ModelResolution["skippedForSecurity"]>[number]["provider"], ProviderId>,
] = [true, true, true, true, true, true, true, true, true, true, true];
void modelResolutionSets;

// ── security-posture: the network-profile and MCP-mode sets securityPosture.ts declares are
// those securityConfig.ts decodes, and its provider ids are modelRouting.ts's.

type ConfigNetworkProfile = NonNullable<NonNullable<SecurityConfig["network"]>["profile"]>;
type ConfigMcpMode = NonNullable<NonNullable<SecurityConfig["mcp"]>["mode"]>;
type RoutingProviderId = Schema.Schema.Type<typeof RoutingProviderIdSchema>;

const securityPostureSets: [
  Equals<SecurityPostureValue["network"]["profile"], ConfigNetworkProfile>,
  Equals<SecurityPostureValue["mcp"]["mode"], ConfigMcpMode>,
  Equals<SecurityPostureValue["provider"], RoutingProviderId>,
  Equals<SecurityPostureValue["providerSkippedForSecurity"][number]["provider"], RoutingProviderId>,
] = [true, true, true, true];
void securityPostureSets;
