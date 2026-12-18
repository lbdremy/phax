import type { BlockedProvider, DisabledRefusal, RoutingRefusal } from "./types.js";

function blockedLine(blocked: BlockedProvider, refusal: DisabledRefusal): string {
  if (blocked.role === "own") return `  \`${blocked.provider}\` serves it, and is disabled`;
  if (blocked.role === "fallback") {
    return `  \`${blocked.provider}\` serves its fallback \`${blocked.model} @ ${blocked.effort}\`, and is disabled`;
  }
  // Linked from the Claude anchor; a Claude request is its own anchor.
  const from = refusal.anchor ?? refusal.requested;
  return `  \`${blocked.provider}\` is linked from \`${from.model} @ ${from.effort}\`, and is disabled`;
}

/** The line that lists the catalogued Mistral ids, as preflight and the refusal both say it. */
export function cataloguedMistralLine(ids: readonly string[]): string {
  return `catalogued Mistral ids: ${ids.join(", ")}`;
}

/**
 * The lines that say why a request is refused. A request nothing enabled serves: the request, then
 * one line per disabled provider its path met (and per provider the security filter refused). An
 * uncatalogued Mistral id: the id, then the catalogued Mistral ids.
 */
export function refusalReasons(refusal: RoutingRefusal): ReadonlyArray<string> {
  if (refusal.cause === "uncatalogued") {
    return [
      `✗ \`${refusal.requested.model}\` is not in the model catalog`,
      `  ${cataloguedMistralLine(refusal.cataloguedMistralIds)}`,
    ];
  }
  const { model, effort } = refusal.requested;
  return [
    `✗ \`${model} @ ${effort}\` cannot run, because no enabled provider serves it`,
    ...refusal.blocked.map((blocked) => blockedLine(blocked, refusal)),
    ...refusal.skippedForSecurity.map(
      (skipped) => `  \`${skipped.provider}\` is skipped for security (${skipped.reason})`,
    ),
  ];
}

/**
 * The help line of a routing refusal: the providers.json setting that enables a provider.
 * `providersPath` is the providers.json of the phax home in use.
 */
export function refusalHelp(providersPath: string): string {
  return `help: enable one with \`"enabled": true\` under \`"providers"\` in \`${providersPath}\``;
}

/**
 * The lines that refuse a request: its reasons, then, when enabling a provider would serve it, the
 * help line. An uncatalogued Mistral id has no help line: no provider setting serves it.
 */
export function renderRefusal(
  refusal: RoutingRefusal,
  providersPath: string,
): ReadonlyArray<string> {
  if (refusal.cause === "uncatalogued") return refusalReasons(refusal);
  return [...refusalReasons(refusal), refusalHelp(providersPath)];
}
