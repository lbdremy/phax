# Announcing phax 1.0 — let an AI agent do the work, on your terms

*A deterministic CLI that drives a coding agent through isolated, gated, reviewable phases.*

---

## The problem I kept hitting

Coding agents got genuinely good. Point one at a real change and it will often do it. The
trouble is everything *around* the work:

- It does the whole thing in one breathless run. You get a 40-file diff and a pat on the
  back, and now it's *your* job to figure out whether any of it is right.
- It's non-deterministic. When you run the same prompt twice, you get two different shapes
  of change, so there's nothing to anchor a review to.
- If it goes sideways halfway through, it has already touched your working tree. Untangling
  a half-finished agent run by hand is its own little nightmare.
- You end up babysitting it. You watch the terminal, ready to press Ctrl-C, and that defeats
  the point of handing off the work in the first place.

I didn't want a smarter autocomplete or a chattier pair-programmer. I wanted the agent to
do a large piece of work *while I wasn't watching*, and then hand me something I could
actually review. I wanted it in pieces, with a clear before and after, on an isolated branch
that never touched my working directory until I said so.

That's phax.

Plenty of tools now run agents in isolated worktrees and route across providers, so that
part isn't new. What I cared about is the principle underneath it: **put determinism
wherever it can go, and box the agent, which is the probabilistic part, into the one place
where it's actually needed.** Everything around the model is a machine you can reason about.
The model is a guest inside that machine, not the thing in charge.

## The core idea: the phase

phax breaks a change into **phases**. A phase is the unit of everything. It is one focused
chunk of work, with its own objective, its own list of files it's allowed to touch, its own
verification step and its own commit. You describe the phases up front in a plan, and phax
executes them one at a time.

Each phase runs in **its own Git worktree on its own branch**. Phase 1 branches off your
run's base commit, phase 2 branches off phase 1, and so on. Your actual working directory
is never touched. The agent works in `~/.phax/worktrees/<run>/phase-NN/`, completely out of
your way, and the worktrees stick around so that you can open any of them and look.

That one decision is what makes everything that follows possible: *the phase is the unit,
and every phase is isolated*.

## What I refused to compromise on

### 1. Control and determinism

Under the hood, phax is an explicit **state machine**. Every signal is a typed event, whether
it's a gate that passed, a rate limit that was hit, the agent finishing, or you asking to
archive. A pure reducer decides what happens, and there is exactly one writer to the run's
status files. Nothing "just happens", because every state change is a transition you could
point at.

The visible payoff is **gates**. After the agent finishes a phase, phax runs the phase's
verification commands. Those are your typecheck, your tests, your linter, or whatever you
put in a *gate profile*. A profile isn't a dial between "fast" and "full". It's a list of
**attributed steps**, and each step says what *surface* it verifies and *when* it fires:

```json
"gateProfiles": {
  "standard": [
    { "command": "pnpm typecheck", "surface": "local",      "firing": "every-phase" },
    { "command": "pnpm test",      "surface": "local",      "firing": "every-phase" },
    { "command": "pnpm audit:architecture",
                                   "surface": "structural", "firing": "every-phase",
                                   "output": "gate-report" },
    { "command": "pnpm build",     "surface": "product",    "firing": "terminal" }
  ]
}
```

Cheap checks run at every phase, and the expensive build runs once, at the end. Every step's
outcome is recorded per phase. So a green gate says *which surfaces were verified*, whether
local, structural or product, and not just "it passed". That attribution travels with the
run. The final report names the run's verified surfaces, and so does the record that each
phase leaves behind, which is described below. So months later, you can ask whether the
architecture check ever ran on a given commit.

If a gate fails, phax doesn't shrug and move on. It resumes the *same agent session*, which
has all the context of what it just did. It tells that session to fix the failure, and then
it runs the gate again. A phase only advances when its gate is green. When a phase produces
no changes, it stops the run with a clear exit code, instead of committing nothing and
pretending.

