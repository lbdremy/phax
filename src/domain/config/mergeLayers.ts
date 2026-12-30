import type {
  AuthoringKindConfig,
  BeforeGateStep,
  CodeReviewConfig,
  Finish,
  PhaxConfig,
  PhaxUserOverlay,
} from "../../schemas/phaxConfig.js";

type GateProfiles = PhaxConfig["gateProfiles"];

// A `{ model?, effort? }` block (`authoring.spec|plan`), each field
// overridden independently; undefined when no layer sets either.
function mergeModelEffort(
  project: AuthoringKindConfig | undefined,
  globalUser: AuthoringKindConfig | undefined,
  localUser: AuthoringKindConfig | undefined,
): AuthoringKindConfig | undefined {
  const model = localUser?.model ?? globalUser?.model ?? project?.model;
  const effort = localUser?.effort ?? globalUser?.effort ?? project?.effort;
  if (model === undefined && effort === undefined) return undefined;
  return {
    ...(model !== undefined ? { model } : {}),
    ...(effort !== undefined ? { effort } : {}),
  };
}

// `review.code`: model, effort and the optional `enabled`, each field
// overridden independently; undefined when no layer sets any.
function mergeCodeReview(
  project: CodeReviewConfig | undefined,
  globalUser: CodeReviewConfig | undefined,
  localUser: CodeReviewConfig | undefined,
): CodeReviewConfig | undefined {
  const modelEffort = mergeModelEffort(project, globalUser, localUser);
  const enabled = localUser?.enabled ?? globalUser?.enabled ?? project?.enabled;
  if (modelEffort === undefined && enabled === undefined) return undefined;
  return { ...(enabled !== undefined ? { enabled } : {}), ...modelEffort };
}

