import type { BlockedProvider, RoutingRefusal } from "./types.js";

function blockedLine(blocked: BlockedProvider, refusal: RoutingRefusal): string {
  if (blocked.role === "own") return `  \`${blocked.provider}\` serves it, and is disabled`;
  if (blocked.role === "fallback") {
    return `  \`${blocked.provider}\` serves its fallback \`${blocked.model} @ ${blocked.effort}\`, and is disabled`;
  }
  // Linked from the Claude anchor; a Claude request is its own anchor.
  const from = refusal.anchor ?? refusal.requested;
  return `  \`${blocked.provider}\` is linked from \`${from.model} @ ${from.effort}\`, and is disabled`;
}

/**
 * The lines that refuse a request nothing enabled serves: the request, one line per disabled
 * provider its path met (and per provider the security filter refused), and the providers.json
 * setting that enables one. `providersPath` is the providers.json of the phax home in use.
 */
export function renderRefusal(
  refusal: RoutingRefusal,
  providersPath: string,
): ReadonlyArray<string> {
  const { model, effort } = refusal.requested;
  return [
    `✗ \`${model} @ ${effort}\` cannot run, because no enabled provider serves it`,
    ...refusal.blocked.map((blocked) => blockedLine(blocked, refusal)),
    ...refusal.skippedForSecurity.map(
      (skipped) => `  \`${skipped.provider}\` is skipped for security (${skipped.reason})`,
    ),
    `help: enable one with \`"enabled": true\` under \`"providers"\` in \`${providersPath}\``,
  ];
}