A step that declares `"output": "gate-report"` feeds the fix loop a **gate report**, which is
something better than a raw log. Each of its findings carries a rule, a location, a message
and, when the check has one, a guide file to read. So the agent is told *which* rule broke,
where it broke and which file explains the fix, instead of parsing stdout by eye. Any finding
fails the step. The report can also leave review notes, which never reach the agent. They go
to the person reviewing the run, in the review handoff and the PR body. And when a step
cannot run its checks, it says so with a refusal and a remedy, which go to the operator. The
phase then stops without spending a fix attempt. phax doesn't schedule findings. The step
knows what it checks, and it reports only what fails now.

The same principle reaches back to the plan itself. A **deterministic parser** is what first
turns `plan.md` into the structured form that drives a run. A well-formed plan extracts
instantly and identically, with no model in the loop. Only a plan that the parser can't read
falls back to the LLM, and that fallback is recorded as a warning, not hidden. Extractions
are content-addressed and cached, so the same plan text never gets extracted twice. And
before any of that, **`phax plans lint`** tells you whether a plan is fit to run at all. It
is read-only and model-free, and it works in one pass:

- It reports every structural defect, not just the first.
- It walks the planned-file lists in phase order against the working tree.
- It checks the required commands against the allowlist.
- It checks every phase's model and effort against the catalog.

Less of the pipeline is probabilistic than it was, and that's the direction.

### 2. Human review at the center

phax is not trying to remove you from the loop. It's trying to give you a *good seat* in it.

- Every phase is a **reviewable unit**, with one branch, one commit and one objective. You
  review a change the way it was actually built, not as one undifferentiated blob.
- After each phase, the agent writes a **handoff** (`phase-handoff.md`) that says what it
  did and what the next phase should know. The next phase's prompt is built from it, so
  context flows forward deliberately instead of by accident.
- phax **reconciles** the files the agent actually touched against the files the plan said
  it would touch. There's more on this below, because it's one of my favorite parts.
- Every phase leaves a **record**, which is versioned in Git and not just kept in a folder
  on your laptop. It holds the prompt, the diff, the gate logs, the handoff and the
  transcript. Months later, `phax records explain <sha>` tells you *why* a commit exists.
  There's more on this below too.
- The **final phase stays open**. When the run finishes, phax doesn't slam the door. It
  leaves the last phase's session and worktree live, writes a `review-handoff.md` that
  points at the branch to review, and waits. You drop in with `phax enter`, `phax shell` or
  `phax open`, and pick up exactly where the agent left off.
- The review itself is **two pre-built passes that you run on demand**, not a blank prompt
  that you have to compose.

  `phax review-compliance` spawns an *independent* reviewer that judges only one thing,
  which is plan-vs-execution conformance. It emits a verdict per phase and for the run as a
  whole: `conformant`, `conformant-with-deviations` or `divergent`. It mutates nothing, and
  just tells you whether the agent did what the plan said. You can run it by hand, or set
  `review.compliance.enabled` and let it run as a step of the run itself, as described below.

  Then `phax review-code` drops you into a *pre-prompted, resumable* agent session in the
  final worktree. That session is already primed with the reconciliation and any compliance
  findings. So the code review starts from context instead of from "so, what changed?", and
  you investigate, argue and apply fixes right there.

Nothing is destroyed along the way. `phax archive` is the only command that touches the
worktrees, and even it *moves* them aside rather than deleting them. Every phase's working
state is preserved for as long as you want to look at it.

### 3. Provider independence

I didn't want phax welded to a single vendor. Phase execution can run through **Claude Code,
Mistral Vibe or OpenAI Codex**, chosen by a routing layer that you control.

I tried the obvious design first, and threw it out. That design was an invented scale of
capability tiers that each provider maps onto. A made-up ladder is one more thing to
maintain, and it hides the real question. What shipped instead has two parts. The plan names
**real, versioned models** from a **catalog** that phax keeps current, such as `claude-opus-5`
at `high`. When a *different* provider family ends up running that request, a small
**equivalence table** translates it. The table is a star with Claude at the hub. Each edge
carries only a capability relation (`equivalent`, `upgrade` or `downgrade`), and the one
policy knob is `allowDowngrade`. At run start, a **preflight** checks that every phase is
actually runnable on what you have installed. If a phase is not, the preflight refuses with
the valid alternatives. So the plan can be corrected *before* anything runs, not halfway
through phase 4.

```bash
phax agent models                         # the catalog, equivalence table, provider priority
phax agent resolve --model claude-opus-5 --effort high
phax run --provider-priority codex-cli,claude-code   # override for one run
```

