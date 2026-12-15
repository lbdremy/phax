// `phax artifact` as the runner holds it, whole: every command of the group in today's order, the
// nested `new` group with `spec` and `plan`, and the retired `archive`, refused with the sentence
// that names its replacement. The commands that run a session are built with the real adapters.
import { defineGroup } from "../commandLibrary/contract/index.js";
import { makeArtifactDecideCommand } from "./artifactDecide.js";
import {
  artifactMigrateApprovalsCommand,
  artifactMigrateDocumentsCommand,
} from "./artifactMigrations.js";
import { makeArtifactNewPlanCommand, makeArtifactNewSpecCommand } from "./artifactNew.js";
import { makeArtifactReviseCommand } from "./artifactRevise.js";
import { artifactSchemaCommand } from "./artifactSchema.js";
import { artifactStatusCommand } from "./artifactStatus.js";
import {
  artifactAbandonCommand,
  artifactApproveCommand,
  artifactCompleteCommand,
  artifactReopenCommand,
  artifactStaleCommand,
} from "./artifactTransitions.js";

/** The sentence `phax artifact archive` is refused with: the verb is retired. */
export const ARCHIVE_RETIRED =
  'unknown transition "archive" — the completion transition is: phax artifact complete <path>';

export const artifactGroup = defineGroup({
  name: "artifact",
  summary: "Inspect and transition the lifecycle status of a spec or plan",
  help: "phax artifact groups the commands that inspect and transition the lifecycle status of a spec under docs/specs/ or a plan under docs/plans/. A spec is Draft, Approved, Abandoned or Completed, and a plan can also be Stale. Abandoned and Completed are terminal, so a transition to either moves the file into the artifact's archive/ subdirectory.\n\nA headless-authored artifact has a JSON document sidecar, the <name>.json beside the .md, which travels with it. Every transition writes the sidecar too, and a terminal transition moves it into archive/ with the .md. An illegal transition refuses with exit code 12, and so does a validation failure, such as a missing frontmatter block, an unknown status or a status that disagrees with the file's location.",
  examples: ["phax artifact status docs/plans/2607101056-typescript-7-migration-plan.md"],
  retired: { archive: ARCHIVE_RETIRED },
  commands: [
    artifactStatusCommand,
    artifactApproveCommand,
    artifactStaleCommand,
    artifactAbandonCommand,
    artifactCompleteCommand,
    artifactReopenCommand,
    makeArtifactDecideCommand(),
    makeArtifactReviseCommand(),
    defineGroup({
      name: "new",
      summary: "Create a Draft spec or plan named from the current UTC minute",
      help: "phax artifact new groups the commands that create a Draft spec or plan named from the current UTC minute. A spec is named <YYMMDDHHMM>-<slug>.md and a plan <YYMMDDHHMM>-<slug>-plan.md. The instant is captured when the command runs, so it is never chosen or backdated.\n\nThe command refuses with exit code 12 before it writes anything when the slug is bad or the target name exists. A plan is also refused when its --spec is missing or not a spec, when --spec comes without exactly one of --last and --not-last, or when either of those flags comes without --spec.",
      examples: ["phax artifact new spec plan-prune"],
      commands: [makeArtifactNewSpecCommand(), makeArtifactNewPlanCommand()],
    }),
    artifactSchemaCommand,
    artifactMigrateApprovalsCommand,
    artifactMigrateDocumentsCommand,
  ],
});
