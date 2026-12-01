// executePlan runs a plan the shared run preflight set cleared, and no other: a plan, its routing
// and its provider config handed in raw are refused by the types, and so is an object shaped like
// a cleared plan; the value runPreflights answered is taken.
import { Effect } from "effect";
import { executePlan, type ExecutePlanOptions } from "../../src/app/executePlan.js";
import { runPreflights, type RunPreflightInput } from "../../src/app/runPreflight.js";
import type { PlanSections } from "../../src/domain/plan/sections.js";
import type { ModelRouting } from "../../src/schemas/modelRouting.js";
import type { GateStep } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";

declare const input: RunPreflightInput;
declare const rest: Omit<ExecutePlanOptions, "cleared">;
declare const plan: PhaxPlan;
declare const routing: ModelRouting;
declare const providerConfig: ProviderConfig;
declare const gateSteps: readonly GateStep[];
declare const planSections: PlanSections;

const raw = { ...rest, plan, planMd: "", routing, providerConfig, startIndex: 0 };
// @ts-expect-error a raw plan, routing and provider config are not a cleared plan
executePlan(raw);

const shaped = {
  ...rest,
  cleared: {
    plan,
    planMd: "",
    planPath: "plan.md",
    startIndex: 0,
    gateProfileId: "standard",
    workspaceId: undefined,
    gateSteps,
    planSections,
    routing,
    providerConfig,
  },
};
// @ts-expect-error an object shaped like a cleared plan is not one: only runPreflights mints it
executePlan(shaped);

export const cleared = Effect.gen(function* () {
  const clearedPlan = yield* runPreflights(input);
  return yield* executePlan({ ...rest, cleared: clearedPlan });
});