Claude Code is the default and the terminal fallback. If your preferred provider is
unavailable, or can't satisfy the security posture you asked for, phax falls back to Claude
rather than failing. On a clean install the other two ship disabled, so phax behaves exactly
like a Claude-only tool until you opt in. The applied routing is recorded per phase,
including any fallback or downgrade, so you always know what actually ran.

### 4. The right model for each task

A phase is also the unit of *model selection*. Each phase in the plan declares the model and
effort level it needs. That matters because "which model, at what thinking budget, for this
specific task" is a genuinely hard call for a human to make on the fly, change after change.
Breaking the work into phases makes that call explicit and per-task. A heavy refactor phase
can ask for a frontier model at high effort, while a mechanical rename phase can run on
something cheap and fast. So you don't pay frontier prices, in tokens, in money or in
energy, for work that doesn't need it.

Let me be honest about where I actually am with this, because I don't want to oversell it.
The one setup I've tested hard and trust is **a frontier model (Opus) for the planning
itself**. Planning is the step where precision pays for itself, because getting the phase
breakdown and the per-phase file lists right determines everything downstream. The plan it
produces then carries the model and effort recommendations that route each *execution*
phase. The machinery is provider-independent and per-phase, but the proven recipe today is
"spend on the plan, economize on the execution." That's an economy on every axis that
matters to me.

## What a run actually looks like

```bash
phax init                            # once: scaffold a minimal phax.json
phax skills install --target claude  # once: teach your agent the plan format
```

Now write the plan, except that you don't write it by hand. You hand your agent a spec and
the planning skill, and let it draft `plan.md` for you. The spec doesn't have to be
hand-written either. A sibling `phax-spec` skill drafts it in the shape that the planning
skill expects, with EARS requirements, testable acceptance criteria and a consumption
surface. So the chain is spec, then plan, then run, and each step consumes the last. In
Claude Code, the planning prompt is one line:

```text
Plan the spec @docs/specs/2606171452-remove-network-controls.md using @phax-planning
```

This is the planning step, and I run it on **Claude Opus** because it's where precision pays
off, as above. The `@phax-planning` skill hands the agent the exact contract, so what comes
out is a `plan.md` that phax can actually consume. The contract asks for one section per
phase, with an objective, instructions, the files that the phase may create or edit, a
gate-profile step and the commit message.

Then comes the part that matters most: you **review the plan, and argue with it.** This is a
normal back-and-forth with the agent, such as *why is this its own phase? these two should
merge; that file doesn't belong in phase 2; add a gate here.* You shape the plan until you
actually believe in it. It's the cheapest possible place to catch a bad idea. Fixing a phase
boundary in `plan.md` costs a sentence, while catching it after the agent has written the
code costs a re-run. By the time you hand the plan to phax, you've already reviewed the
*intent*. phax then holds the execution to it, phase by phase, and the post-run
reconciliation shows you where reality drifted from the plan you signed off on.

When you believe in it, you say so, explicitly:

```bash
phax plans lint docs/plans/2609080902-plan-lint-plan.md        # fit to run? no model, no side effects
phax artifact approve docs/plans/2609080902-plan-lint-plan.md
phax run --plan docs/plans/2609080902-plan-lint-plan.md        # extracts, runs every phase, leaves a run to review
```

That approval isn't ceremony. Specs and plans carry a **lifecycle status** in their YAML
frontmatter, which is one of `Draft`, `Approved`, `Stale`, `Abandoned` and `Completed`.
`phax run` **refuses to start from anything but an `Approved` plan**. A plan declares which
spec it derives from, or it explicitly declares none, and approving it is chain-gated. The
source spec must be `Approved` too, and it must *still* be the text that someone approved,
not edited since. Every transition is a path-scoped commit, so the history of *what you
signed off on, and when* is in Git, next to the code. The "review the intent first" step
above used to be a habit, and now it's enforced.

The approval also records **what it was given against**. For a plan, that is the spec's
content, the plan's content and a baseline commit. For a spec, it is the spec's own content
and a baseline. Re-approving is legal and simply re-records. That's the honest gesture after
an in-place revision, instead of editing a date by hand. That record is what lets phax notice
when the ground shifts under a plan, which matters once you have more than one plan in
flight, as described below.

