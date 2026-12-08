/**
 * The read-only check of the phase a resume restarts at. executePlan runs it on a resume before
 * RunResumeRequested (and before the priority a resume records), so each refusal it answers leaves
 * the run exactly as it was: no state event, no file written. In order: the acceptance commit a
 * passing phase judges, the routing of a phase entered fresh (as resolvePhaseAgent routes it), and
 * the provider's confinement answer for the session the phase starts first, asked of the Backend
 * port without spawning. Each refusal keeps the error, and so the exit code, it has when the
 * phase itself meets it. The phase's own checks still run after it: a refusal met there (a
 * provider configuration that changed in between, say) fails the run as before.
 */
import { Effect } from "effect";
import { join } from "node:path";
import {
  AcceptanceCommitMissingError,
  type RoutingRefusedError,
  routingRefusedError,
  SecurityEnforcementError,
} from "../domain/errors.js";
import { type AcceptancePair, latestAuthoredCommit } from "../domain/plan/acceptancePairs.js";
import { resolveModel } from "../domain/routing/resolve.js";
import type { ProviderId, RoutingRequest } from "../domain/routing/types.js";
import { securityFilterFor } from "../domain/security/capabilities.js";
import type { SecurityPolicy } from "../domain/security/types.js";
import { type AgentRunOptions, Backend } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ModelRouting } from "../schemas/modelRouting.js";
import type { PhaxPlanPhase } from "../schemas/phaxPlan.js";
import type { ProviderConfig } from "../schemas/providerConfig.js";
import { readPhaseCommit, readPhaseStatus } from "./phaseStatusUpdates.js";

/** The provider, model and effort a phase session runs with. */
export interface SessionAssignment {
  readonly provider: ProviderId;
  readonly model: string;
  readonly effort: string;
}

/** The routing a phase entered fresh gets, as resolvePhaseAgent performs it. */
interface RestartRoute {
  /** The phase's model and effort, as the plan names them. */
  readonly request: RoutingRequest;
  readonly routing: ModelRouting;
  readonly providerConfig: ProviderConfig;
  /** The providers.json a routing refusal names. */
  readonly providersPath: string;
  /** The policy the routing's security filter reads: the run's mode over the phase's worktree. */
  readonly policy: SecurityPolicy;
}

/** How the restarted phase is entered, and the session it starts first. */
export type RestartEntry =
  /**
   * Entered fresh: routed now. `sessionFor` builds the options of its first session once routed;
   * null for an interactive phase, whose first turn's failures stop it and never fail the run.
   */
  | {
      readonly kind: "routed";
      readonly route: RestartRoute;
      readonly sessionFor: ((assignment: SessionAssignment) => AgentRunOptions) | null;
    }
  /** Re-entered: its session resumes with the assignment its binding locked, never re-routed. */
  | { readonly kind: "bound"; readonly session: AgentRunOptions }
  /** Re-entered at a step that starts no agent session this check confines. */
  | { readonly kind: "none" };

/** What the check reads of the plan's phases: their order, ids and acceptance pairs. */
type PlanPhase = Pick<PhaxPlanPhase, "id" | "acceptance">;

export interface RestartCheckInput {
  readonly runPath: string;
  readonly shortName: string;
  readonly phases: ReadonlyArray<PlanPhase>;
  /** The pair whose acceptance commit the restarted phase judges; null when it judges none. */
  readonly acceptancePair: AcceptancePair | null;
  readonly entry: RestartEntry;
}

/** What the restart check refuses a resume with. */
export type RestartRefusal =
  | FsError
  | AcceptanceCommitMissingError
  | RoutingRefusedError
  | SecurityEnforcementError;

/**
 * The commit a passing phase judges, from status.json facts only: the latest commit of the pair
 * that passed `authored` (a closed stop's that ran the step, or else the acceptance phase's own).
 * An acceptance phase that noted no commit was skipped for producing no changes, so there is
 * nothing to pass, and no resume can change that.
 */
export function acceptanceCommitOf(args: {
  readonly runPath: string;
  readonly shortName: string;
  readonly phases: ReadonlyArray<PlanPhase>;
  readonly pair: AcceptancePair;
}): Effect.Effect<string, FsError | AcceptanceCommitMissingError, FileSystem> {
  const { runPath, shortName, phases, pair } = args;
  return Effect.gen(function* () {
    const from = phases.findIndex((p) => p.id === pair.acceptancePhase);
    const to = phases.findIndex((p) => p.id === pair.passingPhase);
    // A phase of the pair a reset archived, or one not entered, has no status.
    const statuses = yield* Effect.forEach(phases.slice(from, to), (p) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem;
        const folder = join(runPath, p.id);
        if (!(yield* fs.exists(join(folder, "status.json")))) return [];
        return [yield* readPhaseStatus(folder)];
      }),
    );
    // Read through readPhaseCommit, which refuses a noted hash that is not a full name.
    const noted = yield* readPhaseCommit(join(runPath, pair.acceptancePhase));
    const latest = latestAuthoredCommit(pair, phases, statuses.flat());
    if (noted.commit !== null && latest !== null) return latest;
    return yield* Effect.fail(
      new AcceptanceCommitMissingError({
        message: [
          `Cannot run passing phase "${pair.passingPhase}" of run "${shortName}": its acceptance phase "${pair.acceptancePhase}" is ${noted.state} and noted no commit, so there are no acceptance tests to pass.`,
          `No resume gives a skipped acceptance phase a commit: archive the run (phax archive ${shortName} --force) and run a corrected plan whose acceptance phase writes its acceptance tests.`,
        ].join("\n"),
        acceptancePhase: pair.acceptancePhase,
        passingPhase: pair.passingPhase,
      }),
    );
  });
}

/** The session a routed entry starts first, or the routing refusal. */
function routedSession(
  route: RestartRoute,
  sessionFor: ((assignment: SessionAssignment) => AgentRunOptions) | null,
): Effect.Effect<AgentRunOptions | null, RoutingRefusedError> {
  const outcome = resolveModel(
    route.request,
    route.routing,
    route.providerConfig,
    securityFilterFor(route.policy),
  );
  if (outcome.kind === "refused") {
    return Effect.fail(routingRefusedError(outcome.refusal, route.providersPath));
  }
  const { selected } = outcome.resolution;
  return Effect.succeed(
    sessionFor === null
      ? null
      : sessionFor({
          provider: selected.provider,
          model: selected.concreteModel,
          effort: selected.thinking ?? route.request.effort,
        }),
  );
}

/** Check the phase a resume restarts at, writing nothing; see the module comment. */
export function checkRestart(
  input: RestartCheckInput,
): Effect.Effect<void, RestartRefusal, FileSystem | Backend> {
  return Effect.gen(function* () {
    if (input.acceptancePair !== null) {
      yield* acceptanceCommitOf({
        runPath: input.runPath,
        shortName: input.shortName,
        phases: input.phases,
        pair: input.acceptancePair,
      });
    }
    const { entry } = input;
    const session =
      entry.kind === "routed"
        ? yield* routedSession(entry.route, entry.sessionFor)
        : entry.kind === "bound"
          ? entry.session
          : null;
    if (session !== null) {
      const backend = yield* Backend;
      const refusal = yield* backend.confinementRefusal(session);
      if (refusal !== null) {
        yield* Effect.fail(
          new SecurityEnforcementError({
            message: refusal,
            provider: session.provider,
            mode: session.security.mode,
          }),
        );
      }
    }
  });
}