function unionStrings(...arrays: (readonly string[] | undefined)[]): readonly string[] | undefined {
  if (arrays.every((a) => a === undefined)) return undefined;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const arr of arrays) {
    for (const item of arr ?? []) {
      if (!seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  return result;
}

export function mergeConfigLayers(input: {
  readonly project: PhaxConfig;
  readonly globalUser?: PhaxUserOverlay;
  readonly localUser?: PhaxUserOverlay;
}): PhaxConfig {
  const { project, globalUser, localUser } = input;

  if (globalUser === undefined && localUser === undefined) {
    return project;
  }

  // state.root: scalar override (lowest → highest: project < globalUser < localUser)
  const stateRoot = localUser?.state?.root ?? globalUser?.state?.root ?? project.state?.root;

  // agent: independent scalar overrides per field
  const maxFixAttempts =
    localUser?.agent?.maxFixAttempts ??
    globalUser?.agent?.maxFixAttempts ??
    project.agent?.maxFixAttempts;
  const extractPlanModel =
    localUser?.agent?.extractPlan?.model ??
    globalUser?.agent?.extractPlan?.model ??
    project.agent?.extractPlan?.model;
  const extractPlanEffort =
    localUser?.agent?.extractPlan?.effort ??
    globalUser?.agent?.extractPlan?.effort ??
    project.agent?.extractPlan?.effort;
  const hasAgent =
    maxFixAttempts !== undefined ||
    extractPlanModel !== undefined ||
    extractPlanEffort !== undefined;
  const hasExtractPlan = extractPlanModel !== undefined || extractPlanEffort !== undefined;

  // fileReconciliation: scalar override
  const fileReconciliationMode =
    localUser?.fileReconciliation?.mode ??
    globalUser?.fileReconciliation?.mode ??
    project.fileReconciliation?.mode;

  // security: scalar overrides + allowlist unions
  const securityProfile =
    localUser?.security?.profile ?? globalUser?.security?.profile ?? project.security?.profile;
  const networkProfile =
    localUser?.security?.network?.profile ??
    globalUser?.security?.network?.profile ??
    project.security?.network?.profile;
  const mcpMode =
    localUser?.security?.mcp?.mode ??
    globalUser?.security?.mcp?.mode ??
    project.security?.mcp?.mode;
  const allowRead = unionStrings(
    project.security?.filesystem?.allowRead,
    globalUser?.security?.filesystem?.allowRead,
    localUser?.security?.filesystem?.allowRead,
  );
  const allowWrite = unionStrings(
    project.security?.filesystem?.allowWrite,
    globalUser?.security?.filesystem?.allowWrite,
    localUser?.security?.filesystem?.allowWrite,
  );
  const mcpAllow = unionStrings(
    project.security?.mcp?.allow,
    globalUser?.security?.mcp?.allow,
    localUser?.security?.mcp?.allow,
  );
  const agentCommands = unionStrings(
    project.security?.agentCommands,
    globalUser?.security?.agentCommands,
    localUser?.security?.agentCommands,
  );
  const hasSecurity =
    securityProfile !== undefined ||
    networkProfile !== undefined ||
    mcpMode !== undefined ||
    allowRead !== undefined ||
    allowWrite !== undefined ||
    mcpAllow !== undefined ||
    agentCommands !== undefined;
  const hasFilesystem = allowRead !== undefined || allowWrite !== undefined;
  const hasMcp = mcpMode !== undefined || mcpAllow !== undefined;

  // gateProfiles: union by key; higher layer's value wins per key, a whole
  // profile object ({ protectedPaths, beforeGate, steps }) at a time
  const gateProfiles: GateProfiles = {
    ...project.gateProfiles,
    ...globalUser?.gateProfiles,
    ...localUser?.gateProfiles,
  };

  // publish: per-field scalar override (auto is required when publish is present)
  const hasPublish =
    project.publish !== undefined ||
    globalUser?.publish !== undefined ||
    localUser?.publish !== undefined;
  const publishAuto =
    localUser?.publish?.auto ?? globalUser?.publish?.auto ?? project.publish?.auto;
  const publishRemote =
    localUser?.publish?.remote ?? globalUser?.publish?.remote ?? project.publish?.remote;
  const publishProvider =
    localUser?.publish?.provider ?? globalUser?.publish?.provider ?? project.publish?.provider;
  const publishPushBranch =
    localUser?.publish?.pushBranch ??
    globalUser?.publish?.pushBranch ??
    project.publish?.pushBranch;
  const publishCreatePullRequest =
    localUser?.publish?.createPullRequest ??
    globalUser?.publish?.createPullRequest ??
    project.publish?.createPullRequest;
  const publishBaseBranch =
    localUser?.publish?.baseBranch ??
    globalUser?.publish?.baseBranch ??
    project.publish?.baseBranch;
  const publishTitle =
    localUser?.publish?.title ?? globalUser?.publish?.title ?? project.publish?.title;

  // brief: the highest layer that declares it wins whole, so command and push
  // always come from the same layer (both are required when brief is present)
  const brief = localUser?.brief ?? globalUser?.brief ?? project.brief;

  // planAuditor: scalar override (command is required when planAuditor is present)
  const planAuditorCommand =
    localUser?.planAuditor?.command ??
    globalUser?.planAuditor?.command ??
    project.planAuditor?.command;
  // architecture: scalar override (command is required when architecture is present)
  const architectureCommand =
    localUser?.architecture?.command ??
    globalUser?.architecture?.command ??
    project.architecture?.command;
  // acceptance: scalar override, like architecture
  const acceptanceCommand =
    localUser?.acceptance?.command ??
    globalUser?.acceptance?.command ??
    project.acceptance?.command;

  // review.compliance: per-field scalar override (enabled is required when compliance is present)
  const hasCompliance =
    project.review?.compliance !== undefined ||
    globalUser?.review?.compliance !== undefined ||
    localUser?.review?.compliance !== undefined;
  const complianceEnabled =
    localUser?.review?.compliance?.enabled ??
    globalUser?.review?.compliance?.enabled ??
    project.review?.compliance?.enabled;
  const complianceModel =
    localUser?.review?.compliance?.model ??
    globalUser?.review?.compliance?.model ??
    project.review?.compliance?.model;
  const complianceEffort =
    localUser?.review?.compliance?.effort ??
    globalUser?.review?.compliance?.effort ??
    project.review?.compliance?.effort;

  const compliance =
    hasCompliance && complianceEnabled !== undefined
      ? {
          enabled: complianceEnabled,
          ...(complianceModel !== undefined ? { model: complianceModel } : {}),
          ...(complianceEffort !== undefined ? { effort: complianceEffort } : {}),
        }
      : undefined;

  // review.code: per-field scalar override, enabled included
  const codeReview = mergeCodeReview(
    project.review?.code,
    globalUser?.review?.code,
    localUser?.review?.code,
  );

  // authoring.{spec,plan}: per-field scalar override, per kind
  const authoringSpec = mergeModelEffort(
    project.authoring?.spec,
    globalUser?.authoring?.spec,
    localUser?.authoring?.spec,
  );
  const authoringPlan = mergeModelEffort(
    project.authoring?.plan,
    globalUser?.authoring?.plan,
    localUser?.authoring?.plan,
  );

  // commands: per-field scalar override (higher layer replaces wholesale per field)
  const commandsSetup =
    localUser?.commands?.setup ?? globalUser?.commands?.setup ?? project.commands?.setup;
  const commandsCleanup =
    localUser?.commands?.cleanup ?? globalUser?.commands?.cleanup ?? project.commands?.cleanup;
  const hasCommands = commandsSetup !== undefined || commandsCleanup !== undefined;

  // workspaces: wholesale override (highest present layer wins)
  const workspaces = localUser?.workspaces ?? globalUser?.workspaces ?? project.workspaces;

  // records: project-only, never overlaid (not part of PhaxUserOverlaySchema)
  const records = project.records;

  // assignments: project-only, never overlaid (not part of PhaxUserOverlaySchema;
  // loadConfig refuses an overlay that carries it)
  const assignments = project.assignments;

  // code: project-only, never overlaid (loadConfig refuses an overlay that carries it)
  const code = project.code;

  // finishes: project-only, never overlaid (loadConfig refuses an overlay that carries it)
  const finishes: Readonly<Record<string, Finish>> | undefined = project.finishes;

  // beforeGate: project-only, never overlaid (not part of PhaxUserOverlaySchema)
  const beforeGate: readonly BeforeGateStep[] = project.beforeGate;

  // Neither `$schema` nor `version`: the merged layers are phax's value, not a file.
  return {
    name: project.name,
    ...(stateRoot !== undefined ? { state: { root: stateRoot } } : {}),
    ...(hasAgent
      ? {
          agent: {
            ...(maxFixAttempts !== undefined ? { maxFixAttempts } : {}),
            ...(hasExtractPlan
              ? {
                  extractPlan: {
                    ...(extractPlanModel !== undefined ? { model: extractPlanModel } : {}),
                    ...(extractPlanEffort !== undefined ? { effort: extractPlanEffort } : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(hasCommands
      ? {
          commands: {
            ...(commandsSetup !== undefined ? { setup: commandsSetup } : {}),
            ...(commandsCleanup !== undefined ? { cleanup: commandsCleanup } : {}),
          },
        }
      : {}),
    ...(fileReconciliationMode !== undefined
      ? { fileReconciliation: { mode: fileReconciliationMode } }
      : {}),
    ...(hasSecurity
      ? {
          security: {
            ...(securityProfile !== undefined ? { profile: securityProfile } : {}),
            ...(hasFilesystem
              ? {
                  filesystem: {
                    ...(allowRead !== undefined ? { allowRead: [...allowRead] } : {}),
                    ...(allowWrite !== undefined ? { allowWrite: [...allowWrite] } : {}),
                  },
                }
              : {}),
            ...(networkProfile !== undefined ? { network: { profile: networkProfile } } : {}),
            ...(hasMcp
              ? {
                  mcp: {
                    ...(mcpMode !== undefined ? { mode: mcpMode } : {}),
                    ...(mcpAllow !== undefined ? { allow: [...mcpAllow] } : {}),
                  },
                }
              : {}),
            ...(agentCommands !== undefined ? { agentCommands: [...agentCommands] } : {}),
          },
        }
      : {}),
    ...(hasPublish && publishAuto !== undefined
      ? {
          publish: {
            auto: publishAuto,
            ...(publishRemote !== undefined ? { remote: publishRemote } : {}),
            ...(publishProvider !== undefined ? { provider: publishProvider } : {}),
            ...(publishPushBranch !== undefined ? { pushBranch: publishPushBranch } : {}),
            ...(publishCreatePullRequest !== undefined
              ? { createPullRequest: publishCreatePullRequest }
              : {}),
            ...(publishBaseBranch !== undefined ? { baseBranch: publishBaseBranch } : {}),
            ...(publishTitle !== undefined ? { title: publishTitle } : {}),
          },
        }
      : {}),
    ...(brief !== undefined ? { brief: { command: brief.command, push: brief.push } } : {}),
    ...(planAuditorCommand !== undefined ? { planAuditor: { command: planAuditorCommand } } : {}),
    ...(architectureCommand !== undefined
      ? { architecture: { command: architectureCommand } }
      : {}),
    ...(acceptanceCommand !== undefined ? { acceptance: { command: acceptanceCommand } } : {}),
    ...(compliance !== undefined || codeReview !== undefined
      ? {
          review: {
            ...(compliance !== undefined ? { compliance } : {}),
            ...(codeReview !== undefined ? { code: codeReview } : {}),
          },
        }
      : {}),
    ...(authoringSpec !== undefined || authoringPlan !== undefined
      ? {
          authoring: {
            ...(authoringSpec !== undefined ? { spec: authoringSpec } : {}),
            ...(authoringPlan !== undefined ? { plan: authoringPlan } : {}),
          },
        }
      : {}),
    beforeGate,
    gateProfiles,
    ...(workspaces !== undefined ? { workspaces } : {}),
    ...(records !== undefined ? { records } : {}),
    ...(assignments !== undefined ? { assignments } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(finishes !== undefined ? { finishes } : {}),
  };
}