The files themselves are named by phax, not by you. `phax artifact new spec <slug>` and
`phax artifact new plan <slug> --spec <path>` stamp a `YYMMDDHHMM-` prefix from the clock.
So two artifacts never fight over a counter, and a directory listing *is* the authoring
order.

That's the whole happy path. In normal use, `lint`, `approve` and then `run` are the
commands you reach for.

The one other command you *will* use on any sizable run is **`phax resume`**. Long runs hit
usage limits. You're halfway through phase 4 of 7, and the provider cuts you off. phax
doesn't lose the work, because every phase that already passed is committed on its own
branch, and the run simply stops at a resumable point. Whenever you come back, minutes or
hours later, `phax resume <run> --yes` picks up from the next pending phase. It never re-runs
a phase that already committed. The same holds for any clean mid-run stop, where resume
continues the run rather than restarting it.

Everything else is there when you want it, not on the critical path. `phax ls`, `phax enter`,
`phax publish-pr` and `phax archive` list, step into, ship or shelve a run. A run that stopped
short, whether it failed, was interrupted or was rate-limited, can be shelved too with an
explicit `--force`, so a registry never fills up with attempts you gave up on.
`phax review-compliance` and `phax review-code` are the two review passes from above, run on
demand. And `phax plans status`, `phax plans overlap` and `phax adjust-plan` come out when
you're juggling more than one plan at a time.

The planning doctrine is short: **plan outside-in, implement inside-out, verify outside-in.**

## Plan-vs-actual reconciliation

This is the feature I find most useful day to day, and it falls straight out of phases having
declared file lists.

When you write a plan, each phase declares the files it intends to touch. These are the
files it will *create*, the files it will *edit*, and an optional set it *might* edit. Those
lists aren't decoration. After a phase runs, phax takes the **real** Git diff of what the
agent actually changed, and **reconciles** it against what the phase *said* it would change.
It does this deterministically, with no model involved, and sorts every changed file into
buckets:

- created as planned, edited as planned, or optional and touched
- **planned but missing**, where the agent never touched a file it promised to
- **unplanned**, where the agent created or edited a file the plan never mentioned
- deletions and renames

That's the *what*. The *why* comes from the agent itself. At the end of each phase, the
resumed session writes a **phase handoff** that explains what it did and why, including why
it deviated. phax then assembles a single **review document** (`review-handoff.md`) that puts
the two side by side, per phase. It sets the cold, deterministic plan-vs-actual diff next to
the agent's own narrative explanation. A global "attention points" section flags every file
that drifted, and links you straight to the handoff that explains it.

So when you sit down to review, you're not staring at a 40-file diff, guessing at intent.
You're reading: *"the plan said this phase would touch these six files; it touched eight;
here are the two extra ones; and here, in the agent's own words, is why."* That is a
fundamentally better thing to review than a raw diff.

And it's not just for you at the end. Each phase's deviations are **fed forward into the next
phase's prompt**. So the agent sees how the previous phase drifted from its own plan, and it
can course-correct instead of compounding the drift silently.

All of this rests on an upstream dependency, because the reconciliation is only as good as
the planned-file lists it compares against. That's why phax ships a **planning skill** that
defines the exact plan format. The format is the per-phase template, with its create, edit
and optional file lists, its gate-profile step and its commit metadata. Good plan in,
meaningful reconciliation out. The discipline that the skill enforces up front is what pays
off as a readable review at the end.

And the loop closes where you already do your reviewing, which is **GitHub**. When you turn on
`publish` in `phax.json` and a run finishes, phax pushes the final phase branch and opens a
pull request whose **description is the review document itself**. The plan-vs-actual
reconciliation, the per-phase divergences and the agent's reasons are all rendered into the
PR body.

