Write the phax spec `customizable-authoring-skills`: a project shapes how phax writes its specs and plans, the way it
already shapes how phax reviews and decides. A headless spec or plan session follows the project's own doctrine when
the project has one, and the bundled skill otherwise; the format of the document stays phax's.

## Why

The operator, 2026-12-17. phax is to be presented as your own software factory: one that runs on your machine, in
your repository, for one developer, as a development tool rather than an organisation's platform. Warp's Open Factory
Spec (github.com/warpdotdev/open-factory-spec, v0.2.0, 2026-12) takes the opposite side: one shared factory definition
for a team, run in the cloud, replacing "localized agent setups on each contributor's machine". The word "software
factory" is becoming known; phax's side of it is the personal one.

A factory is yours when its stations work your way. phax lets a project change most of them already:

- **The gate**: the project's gate profiles in `phax.json`.
- **The models**: routing, `assignments` bounds, the phase models a plan names.
- **The review**: `phax review-code` follows the project's copy at `.claude/skills/phax-review/SKILL.md` when there
  is one (`src/app/reviewCode.ts`).
- **The decisions**: `phax artifact decide` follows the project's copy of `phax-decide-spec` or `phax-decide-plan`
  when there is one, and appends a `--doctrine` file after it (`src/app/resolveDoctrine.ts`).
- **The plan's advice**: a `planAuditor` in `phax.json` adds advisory findings to `phax plans lint`.

Two stations cannot be changed: writing the spec and writing the plan. `phax artifact new --headless` and
`phax artifact revise` read `phax-spec` and `phax-planning` from the bundle only
(`src/cli/definitions/artifactNew.ts`, `src/cli/definitions/artifactRevise.ts`: `defaultBundleRoot()`). They are the
stations where the work is cut up: how large a phase is, which tests come first, which model gets which phase, what
a spec asks before it settles. A project with its own habits (its test layers, its review stops, its house rules for
specs) has to write them into every brief, or accept the bundled ones.

Until this ships, the pitch cannot say "your own software factory" without claiming something phax does not do.

## The direction (the operator's, 2026-12-17)

1. **The doctrine is the project's; the format is phax's.** A plan's structure (the phase headings and anchors, the
   model and effort lines, the three file lists, the commit subsections) is the contract of the deterministic
   extraction and of `phax plans lint`; a spec's structure is the contract of its sidecar. A project changes how the
   work is cut up and what is asked, not the shape of the document. A project skill that drops the format would send
   extraction to its model fallback, or break it.
2. **The same mechanism as review and decide.** Where those look for the project's copy, authoring looks too; the
   session's authoring record says which skill was followed, the bundled one or the project's, as the review record
   does.

## What phax has today, to read first

- `src/app/resolveDoctrine.ts` and `src/domain/decide/doctrine.ts`: the project copy, the bundled fallback, and the
  `--doctrine` file appended after the skill.
- `src/app/reviewCode.ts`: how the review finds the project's `phax-review` and records which one it followed.
- `src/app/authorArtifact.ts` and `src/app/reviseArtifact.ts`: where the skill text enters the authoring prompt.
- `.claude/skills/phax-spec/SKILL.md` and `.claude/skills/phax-planning/SKILL.md`, shipped in the package and read
  through `defaultBundleRoot()`: which parts are format (the extraction and lint contract) and which are doctrine (how
  to plan outside-in, test strategy, model choice, technical arbitrations). In phax's own repository the bundle and a
  project copy are the same files.
- `phax skills install` (`src/cli/definitions/skills.ts`, `src/domain/skills/destination.ts`): it copies the bundled
  skills into an agent's skill directory, at project or user scope.
- The authoring record (`phax/records/v1`) and what it says of the session's inputs.

## What the spec must cover

- **The resolution**: where phax looks for the project's doctrine, in what order, and what it does with a file that
  cannot be read.
- **Format and doctrine**: how the bundled format reaches the session whatever the project writes, and what of the
  bundled doctrine stays when a project has its own.
- **The record**: what the authoring and revision records say of the doctrine followed (bundled, project, its hash).
- **Interactive authoring**: `phax artifact new` without `--headless` hands the session to the operator's agent, which
  loads its own installed skills; whether anything changes there.
- **Drift**: a project's copy written against one release's skill, read by a later release whose format moved.
- **The documentation**: a page on making the authoring yours, next to the review skill's; the skills' own text; the
  upgrade notes.

## Open questions

- **Replace or append?** Decide does both: a project copy replaces the skill, a `--doctrine` file is appended after
  it. For authoring, replacing the whole skill lets a project drop the format by accident. Splitting each skill into a
  fixed format part, always sent, and a doctrine part a project may replace keeps the contract whole, at the cost of
  reworking both skills.
- **An installed copy is not a customised one.** `phax skills install --scope project` writes the bundled skills into
  the repository. If the project's copy is what authoring follows, an install silently pins the project to the
  release it was installed from. The spec decides how phax tells the two apart, or whether the doctrine lives in a
  path of its own (in `phax.json`, or a file beside it) that an install never writes.
- **A flag too?** A `--doctrine` file per session, as decide has, for a one-off rule without editing the project's
  copy.
- **Lint against the project's doctrine?** `phax plans lint` checks the format; a project's doctrine could carry rules
  lint should check too (a test layer per phase, a review stop before a migration). It may belong to `planAuditor`
  instead.

## Out of scope

- Changing the format of a spec or a plan, or making it configurable.
- The marketing site and its pitch (postponed, `NEXT_STEPS.md` Later).
- Organisation-level sharing of a doctrine across repositories.
