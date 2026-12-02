import { Schema } from "effect";

// Self-contained: it imports only effect, because the schemas package renders
// the record manifests that carry it, and src/schemas/modelRouting.ts is
// outside the package's closure.

/**
 * How a step of a route relates the model asked for to the model reached: the
 * routing table's relation literals, inline.
 */
const RouteRelationshipSchema = Schema.Literals([
  "exact",
  "equivalent",
  "upgrade",
  "fallback",
  "downgrade",
  "no_equivalent",
]);

/** A model at one effort: what was asked for, or the Claude anchor a spoke went through. */
const ModelAtEffortSchema = Schema.Struct({
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

/**
 * How the session's provider and model were reached. `direct`: the selected
 * provider served the request itself, natively or through the hub → spoke
 * edge of a Claude request. `anchor`: the request's own provider was disabled,
 * so it went through the spoke's Claude anchor; `toAnchor` is the requested
 * spoke → anchor relation, stated from the spoke's side, and `fromAnchor` the
 * anchor → selected relation (`exact` when claude-code ran the anchor itself).
 */
const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: ModelAtEffortSchema,
    toAnchor: RouteRelationshipSchema,
    fromAnchor: RouteRelationshipSchema,
  }),
]);

/** The provider, concrete model and effort the session ran: where the route ended. */
const SelectedSchema = Schema.Struct({
  provider: Schema.Literals(["claude-code", "codex-cli", "mistral-vibe"]),
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

/**
 * The routing a recorded session ran on: the model and effort asked for, the
 * route taken, the provider, model and effort it selected, and
 * `relationship`, the composition of the route's steps (requested → selected).
 */
export const RoutingRecordSchema = Schema.Struct({
  requested: ModelAtEffortSchema,
  route: RouteSchema,
  selected: SelectedSchema,
  relationship: RouteRelationshipSchema,
});

export type RoutingRecord = Schema.Schema.Type<typeof RoutingRecordSchema>;

type RouteRelationship = Schema.Schema.Type<typeof RouteRelationshipSchema>;

/**
 * The routing record of a resolution, read structurally so this module needs
 * nothing of the routing domain: the requested model and effort, the route,
 * the selection and the composed relationship. The selected effort is the
 * selection's thinking level, else the requested effort, as the session runs
 * it. Nothing else of the resolution is recorded.
 */
export function routingRecordOf(resolution: {
  readonly requested: { readonly model: string; readonly effort: string };
  readonly selected: {
    readonly provider: Schema.Schema.Type<typeof SelectedSchema>["provider"];
    readonly concreteModel: string;
    readonly thinking?: string;
  };
  readonly route:
    | { readonly kind: "direct" }
    | {
        readonly kind: "anchor";
        readonly anchor: { readonly model: string; readonly effort: string };
        readonly toAnchor: RouteRelationship;
        readonly fromAnchor: RouteRelationship;
      };
  readonly relationship: RouteRelationship;
}): RoutingRecord {
  const { requested, selected, route, relationship } = resolution;
  return {
    requested: { model: requested.model, effort: requested.effort },
    route:
      route.kind === "direct"
        ? { kind: "direct" }
        : {
            kind: "anchor",
            anchor: { model: route.anchor.model, effort: route.anchor.effort },
            toAnchor: route.toAnchor,
            fromAnchor: route.fromAnchor,
          },
    selected: {
      provider: selected.provider,
      model: selected.concreteModel,
      effort: selected.thinking ?? requested.effort,
    },
    relationship,
  };
}