And the conformance review folds into that same loop. `publish.auto` opts a run into
auto-publishing, and in the same way, `review.compliance.enabled` opts it into running the
compliance review **as a step of the run**. The review then runs automatically, right
*before* the PR is opened, so the verdict lands in the PR body with no extra command. It's
the same independent reviewer that `phax review-compliance` runs by hand, just wired into the
run. Its **verdict rides up front** in the description, before the phase-by-phase breakdown.
So whoever opens the PR reads `conformant`, `conformant-with-deviations` or `divergent`
*before* a single line of diff, and knows where to spend their attention. The review is
non-fatal. If it fails, the run still lands in `review_open`, and you can fall back to
running the review yourself. If the description is too long for GitHub's size cap, it
truncates gracefully and points to `review-handoff.md` on the branch. You can also publish
by hand, or retry, with `phax publish-pr <run>`.

One more thing rides on that branch. When the final phase's gates go green, the run appends
the plan's own `Approved → Completed` transition as a commit on the run branch. That happens
before review opens, independent of how you publish. When you merge the PR, the work and its
completion land in one gesture, and when you revert it, they unland together. The plan's
status can't drift from what actually shipped, because they're the same commits. So the
artifact you open in the morning isn't a naked diff. It's a PR that already tells you
*whether the plan was honored, what the plan was, what actually happened, and exactly where
the two diverged and why.*

## More than one plan in flight

The declared-file lists pay off a second time, pointed in the opposite direction. Once you're
breaking work into plans, you start wanting to run *several*. That raises a question that
phax can now answer deterministically: **which plans can run at the same time without
colliding?** `phax plans overlap` takes two or more `plan.md` files. It unions each plan's
declared phase file-sets into a footprint, and intersects the footprints pairwise. Out comes
a severity-graded conflict matrix, the clean pairs, the largest fully-disjoint set you can
safely launch at once, and a greedy wave schedule. It's the same discipline that the
reconciliation leans on, aimed at *coordination* instead of review. Conflicts are
file-level, so two plans that edit different regions of the same file still get flagged.
Better a false alarm than a surprise merge.

That's the *prediction*. The harder problem is **drift after the fact**. You land one plan,
and the others that you wrote against the old tree go quietly stale, because they reference
files, line numbers and decisions that just moved. `phax plans overlap --landed <run>`
answers the *confirmed* version of the question. It reads the run's **actual** Git diff, from
the very same `global-file-reconciliation.json` that the review used. It then tells you which
of your other plans now need re-adjustment, with no false negatives. And
`phax adjust-plan <plan> --landed <run>` opens an interactive, pre-prompted session. The
session walks the plan against what actually landed, proposes concrete edits and waits for
your explicit approval. Only then does it rewrite and commit the plan.

But drift doesn't only come from phax runs. A teammate merges a refactor by hand, you rewrite
the spec that a plan was derived from, or you edit the plan itself after approving it. This
is where the approval record earns its keep. `phax plans status` walks every `Approved` plan
and checks it against the three things that its approval was recorded against. When one has
moved, it names the reason, which is `spec-changed`, `ground-changed` or `self-changed`.
`ground-changed` means that files in the plan's footprint changed since the baseline commit.
It's a report, not a gate. It exits 0 either way, and only `--apply` flips the stale plans to
`Stale`, which is an explicit gesture, never an automatic one. A stale plan can't run.
`reopen` sends it back to `Draft` for re-planning. Or, if you've looked and the plan still
holds, `approve` re-records it against the new ground. The same question is asked one level
up. `phax artifact status` on an approved spec says whether the spec has been edited since
its approval, and plan approval refuses to bind to a spec that has.

The same plan-vs-actual machinery that makes a single run reviewable also keeps a *backlog*
of plans honest as the tree shifts underneath them, whoever shifted it.

## Run records: blame should reach the intent

Everything above produces evidence. That evidence is the prompt a phase was given, the diff
it produced, every gate log from every fix attempt, the reconciliation, the handoff, the
agent's full transcript and the token usage. Before 1.0, all of that lived in
`~/.phax/runs/`, which was a warehouse on one laptop. The phase commit carried trailers that
pointed at a gate log *path*, and that path existed on exactly one filesystem. A reviewer on
`main` could reach the commit and the diff. But they could not reach the prompt that produced
it, the gate that admitted it, or the transcript that showed what the agent read and what it
abandoned. It was all one `rm -rf ~/.phax` away from gone, and no teammate ever saw it.

