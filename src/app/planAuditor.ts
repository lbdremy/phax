import { Effect, Result } from "effect";
import type { PlanAuditorConfig } from "../schemas/phaxConfig.js";
import type { PlanAuditRequest } from "../domain/plan/projection.js";
import { PlanAuditorError } from "../domain/errors.js";
import { Shell } from "../ports/shell.js";
import { describeReportError, readPlanAuditReport, withSchemaUrl } from "../schemas/persisted.js";
import type { PlanAuditAnswer } from "../schemas/planAudit.js";
import { runProviderQuery } from "./providerQuery.js";

/**
 * `phax plans lint` is documented as a fast, read-only check, so the auditor is
 * capped: a wedged provider becomes an advisory warning like any other failure
 * instead of hanging the lint. Auditing a projection is mechanical work, so the
 * cap is generous rather than tight.
 */
const PLAN_AUDITOR_TIMEOUT_MS = 30_000;

/**
 * Asks the plan auditor once: the `plan-audit-request` on its stdin, its answer
 * read as a `plan-audit-report` by its own `$schema`. A process failure keeps
 * its message; an answer the bridge refuses (no `$schema`, another format, a
 * newer or an older stamp, a body off the shape) is a `PlanAuditorError` whose
 * message is the reason, naming the URL phax reads. On success the report is
 * returned without its `$schema`.
 */
export function queryPlanAuditor(
  config: PlanAuditorConfig,
  request: PlanAuditRequest,
  cwd: string,
): Effect.Effect<Result.Result<PlanAuditAnswer, PlanAuditorError>, never, Shell> {
  return Effect.gen(function* () {
    const ran = yield* runProviderQuery(
      "Plan auditor",
      config.command,
      cwd,
      withSchemaUrl("plan-audit-request", request),
      (raw: unknown) => Result.succeed(raw),
      (failure) => new PlanAuditorError(failure),
      { timeoutMs: PLAN_AUDITOR_TIMEOUT_MS },
    );
    if (Result.isFailure(ran)) return Result.fail(ran.failure);
    const report = readPlanAuditReport(ran.success);
    if (Result.isFailure(report)) {
      return Result.fail(new PlanAuditorError({ message: describeReportError(report.failure) }));
    }
    const { findings } = report.success;
    return Result.succeed({ findings });
  });
}
