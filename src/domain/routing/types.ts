export type ProviderId = "claude-code" | "mistral-vibe" | "codex-cli";

export type ModelFamily =
  | "claude-haiku"
  | "claude-sonnet"
  | "claude-opus"
  | "claude-fable"
  | "mistral-flash"
  | "mistral-nano"
  | "mistral-large"
  | "mistral-medium"
  | "openai-gpt";

export type ThinkingLevel =
  | "none"
  | "off"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "ultracode"
  | "ultra";

export type Relationship =
  | "exact"
  | "equivalent"
  | "upgrade"
  | "fallback"
  | "downgrade"
  | "no_equivalent";

export interface RoutingRequest {
  readonly model: string;
  readonly effort: ThinkingLevel;
}

/** A Claude entry at one effort: the anchor a spoke's edge points to. */
interface RoutingAnchor {
  readonly model: string;
  readonly effort: ThinkingLevel;
}

/**
 * How a resolution reached its selection. `direct`: the selected provider serves the request
 * itself, natively or through the hub → spoke edge of a Claude request. `anchor`: the request's
 * own provider is disabled, so it went through the spoke's Claude anchor; `toAnchor` is the
 * requested spoke → anchor relation, stated from the spoke's side, and `fromAnchor` the anchor →
 * selected relation (`exact` when claude-code runs the anchor itself, else the hub → spoke edge's
 * relation).
 */
export type RoutingRoute =
  | { readonly kind: "direct" }
  | {
      readonly kind: "anchor";
      readonly anchor: RoutingAnchor;
      readonly toAnchor: Relationship;
      readonly fromAnchor: Relationship;
    };

export interface RoutingResolution {
  readonly requested: {
    readonly model: string;
    readonly family: ModelFamily;
    readonly effort: ThinkingLevel;
  };
  readonly selected: {
    readonly provider: ProviderId;
    readonly family: ModelFamily;
    readonly thinking?: ThinkingLevel;
    readonly concreteModel: string;
  };
  /** The composition of the route's steps. */
  readonly relationship: Relationship;
  readonly route: RoutingRoute;
  readonly reason: string;
  readonly skippedForSecurity?: ReadonlyArray<{
    readonly provider: ProviderId;
    readonly reason: string;
  }>;
}

/**
 * A disabled provider a refused request's path met, and what it would have run there. `own`: it
 * serves the request itself. `fallback`: claude-code on the spoke's Claude anchor. `linked`: a
 * spoke provider linked from the anchor (for a Claude request, from the requested entry).
 */
export interface BlockedProvider {
  readonly role: "own" | "fallback" | "linked";
  readonly provider: ProviderId;
  readonly model: string;
  readonly effort: ThinkingLevel;
}

/**
 * A refused request. `disabled`: no enabled provider serves it. `uncatalogued`: it names a Mistral
 * id the catalog does not hold, so no family is resolved for it.
 */
export type RoutingRefusal = DisabledRefusal | UncataloguedRefusal;

/** A request no enabled provider serves: what was asked and every disabled provider on its path. */
export interface DisabledRefusal {
  readonly cause: "disabled";
  readonly requested: {
    readonly model: string;
    readonly family: ModelFamily;
    readonly effort: ThinkingLevel;
  };
  /** The Claude anchor a spoke request went through; null for a Claude request or no edge. */
  readonly anchor: RoutingAnchor | null;
  readonly blocked: ReadonlyArray<BlockedProvider>;
  /** Enabled providers on the path the security filter refused, with why. */
  readonly skippedForSecurity: ReadonlyArray<{
    readonly provider: ProviderId;
    readonly reason: string;
  }>;
}

/**
 * A request naming an id that contains `mistral` and is not in the catalog. It carries no family:
 * none is guessed for it, and nothing records one.
 */
interface UncataloguedRefusal {
  readonly cause: "uncatalogued";
  readonly requested: {
    readonly model: string;
    readonly effort: ThinkingLevel;
  };
  /** Every catalog id containing `mistral`, of any status, in catalog order. */
  readonly cataloguedMistralIds: readonly string[];
}

/** What `resolveModel` answers: a resolution with its route, or the refusal to run. */
export type RoutingOutcome =
  | { readonly kind: "resolved"; readonly resolution: RoutingResolution }
  | { readonly kind: "refused"; readonly refusal: RoutingRefusal };

export type SecurityFilter = (provider: ProviderId) => {
  readonly allowed: boolean;
  readonly reason?: string;
};