So 1.0 **versions what it already produces**. When a phase ends, whether it committed, failed
or was interrupted, phax writes a **record**. A record is an ordinary Git tree on an orphan
branch named `phax/records/v1`. phax writes it with plumbing, so your working tree and index
are never touched. Records are addressed by `Run-Id` and `Phase-Id`, which the phase commit's
trailers already carry. So a rebase or squash-merge that rewrites the sha doesn't orphan
anything. Nothing is filtered, redacted or summarized. The transcript is stored as the
provider emitted it, or else the record says plainly that it holds a skeleton without one.

Records follow the work rather than lead it. The record commits locally when the phase
commits, and it is pushed when the run is published. A push that fails leaves the record
*pending*, which `phax ls` and `phax records status` show, and it never fails the run. Then,
whenever you want to know why a line exists:

```bash
phax records explain <sha>    # prompt, diff, gates + verified surfaces, handoff, transcript, usage
```

There is one rule I wouldn't bend: **a record must never land somewhere more readable than
the code it describes.** A transcript can hold anything the agent saw. So records go into the
source repo only when that repo is private. If the repo is public and transcripts are on,
records go to a dedicated private records repo, and phax refuses to write them otherwise.
`phax records init`, or the `phax init` wizard, asks whether to include transcripts and
whether to push automatically. It announces the destination rather than offering a choice.
And it tells you, in so many words, that making a private repo public later publishes every
transcript already in its history.

## Plugging in your own tools

phax has **one provider** you can plug into `phax.json`. It is a command that phax runs with
no shell, with one JSON request on stdin and one JSON response on stdout. Its contract is
documented in `phax --usage`, so you don't reverse-engineer it from a failure. It is offered
at one point of the run:

- **`planAuditor`** runs *before the run*. `phax plans lint` hands it the plan projection,
  which is the ordered phases and their planned files and nothing else. The lint then
  reports what the auditor returns as advisory warnings. For example, a plan that opens a cross-part
  requirement in phase 2 and never closes it gets flagged before a single token is spent.
  Advisory means advisory. The auditor never sets the exit code, and a slow or crashing
  auditor is one warning, not a broken lint.

phax owns none of the knowledge that the provider carries. It owns the *timing*. phax offers
the plan-derived signal, which files and which phase, at the point where an outside tool can
use it.

## What 1.0 ships with

A few things make phax feel like a finished tool rather than a clever script:

- **`phax init`** is one command that scaffolds a minimal, valid, schema-backed `phax.json`.
  The `$schema` reference is real and versions with the release. So your editor gives you
  validation and completion that match the phax you actually installed.
- **Project namespaces** mean that runs belong to a project. `phax.json` carries a `name`,
  and runs are identified as `phax.remove-network-controls`, not as a globally-ambiguous
  `remove-network-controls`. Inside a repo you still type the short name, and phax resolves
  and *displays* the qualified one everywhere. So two projects can both have a
  `remove-network-controls` without ever colliding.
- **Locked agent binding** means that once a phase launches with a provider and model, that
  choice is *frozen*. Re-entering, inspecting or resuming a phase always uses the binding
  recorded at launch, and never consults the router again. If you change your routing config
  midway, your in-flight phases don't care, and they finish on the agent that started them.
  Each provider gets its own session adapter, instead of everything assuming Claude's session
  format. Codex is properly supported, and Mistral is handled explicitly rather than silently
  falling back to Claude.
- **A real CLI contract** means that help, shell completions (zsh, bash and fish) and
  generated docs all come from one validated source of truth. So `--help`, the README and
  the runtime can't drift apart. `phax <command> --help` actually tells you what a command
  does and what it touches.
- **Repo-rooted, from anywhere** means that you can run phax from any subdirectory. Paths
  resolve against where you invoked it, and state resolves against the repo root.
- **An interactive `phax init`** is an `npm init`-style wizard. It pre-fills the project slug
  and gate commands from your `package.json`, and asks the records questions above.

And there's a lot of deliberate *subtraction*. I trimmed convenience commands that didn't
earn their keep, so the surface you have to learn is the surface that matters.

## Security: agents run themselves, so I had to think about this hard

The whole premise is to let the agent run unattended. That means the agent is *running code
on your machine without you watching*, which deserves more than a hand-wave. So here's
exactly how phax thinks about it, and where it's honest about its limits.

### The baseline every run gets

The distributed phax binary is compiled with Deno under an explicit permission set, and
**network access is denied**. phax itself makes no network calls. There's no phax telemetry
phoning home, no update check, nothing.

Here's the honest caveat, because it matters: **that sandbox protects *phax*, not the agent
phax launches.** The moment phax spawns `claude`, `codex` or `vibe`, that process runs under
its *own* permissions, with its own network access, because Deno's sandbox doesn't reach
into a child process. So phax does not fully isolate the agent today. True external-sandbox
isolation, which wraps the whole agent in a container or VM, is the planned `isolated` mode.
It isn't shipping in 1.0, and the CLI rejects it for now rather than pretending. I'd rather
under-promise that than ship a fake boundary.

So where does the real boundary come from? **The provider's own jail.**

### Provider jails are not equal

In the default `secure` mode, phax applies the strongest native controls that each provider
exposes, and they differ a lot. This is straight from the capability table in the code:

| Provider     | Filesystem jail | Shell command control                          | MCP allowlist |
| ------------ | --------------- | ---------------------------------------------- | ------------- |
| Claude Code  | **Strong**      | **Per-command allowlist** (exact gate commands) | Supported     |
| Codex        | **Strong**      | OS-sandboxed (confined, no per-command list)    | Supported     |
| Mistral Vibe | **Partial**     | Auto-approved (no allowlist)                    | Supported     |

- **Claude Code** has the most advanced jail. The filesystem is locked to the worktree, with
  edits auto-approved inside the working dirs and denied outside. The shell is *denied by
  default*, and phax allowlists **exactly** the phase's gate commands and nothing else. A
  `pnpm test` gate permits `pnpm test`, not `pnpm` anything-else. It's the tightest of the
  three.
- **Codex** is a strong second. Its filesystem jail is a real `workspace-write` OS sandbox,
  confined to the worktree and the state root. But its shell model is different. Any command
  may run, and the OS sandbox confines it rather than a per-command allowlist. That's strong
  isolation with coarser shell granularity.
- **Mistral Vibe** is the weakest. Its filesystem jail is only **partial**, and shell tool
  calls are auto-approved with no allowlist at all.

That last row has a concrete consequence. A strong filesystem jail is the hard requirement
for strict `secure`, and Mistral can't meet it. So under `secure`, routing **skips Mistral**,
unless it's the only provider left as terminal fallback. Routing also marks the run
`partial-filesystem` and records the downgrade. You never silently get the weak jail when you
asked for the strong one. The applied posture, every downgrade and every mark are written to
a per-phase `security.json` and summarized in `final-report.md`. `phax security status`
probes your installed providers and shows you their real capabilities before you run.

`unsafe` mode exists for trusted plans and gives full host access. It prints a loud warning
every time, so you can't enable it by accident.

The other boundary worth naming is mundane but load-bearing: phax **never interpolates your
data into shell strings.** Branch names, paths and plan fields are all passed as separate
`argv` tokens, so no clever filename gets to become a command.

### Where security goes next

The honest gap above is that phax leans on each provider's own jail, and those jails aren't
equal. That gap is the next thing I want to close. The direction I'm exploring is the
`isolated` mode, which would wrap the whole agent in a real sandbox that phax controls. Then
isolation would no longer depend on which provider happened to run the phase. The tool I'm
looking at is **[smolvm](https://github.com/smol-machines/smolvm)**, which is a lightweight
microVM. It would isolate the agent **completely**, with network and filesystem sealed off
behind a hypervisor boundary, and ideally with fine-grained control over what's allowed in
and out. That's still to be studied, not promised. But it's the path, and it matters most for
**Mistral Vibe**. A provider-independent sandbox is exactly what lifts the weakest jail up to
the same floor as the others, instead of routing around it.

## Who it's for

If you've ever handed a coding agent a real task and then sat there watching the terminal,
because you didn't quite trust it to run loose, phax is for you. It's a local CLI. It works
with the agent CLI you already have installed. It doesn't touch your working tree. It hands
you back something you can review the way you'd review a colleague's branch, in phases, with
green checks, on a branch you can read top to bottom.

Let the agent do the work. Keep the review.

```bash
npm install -g @lbdremy/phax
phax init
phax skills install --target claude
```

— *phax 1.0*
