---
status: Completed
date: 2026-12-01
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-02
  baseline: b71d072
---
# Catalog refresh: Codex, Claude Fable 5.2 and Mistral Large 4 on one AA v5.0.2 read, a clear refusal for Codex models the account does not serve, and a disabled provider that never runs

## 1. Context

On 2026-12-01 the operator chose to treat two briefs as one subject: the Codex catalog refresh (2026-11-30) and Mistral Large 4 (2026-11-24). The operator's note adds a third part: re-reading the Claude hub on the Artificial Analysis Intelligence Index, together with Claude Fable 5.2. The catalog reading of 2026-12-01 (docs/research/catalog-reading-2026-12-01.md) found the index at v5.0.2, not v5.0.1: Terminal-Bench 4.1 replaced 4.0, and FrontierCode-AA 2.0 was regraded. Every anchor of this refresh therefore rests on v5.0.2.

The catalog today (src/domain/routing/defaults.ts, docs/model-catalog.md):
- Claude Code (the hub). claude-fable-5-1 is first in claude-fable, so `fable` resolves to it. claude-fable-5-2 is absent. Every AA figure in the decision record is on the 2026-09-23 scale or older. AA re-scaled with v5.0.1: Sonnet 5.5 went from 36/41/47/52/56 to 26/31/42/50/55, Haiku 5.5 read 19/25/30/35/36, and Fable 5.2 scored 65 at max (v5.0.1 figures, kept here as history).
- Codex. The entries were last read on 2026-09-23 from the bundled catalog of codex 0.156.1. They are gpt-6-sol, gpt-6-luna, gpt-6-astra and gpt-5.5 (active) and gpt-5.6-luna/terra/sol (deprecated). The installed codex is 0.165.0. Since #282 (2026-11-30), routing's choice reaches Codex. When phax starts codex, it maps the effort: off and low become low; high, xhigh and max become high ('Codex does not accept xhigh'); anything else, such as ultra, becomes medium. The catalog, meanwhile, lists xhigh, max and ultra for the GPT-6 models.
- Accounts. On this machine a free ChatGPT account serves only gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna. They are listed in ~/.codex/models_cache.json, where gpt-reserve and codex-auto-review are hidden. Codex refuses gpt-6-sol and gpt-5.5 with "The '<model>' model is not supported when using Codex with a ChatGPT account."
- Mistral Vibe. There is one entry, mistral-medium-3.5, with efforts off and high: off anchors claude-haiku-4-5-20251001 @ none, and high anchors claude-sonnet-4-6 @ high. Mistral Large 4 (`mistral-large-4-0`) is Vibe 3.1.3's default model. A real call per level on 2026-11-24 showed that the API serves low, medium and high, accepts off (which Vibe's own table omits), and answers HTTP 400 to xhigh and max. Its prices are $0.70 in, $2.10 out and $0.07 cached, per million tokens, against Haiku 5.5's $0.10/$0.50. Today `phax plans lint` refuses it: 'model id "mistral-large-4-0" not found in catalog'.
- Where Large 4 sits. The reading gives three placements, and only one measures what phax does, which is writing code. (1) The AA Intelligence Index v5.0.2 measures the model alone: Large 4 high scores 26.12 against Sonnet 5.5 low's 25.60 (the Mistral brief's v5.0.1 read gave 26 at high and 23 at medium). (2) The AA Coding Agent Index v2.1 is the equal-weight mean of FrontierCode-AA 2.0 (writing code), Terminal-Bench 4.1 (terminal tasks) and SWE-Atlas-QnA-AA (answering questions about a codebase). Large 4 scores 40.59 at high, carried by the two components other than code writing. (3) On FrontierCode-AA 2.0 alone (§4 of the reading), Large 4 scores 20 at high and 18 at medium. Sonnet 5.5 at max scores 39, Haiku 5.5 at max 23, and GPT-6 Luna in Codex 24. So Large 4 writes code at about half Sonnet 5.5's level and slightly below Haiku 5.5, at seven times Haiku 5.5's token price. On the Epoch Capabilities Index it scores 154.60 (CI 151.88–157.42).
- Routing. resolveModel skips a disabled provider in its priority loop. It then always falls back to claude-code, even when claude-code is disabled, and on a complete miss it defaults to claude-sonnet. A request that names a spoke model whose provider is disabled can also go through that spoke's Claude anchor to another spoke linked from the anchor (spoke → anchor → spoke). Only plan phases are checked by preflight. When ~/.phax/providers.json exists it replaces the built-in catalog, and `phax agent setup providers --write` keeps that file's model lists. So a catalog addition never reaches an operator who already has the file.
- Real e2e. The Codex suite runs claude-sonnet-5 @ medium (→ gpt-6-luna). The Claude Code and Vibe suites run claude-haiku-4-5-20251001 @ none (→ Vibe's off on mistral-medium-3.5).

The operator's settled points from the Mistral brief (2026-11-24), as they stand after the amendments of 2026-12-02:
1. Explicit routing, with no exception: a phase or a configured job names mistral-large-4-0. No request for a current Claude model reaches it by equivalence, and no request for another spoke reaches it through a Claude anchor. This holds as the brief settled it; the first amendment withdraws the Sonnet 5.5 low exception that the q-ml4-anchor verdict had opened (see q-ml4-code-placement).
2. Level equivalence, not task equivalence: the edges state the model's level honestly, measured on code writing.
3. Axes: FrontierCode-AA 2.0 places Mistral Large 4. The AA Intelligence Index v5.0.2 places the other anchors (Codex and the Claude hub, as q-unscored-anchors decided). The ECI and the Coding Agent Index composite are recorded beside Large 4 as documentation.

The second amendment of 2026-12-02 keeps the spoke → anchor → spoke path, which the plan had raised as q-spoke-to-spoke. The verdict on q-anchor-before-priority orders it by providerPriority: when a spoke request's provider is disabled, the first enabled provider reachable along the anchor path wins, whether that is Claude on the anchor itself or another spoke linked from it. For example, with mistral-vibe disabled, codex-cli enabled and the default priority, a code review configured on mistral-large-4-0 @ high goes through its anchor claude-haiku-5-5 @ high to the Codex model linked from Haiku 5.5 at high, and runs there, whether or not claude-code is enabled.

Ground read:

- `docs/briefs/codex-catalog-refresh.md` — Codex brief (2026-11-30): stale Codex entries (last read codex 0.156.1, installed 0.165.0), the effort clamp, a free ChatGPT account that serves only gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna, the account-served open question, and the e2e pair.
- `docs/briefs/mistral-large-4.md` — Mistral brief (2026-11-24): Vibe 3.1.3 table and the real call per level (low/medium/high served, off accepted, xhigh/max HTTP 400), ECI/AA/Coding Agent/Terminal-Bench placement, the operator's three settled points, and four §9 choices.
- `docs/research/catalog-reading-2026-12-01.md` — The catalog reading of 2026-12-01: installed clients (codex 0.165.0, Claude Code 2.1.332, Vibe 3.1.3), AA Intelligence Index v5.0.2 (not v5.0.1), Coding Agent Index v2.1, ECI and prices; §4 (added 2026-12-02) gives FrontierCode-AA 2.0 per harness and places Mistral Large 4 in Haiku 5.5's class, below it.
- `docs/briefs/single-provider.md` — Out of scope in full; it depends on this spec's catalog entry and on a disabled provider never running.
- `docs/model-catalog.md` — Decision record: §1 sources, §2 entries, §3 anchors and their AA reads (2026-09-23 scale), §4 cost table and built-in defaults, §5 refresh checklist, §6 refresh log.
- `docs/model-routing.md` — Resolution algorithm: the claude-code terminal fallback, 'resolveModel is total', and the run-start preflight rules.
- `src/domain/routing/defaults.ts` — Built-in catalog and equivalence table: Codex entries as of 0.156.1, mistral-medium-3.5 (off, high) as the only Mistral entry, claude-fable-5-1 first in claude-fable.
- `src/domain/routing/resolve.ts` — The priority loop skips disabled providers; terminalClaudeCode never reads `enabled` and ends with 'No matching provider …; defaulted to claude-code/claude-sonnet.'; the 'mistral' heuristic maps any Mistral id to mistral-medium.
- `src/domain/routing/preflight.ts` — Plan phases only: 'model id "…" not found in catalog', unsupported effort, deprecated, and disabled-provider-without-route failures.
- `src/domain/session/codexFlags.ts` — mapReasoningEffort: off/low→low, medium→medium, high/xhigh/max→high, anything else (ultra)→medium.
- `src/app/loadRouting.ts` — An operator's ~/.phax/providers.json replaces the built-in catalog whole when present.
- `src/domain/routing/providerSetup.ts` — `phax agent setup providers --write` keeps an existing file's model lists; it only drops retired ids, so new built-in entries never reach an existing file.
- `src/cli/definitions/agent.ts` — Output of `phax agent resolve` and `phax agent setup providers` (JSON fields write, retiredRemoved, enabled, unchanged, …).
- `tests/e2e/helpers/providers.ts` — Real e2e pairs: Codex on claude-sonnet-5 @ medium (→ gpt-6-luna, served by a free account); Claude Code and Vibe on claude-haiku-4-5-20251001 @ none (Vibe's off on mistral-medium-3.5).
- `NEXT_STEPS.md` — Items codex-catalog-refresh, mistral-large-4 and 'Catalog refresh on AA v5.0.1' (Sonnet 5.5 36/41/47/52/56 → 26/31/42/50/55; Fable 5.2 AA 65 at max, not catalogued).
- `.claude/skills/phax-planning/SKILL.md` — The planner's rendered catalog table (one row per id: family, status, efforts), from `pnpm gen:model-catalog`.

## 2. Problem

The catalog no longer describes the models phax routes to, and routing can run work where the operator said it must not.

1. Mixed scales. Every AA-based anchor and cost figure rests on a scale AA has since replaced twice: v5.0.1, and now v5.0.2. Comparing them with a current figure, such as Large 4's 26 or Fable 5.2's 65 on v5.0.1, compares two scales. The newest Claude model, Fable 5.2, cannot be named.
2. Stale Codex data. The Codex ids, ladders and statuses date from 0.156.1. When a phase asks for xhigh, max or ultra, phax silently runs codex at high or at medium. The run record then names an effort the model never ran at.
3. Unserved Codex models. phax does not know which models the operator's account serves. On a free account, routing sends most anchors (everything Sol-anchored, including the planner's default Sonnet 5.5 @ medium) to a model Codex refuses after the phase has started.
4. Mistral Large 4 is missing, and the measures disagree on where it sits. A plan cannot name the Mistral model the operator chose and already uses outside phax. The model-alone index puts Large 4 high level with Sonnet 5.5 low. On code writing, which is what phax's jobs do, it sits below Haiku 5.5. Anchoring it on the first measure would send Claude requests to a model that writes code worse than the model asked for. Meanwhile mistral-medium-3.5's high edge claims Sonnet 4.6 level, which overstates it: it scores 141.6 on the ECI against Sonnet 4.6's 152.9.
5. A disabled provider still runs. A job configured on Mistral with Vibe disabled runs on Claude without an error. It also runs on Claude when claude-code is the provider the operator disabled. The `enabled` switch does not mean what it says. When routing does substitute, the record does not say which Claude anchor the request went through.
6. New entries never reach an existing providers.json. An operator who already has that file would see none of this refresh, because setup keeps the file's model lists.

## 3. Product goal

After one refresh, phax's catalog states what each provider offers, read on one date. The data comes from the installed clients: Codex 0.165.0's bundled catalog, Claude Code's embedded table, and real calls where only a call can tell. Cross-provider anchors use one AA Intelligence Index v5.0.2 read, except Mistral Large 4, which is placed on FrontierCode-AA 2.0 from the same reading. Codex runs at exactly the effort routing chose, or refuses. When Codex refuses a model the account does not serve, phax says so plainly and names the models the account serves, with no setup step. Mistral Large 4 is reachable by name, and no Claude or spoke request reaches it by equivalence. A provider the operator disabled never runs anything. A request whose provider is disabled goes along its anchor path to the first enabled provider in providerPriority order, Claude on the anchor or another spoke linked from it, and the record names the path. The request is refused only when nothing enabled is reachable along that path. The built-in defaults are then re-pointed by cost on the refreshed data.

> phax runs only what the operator enabled, at the level it records, on figures read on one scale, and says plainly what it cannot run.

## 4. Terminology

- **Claude hub, spoke, edge** — Claude entries are the hub. A Codex or Mistral entry is a spoke. An edge maps a spoke at one effort to a Claude entry at one effort with a relation (equivalent, upgrade or downgrade), stated hub-centric as today.
- **Anchor** — The Claude entry and effort a spoke's edge points to.
- **Anchor path** — The route of a spoke request whose provider is disabled: through its Claude anchor at the anchored effort, to either claude-code running that anchor or another spoke linked from that anchor at that effort. Among the enabled providers so reachable, providerPriority order picks the first. The path never reaches an entry whose status is by-name.
- **Reading date** — The single date on which every Artificial Analysis figure of this refresh is read: Intelligence Index v5.0.2 per effort, Coding Agent Index v2.1, and FrontierCode-AA 2.0 per harness. It is recorded once in the decision record. The reading of 2026-12-01 is docs/research/catalog-reading-2026-12-01.md.
- **FrontierCode-AA 2.0** — The code-writing component of the AA Coding Agent Index v2.1, scored per model, effort and harness (Claude Code, Codex, Mistral Vibe). It places Mistral Large 4.
- **Bundled catalog** — The model list compiled into the installed codex binary (0.165.0), read by searching the binary for `"slug": "`. Per slug it gives supported reasoning levels, visibility, an upgrade pointer and the minimal client version. The binary is read, never run, and never downloaded for this purpose.
- **Model cache** — ~/.codex/models_cache.json, Codex's own list of the slugs the signed-in account serves. It contains no credentials. It may be stale or absent.
- **Served model** — A Codex model that the model cache lists with a visibility other than hidden.
- **Real call** — One deliberate invocation of a provider CLI at one effort, run by the operator or by the real e2e (`pnpm test:e2e:real`), never by a unit test. Only a real call settles which efforts a provider's API accepts.
- **Terminal fallback** — claude-code, the provider routing falls back to when no provider in the priority list serves a request.
- **Disabled provider** — A provider whose `enabled` is false in the effective providers.json (the operator's file, or the built-in catalog when there is none).
- **Built-in default** — A model and effort phax uses for its own jobs when phax.json names none: code review, plan adjustment, decide, compliance, plan extraction, headless authoring, decide verdicts. Also the planner's default phase assignment.

## 5. Functional requirements

### 5.1 Codex entries as the bundled catalog reads

The built-in catalog SHALL list, newest first, each slug that the installed codex 0.165.0's bundled catalog shows in its picker, whether or not the operator's account serves it. Each slug SHALL carry the efforts confirmed for it, and the status deprecated when it has an upgrade pointer. Hidden slugs SHALL NOT be listed, and a previously catalogued id SHALL never be deleted.

### 5.2 Codex effort straight across

WHEN phax starts codex for a model at an effort that the model's catalog entry lists, THE system SHALL pass codex that same effort level, unchanged.

### 5.3 Codex effort without a counterpart

IF phax would start codex at an effort that the model's catalog entry does not list, or that has no Codex counterpart (none, off, ultracode), THEN the system SHALL refuse before starting codex, naming the model, the effort and the efforts the entry lists.

### 5.4 Clear refusal of an unserved Codex model

IF Codex refuses a model because the signed-in account does not serve it, THEN the system SHALL fail the phase or job with a phax refusal naming the refused model and the served models read from the model cache, without reading any credential.

### 5.5 Refusal without a model cache

IF Codex refuses an unserved model and the model cache is absent or unreadable, THEN the system SHALL still name the refused model in its refusal and say that the served models could not be read, naming the path.

### 5.6 Catalog additions reach an existing providers.json

WHEN `phax agent setup providers --write` runs on an existing providers.json, THE system SHALL write every built-in catalog entry of every provider with its built-in efforts and status. It SHALL keep each provider's enabled flag as the file had it, and report the ids it added.

### 5.7 One scale for every AA figure

Every AA-based anchor of an active spoke, cost-table figure and default justification in the refreshed decision record SHALL come from the single reading date on Intelligence Index v5.0.2. Mistral Large 4's anchors SHALL rest on the FrontierCode-AA 2.0 read of the same reading, with its Intelligence Index, Coding Agent Index and ECI scores recorded beside them. Deprecated spokes SHALL keep their recorded basis.

### 5.8 Claude Fable 5.2

The built-in catalog SHALL list claude-fable-5-2 first in claude-fable, with the efforts read from the installed Claude Code's embedded table, so that the `fable` alias resolves to it.

### 5.9 Mistral Large 4 entry

The built-in catalog SHALL list mistral-large-4-0 under mistral-vibe, in its own mistral-large family, with efforts low, medium and high, and status by-name: reached by name only, as q-ml4-by-name-route decided.

### 5.10 Large 4 by name

WHEN a plan phase or a configured job names mistral-large-4-0 at a catalogued effort while mistral-vibe is enabled, THE system SHALL run it on mistral-vibe as mistral-large-4-0 at that effort and record the model, the effort and the cost.

### 5.11 Large 4 anchored on Haiku 5.5

The built-in routing table SHALL anchor mistral-large-4-0 at low, medium and high to claude-haiku-5-5 at the same effort, with relation downgrade, on the FrontierCode-AA 2.0 read.

### 5.12 No implicit route to Large 4

The system SHALL select mistral-large-4-0 by equivalence for no request naming a current Claude model, and through a Claude anchor for no request naming another spoke.

### 5.13 mistral-medium-3.5 deprecated

The built-in catalog SHALL keep mistral-medium-3.5 with status deprecated, so that its edges serve fallback only and a plan naming it fails preflight as deprecated.

### 5.14 A disabled provider never runs

The system SHALL never start a phase, a fix loop, a handoff, or a routed job on a disabled provider. Routed jobs are headless authoring and revise, code review, compliance, decide verdicts, and decide and extraction where they route. A request whose own provider is disabled SHALL be served only along its anchor path.

### 5.15 Refusal when nothing enabled serves

IF no enabled provider is reached, either along a spoke request's anchor path or, for a Claude request, through priority and the terminal fallback, THEN the system SHALL refuse before starting any agent. The refusal SHALL name the request, each disabled provider that would have served it, and the providers.json setting that enables it.

### 5.16 Claude terminal fallback while enabled

WHILE claude-code is enabled, THE system SHALL keep it as the terminal fallback for a request that no earlier provider serves, and record the relationship of the substitution.

### 5.17 Anchor path of a disabled spoke

WHEN a request names a spoke model whose provider is disabled, THE system SHALL select the first enabled provider in providerPriority order that is reachable along its anchor path, claude-code running the Claude anchor at the anchored effort or another spoke linked from that anchor at that effort, with claude-code as terminal fallback, never selecting an entry whose status is by-name, and SHALL refuse when none is reachable.

### 5.18 The substitution path is named

`phax agent resolve` and the run, review and authoring records SHALL name, for every resolution, the requested model, the Claude anchor the request went through when it went through one, the selected model, and the relationship of each step.

### 5.19 Defaults re-pointed by cost

WHEN the refreshed catalog and anchors are in place, THE decision record SHALL re-apply the cost rule to every built-in default and record the pick, the previous value and the justification on the reading date's figures. Each built-in default SHALL equal the recorded pick.

### 5.20 Planner catalog table

The planner's rendered catalog table SHALL list every catalog id, including claude-fable-5-2 and mistral-large-4-0, with its family, status and efforts. The planner's default phase policy SHALL name Claude models only.

### 5.21 Real e2e pairs every account serves

The real e2e's Codex suite SHALL run a Claude model and effort that route to a Codex model a free ChatGPT account serves. Its Vibe suite SHALL name mistral-large-4-0 directly at low, the cheapest catalogued effort, since no Claude pair routes to it. Each suite SHALL state its reason beside its pair.

### 5.22 Decision record of the refresh

The decision record SHALL cite, per entry, the client version or real call each id and effort came from, and mark every fact that a real call has not confirmed. It SHALL record the anchors with their numbers and relation, the cost table on the reading date, and one refresh-log row naming the reading date.

## 6. Surface

### cli: phax agent resolve — indicative

Summary: Naming mistral-large-4-0 now resolves to Mistral Large 4 on Vibe instead of being guessed as mistral-medium-3.5.

before:

    $ phax agent resolve --model mistral-large-4-0 --effort high
    Requested:        mistral-large-4-0 (mistral-medium) @ high
    Selected provider: mistral-vibe
    Selected family:  mistral-medium
    Selected thinking: high
    Concrete model:   mistral-medium-3.5
    Relationship:     equivalent
    Reason:           Provider priority selected mistral-vibe; mistral-medium/high (heuristic from "mistral-large-4-0") runs natively on mistral-vibe as mistral-medium-3.5/high (equivalent).

after:

    $ phax agent resolve --model mistral-large-4-0 --effort high
    Requested:        mistral-large-4-0 (mistral-large) @ high
    Selected provider: mistral-vibe
    Selected family:  mistral-large
    Selected thinking: high
    Concrete model:   mistral-large-4-0
    Relationship:     exact
    Reason:           Provider priority selected mistral-vibe; mistral-large/high runs natively on mistral-vibe as mistral-large-4-0/high (exact).

### cli: a Claude request with Vibe first — indicative

Summary: With Vibe enabled and first in priority, a Claude request such as Sonnet 5.5 at low still runs on Claude Code: Mistral Large 4 runs only when a plan or job names it.

    $ phax agent resolve --model claude-sonnet-5-5 --effort low   # mistral-vibe enabled and first
    Requested:        claude-sonnet-5-5 (claude-sonnet) @ low
    Selected provider: claude-code
    Selected family:  claude-sonnet
    Selected thinking: low
    Concrete model:   claude-sonnet-5-5
    Relationship:     exact

### cli: a disabled spoke through its Claude anchor — indicative

Summary: When a model's provider is disabled, phax runs the request on the first enabled provider in your priority order that its Claude anchor leads to, Claude or another, and says which anchor it went through.

    $ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe disabled; codex-cli and claude-code enabled, default priority
    Requested:        mistral-large-4-0 (mistral-large) @ high
    Through anchor:   claude-haiku-5-5 @ high (upgrade)
    Selected provider: codex-cli
    Selected family:  openai-gpt
    Selected thinking: high
    Concrete model:   gpt-6-luna
    Relationship:     equivalent
    Reason:           mistral-vibe is disabled; mistral-large/high went through its Claude anchor claude-haiku-5-5/high (upgrade) to codex-cli, first in provider priority, as gpt-6-luna/high (equivalent).

### cli: refusal when no enabled provider serves a request — indicative

Summary: A request that only a disabled provider could serve is now refused with the setting to change, instead of quietly running on Claude Sonnet.

before:

    $ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe and claude-code disabled
    Requested:        mistral-large-4-0 (mistral-medium) @ high
    Selected provider: claude-code
    Selected family:  claude-sonnet
    Selected thinking: high
    Concrete model:   claude-sonnet-5-5
    Relationship:     no_equivalent
    Reason:           No matching provider for mistral-medium/high; defaulted to claude-code/claude-sonnet.

after:

    $ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe, claude-code and codex-cli disabled
    ✗ mistral-large-4-0 @ high cannot run: no enabled provider serves it
      mistral-vibe serves it, and is disabled
      claude-code, its fallback (claude-haiku-5-5 @ high), is disabled
      codex-cli, linked from claude-haiku-5-5 @ high, is disabled
      Enable one with "enabled": true under "providers" in ~/.phax/providers.json
    $ echo $?
    1

    $ phax review code   # review.code.model: mistral-large-4-0, same providers
    ✗ code review refused: mistral-large-4-0 @ high cannot run: no enabled provider serves it
      …same lines…

### cli: refusal of a Codex model the account does not serve — indicative

Summary: When your Codex account does not serve a model, phax now says which model was refused and which ones your account serves.

before:

    The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.

after:

    ✗ codex refused gpt-6-sol: your Codex account does not serve it
      served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (~/.codex/models_cache.json)

    With no model cache:
    ✗ codex refused gpt-6-sol: your Codex account does not serve it
      the served models could not be read from ~/.codex/models_cache.json

### cli: phax agent setup providers --write — indicative

Summary: Setup now adds new catalog entries to an existing providers.json and says which ids it added.

before:

    $ phax agent setup providers --write --json
    {
      "write": true,
      "retiredRemoved": [],
      "retiredReplaced": [],
      "fieldsDropped": [],
      "enabled": [],
      "disabled": [],
      "unchanged": ["claude-code", "mistral-vibe", "codex-cli"],
      …
    }

after:

    $ phax agent setup providers --write
      added from phax's catalog: claude-fable-5-2, mistral-large-4-0

    $ phax agent setup providers --write --json
    {
      "write": true,
      …,
      "catalogAdded": ["claude-fable-5-2", "mistral-large-4-0"]
    }

### config: ~/.phax/providers.json — indicative

Summary: After setup, your providers.json lists Mistral Large 4 in its own family, reached by name only, and marks mistral-medium-3.5 deprecated.

before:

    "mistral-vibe": { "enabled": true, "executable": "vibe", "defaultAgent": "auto-approve",
      "families": {
        "mistral-medium": { "models": [ { "id": "mistral-medium-3.5", "efforts": ["off", "high"], "status": "active" } ] }
      } }

after:

    "mistral-vibe": { "enabled": true, "executable": "vibe", "defaultAgent": "auto-approve",
      "families": {
        "mistral-large": { "models": [ { "id": "mistral-large-4-0", "efforts": ["low", "medium", "high"], "status": "by-name" } ] },
        "mistral-medium": { "models": [ { "id": "mistral-medium-3.5", "efforts": ["off", "high"], "status": "deprecated" } ] }
      } }

### cli: phax plans lint — indicative

Summary: Plans may now name claude-fable-5-2 and mistral-large-4-0.

before:

    phase 3: model id "mistral-large-4-0" not found in catalog

after:

    phase 3: ok (mistral-large-4-0 @ high)

### internal: effort phax passes to codex — normative

Summary: A Codex phase asked at xhigh, max or ultra now runs codex at that level instead of high or medium, and an effort codex has no counterpart for is refused before codex starts.

before:

    codex exec --model gpt-6-sol -c model_reasoning_effort="high" …     # phase asked xhigh
    codex exec --model gpt-6-sol -c model_reasoning_effort="medium" …   # phase asked ultra

after:

    codex exec --model gpt-6-sol -c model_reasoning_effort="xhigh" …    # phase asked xhigh
    codex exec --model gpt-6-sol -c model_reasoning_effort="ultra" …    # phase asked ultra

    ✗ codex refused: gpt-6-luna has no effort "off" (it takes low, medium, high, xhigh, max)

### file: planner catalog table in the phax-planning skill — indicative

Summary: The planner can now see and assign claude-fable-5-2 and mistral-large-4-0, sees that Large 4 is reached by name only, and sees mistral-medium-3.5 as deprecated.

before:

    | `claude-fable-5-1` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `mistral-medium-3.5` | `mistral-medium` | active | `off` \| `high` |

after:

    | `claude-fable-5-2` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `claude-fable-5-1` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `mistral-large-4-0` | `mistral-large` | by-name | `low` \| `medium` \| `high` |
    | `mistral-medium-3.5` | `mistral-medium` | deprecated | `off` \| `high` |

### file: docs/model-catalog.md refresh log — indicative

Summary: Readers of the catalog record see one refresh row naming the reading date every figure rests on.

before:

    | 2026-11-18 | The `phax-mistral-medium-3.5-*` alias ids are retired: … | `phax/vibe-model-and-thinking-level-by-vibe-s-own-flags` |

after:

    | 2026-12-xx | One refresh on AA v5.0.2 (read 2026-12-01): Codex re-read from codex 0.165.0 (efforts straight across, clear refusal of unserved models); Claude Fable 5.2 (`fable` → 5.2); Mistral Large 4 (low/medium/high, anchored on Haiku 5.5 as downgrade on FrontierCode-AA 2.0, by name only); mistral-medium-3.5 deprecated; every active anchor re-read; a disabled provider never runs, a disabled spoke goes through its Claude anchor in priority order; defaults re-checked on cost | `phax/catalog-refresh` |

## 7. Non-goals

- Everything in docs/briefs/single-provider.md: decide and extraction on Vibe, the cost ledger, `phax cost` and `phax plans estimate` for Vibe, the planner's doctrine per provider, task floors, and Vibe interactive sessions.
- Changing routing by what the Codex account serves. Routing may still select an unserved model, and the model cache is read only to word the refusal.
- Declaring the served Codex models through `phax agent setup providers --write`, with preflight naming an unlisted model. It is a later step, recorded in NEXT_STEPS.
- Reading ~/.codex/auth.json or any credential, or running a downloaded codex binary.
- Comparing the installed codex version with a slug's minimal_client_version.
- A new persisted field in providers.json or model-routing.json.
- Routing any request for a current Claude model to mistral-large-4-0 by equivalence, or changing allowDowngrade's meaning.
- Removing the spoke → Claude anchor → spoke path for a request whose provider is disabled.
- Anchoring ultracode cross-provider. It stays Claude-only.
- Deleting any previously catalogued id. Retirement is status deprecated.
- Cataloguing Codex hidden slugs (gpt-reserve, codex-auto-review, gpt-daybreak-*) or pro variants absent from the picker.
- Re-anchoring the deprecated GPT-5.6 spokes. Their July 2026 edges stay for fallback only, with their recorded basis.
- Making a unit test reach any provider API.

## 8. Acceptance criteria

### Codex entries match the bundled catalog

Given the refreshed built-in catalog and the codex 0.165.0 bundled-catalog read recorded in docs/model-catalog.md, when the openai-gpt entries are compared with that read, then every picker-visible slug, served by the operator's account or not, is listed newest first with its recorded efforts, every slug with an upgrade pointer is deprecated, no hidden slug is listed, and every id the catalog listed before is still present. (refs §5.1, §5.22)

### Codex runs at the routed effort

Given a phase resolved to a Codex model at xhigh, and another at max or ultra where that model's entry lists it, when phax starts codex for each phase, then the codex invocation carries model_reasoning_effort set to exactly the routed level, and the run record names that same effort. (refs §5.2)

### Each served Codex effort is confirmed by a real call

Given codex 0.165.0 signed in on the operator's account, when the real e2e or the operator runs `codex exec` once per catalogued effort of each served model, with model_reasoning_effort at that level and the prompt 'Reply with the single word OK.', then each call exits 0 and answers OK, and docs/model-catalog.md records each level as confirmed by a real call on its date, and every unconfirmed level as read from the bundled catalog only. (refs §5.1, §5.22)

### An effort with no Codex counterpart is refused

Given a providers.json whose openai-gpt entry lists off, or a request that would reach codex at an effort its entry does not list, when phax is about to start codex, then it refuses without starting a codex process, naming the model, the effort and the efforts the entry lists. (refs §5.3)

### An unserved model is refused clearly

Given a model cache listing gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna as visible and gpt-reserve as hidden, no setup run, and a stand-in codex that answers that gpt-6-sol is not supported with a ChatGPT account, when a phase routed to gpt-6-sol runs, then the phase fails with a phax refusal naming gpt-6-sol as refused and exactly gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna as served, and no credential file is read. (refs §5.4)

### Refusal without a model cache

Given no ~/.codex/models_cache.json and the same stand-in codex, when a phase routed to gpt-6-sol runs, then the phase fails with a phax refusal naming gpt-6-sol and saying the served models could not be read, with the cache path. (refs §5.5)

### Setup brings catalog additions into an existing file

Given a providers.json written before the refresh, with mistral-vibe enabled and claude-code disabled, when `phax agent setup providers --write` runs, then the file lists claude-fable-5-2 first in claude-fable, mistral-large-4-0 in mistral-large and every built-in Codex entry, mistral-medium-3.5 is deprecated, both enabled flags are unchanged, and `catalogAdded` names every id added. (refs §5.6)

### Every AA figure on one reading date

Given the refreshed docs/model-catalog.md, when its active anchors, cost table and default justifications are read, then every AA Intelligence Index figure behind them names Intelligence Index v5.0.2 and the same reading date, Mistral Large 4's anchors cite its FrontierCode-AA 2.0 figures from that reading with its Intelligence Index, Coding Agent Index and ECI scores beside them, and deprecated spokes keep their recorded basis. (refs §5.7, §5.22)

### Fable 5.2 is the current Fable

Given the refreshed catalog, when `phax agent resolve --model fable --effort high` runs, and `phax plans lint` checks a phase naming claude-fable-5-2 at each effort Claude Code's table lists, then the concrete model is claude-fable-5-2, and lint accepts every such effort. (refs §5.8)

### plans lint accepts Large 4 at its efforts

Given the refreshed catalog, when `phax plans lint` checks phases naming mistral-large-4-0 at low, medium, high, off, xhigh and max, then low, medium and high pass, and off, xhigh and max fail naming the supported efforts low, medium, high. (refs §5.9)

### A real Vibe session at each catalogued effort

Given Vibe installed and signed in, when the real e2e runs a Vibe session on mistral-large-4-0 at low, medium and high, then each exits 0, and each export records the level asked for under config.models.mistral-large-4-0.thinking. (refs §5.9)

### A one-phase run on Large 4

Given mistral-vibe enabled and a one-phase plan naming mistral-large-4-0 at high, when `phax run` completes the phase, then the run record names provider mistral-vibe, model mistral-large-4-0, effort high, relationship exact, and the cost Vibe reported. (refs §5.10)

### Large 4 falls back to Haiku 5.5

Given mistral-vibe and codex-cli disabled and claude-code enabled, when `phax agent resolve` runs for mistral-large-4-0 at low, medium and high, then each resolves to claude-code as claude-haiku-5-5 at the same effort, through an edge whose relation is downgrade (the resolution states it from the spoke's side, as upgrade). (refs §5.11, §5.17)

### No current Claude request reaches Large 4

Given mistral-vibe enabled and first in priority, with allowDowngrade true, when `phax agent resolve` runs for every current Claude catalog entry at each of its efforts, then no resolution selects mistral-large-4-0. (refs §5.12)

### Large 4 stays by name

Given codex-cli and claude-code disabled, mistral-vibe enabled, and a request for a Codex model whose anchor sits on claude-haiku-5-5, when `phax agent resolve` runs for that request, then it does not select mistral-large-4-0: it is refused, naming codex-cli and claude-code as disabled. (refs §5.12, §5.17, §5.15)

### mistral-medium-3.5 is fallback-only

Given the refreshed catalog with mistral-vibe enabled and first in priority, when `phax plans lint` checks a phase naming mistral-medium-3.5, and `phax agent resolve --model claude-haiku-4-5-20251001 --effort none` runs, then lint fails saying the model is deprecated and offers mistral-large-4-0 among the alternatives, and the resolution does not select mistral-medium-3.5. (refs §5.13)

### A Mistral job reaches Codex through its Claude anchor

Given mistral-vibe disabled, codex-cli enabled and before claude-code in providerPriority (the default), claude-code enabled or disabled, and review.code.model set to mistral-large-4-0 at an effort whose anchor on claude-haiku-5-5 has a Codex link, when a headless code review runs, and `phax agent resolve` runs for the same model and effort, then the review runs on codex-cli as that linked Codex model, no vibe or claude process is started, and both the review record and the resolve output name mistral-large-4-0, the anchor claude-haiku-5-5 at that effort, the selected Codex model, and the relationship of each step. (refs §5.17, §5.18, §5.14)

### Priority order picks Claude when it comes first

Given mistral-vibe disabled, codex-cli and claude-code enabled, and claude-code before codex-cli in providerPriority, when `phax agent resolve` runs for mistral-large-4-0 at high, then it selects claude-code as claude-haiku-5-5 at high, not the linked Codex model. (refs §5.17)

### A job configured on Mistral with nothing enabled to serve it

Given mistral-vibe and claude-code disabled, codex-cli disabled (or without a link from claude-haiku-5-5 at high), and review.code.model set to mistral-large-4-0 at high, when a headless code review runs, and `phax agent resolve --model mistral-large-4-0 --effort high` runs, then both exit non-zero before any agent starts, naming mistral-large-4-0 @ high, each disabled provider along its anchor path, and the "enabled" setting in ~/.phax/providers.json. (refs §5.15, §5.14)

### A disabled claude-code never runs

Given claude-code disabled, codex-cli enabled, and a request for claude-opus-5-5 at high, which has no Codex route, when each routed job (phase, fix loop, handoff, code review, compliance, headless authoring and revise, decide verdicts, extraction where it routes) resolves that request, then every one refuses before starting an agent, and no claude process is started. (refs §5.14, §5.15)

### Claude stays the fallback while enabled

Given mistral-vibe and codex-cli disabled, claude-code enabled, and review.code.model set to mistral-large-4-0 at high, when a headless code review runs, then it runs on claude-code as claude-haiku-5-5 at high, and the record names the substitution through the edge whose relation is downgrade. (refs §5.16, §5.11, §5.18)

### Defaults re-checked on the reading date

Given the refreshed catalog, when docs/model-catalog.md §4 is compared with the built-in defaults in code, then each default job row names the reading date, its pick, the previous value and a justification on that read, and each built-in default equals its row's pick. (refs §5.19)

### The planner sees the new ids

Given the refreshed catalog, when `pnpm gen:model-catalog` runs, then the rendered table lists claude-fable-5-2 (active), mistral-large-4-0 (by-name) and mistral-medium-3.5 (deprecated), the phase policy names only Claude models, and the drift check passes. (refs §5.20)

### Real e2e pairs every account serves

Given the refreshed catalog and a free account serving only gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna, when the Codex suite's pair is resolved with codex-cli forced first, and the Vibe suite's pair is read, then the Codex pair selects a Codex model the free account serves, the Vibe pair is mistral-large-4-0 at low, named directly, and each pair's comment states its reason (for Vibe: no Claude pair routes to Large 4). (refs §5.21)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-codex-served — How does phax route only to the Codex models the operator's account serves?

- declare-via-setup — The operator's providers.json lists the served openai-gpt models; `phax agent setup providers --write` fills them from the model cache, and preflight names an unlisted catalogued model — abandons: freshness: an account that changes tier, or a cache Codex refreshes, goes unseen until the operator re-runs setup
- cache-at-routing — Read the model cache each time phax routes — abandons: determinism: the same plan and config resolve differently with the state of another tool's cache, which may be stale or absent, and phax reads outside its home on every run
- refusal-only — Leave routing as is and turn Codex's refusal into a phax refusal naming the served models — abandons: the run itself: a free-account Codex phase still starts and fails, instead of routing to a served model or to the next provider

Recommendation: declare-via-setup — phax stays a deterministic local CLI, and the served set lives in the file the operator already owns, with no new field. A stale list costs one re-run of setup, and preflight's refusal names that command. A stale cache read at routing time would instead change routing silently. This spec's requirements on served models are written for this option.

Decision: refusal-only — by operator (Rémy Loubradou), 2026-12-01
Why: In this spec, routing does not change: Codex's refusal of a model the account does not serve becomes a clear phax refusal naming the refused model and the models the account serves (read from Codex's model cache when present, never its credentials), so phax works with no setup step. Declaring the served models through `phax agent setup providers --write` (the declare-via-setup option) is a later step, recorded in NEXT_STEPS, not this spec. Every new Codex model is catalogued, served by the operator's account or not. Advocate: The strongest case for declare-via-setup: a free-account run would never start a phase on a model its account refuses, and preflight would say so before any work. Principles: S3, C1. Reversibility: cheap. Revised: title, productGoal, terminology, requirements, surface, nonGoals, acceptanceCriteria, planningNote, docsPage.

### q-codex-uncalled-efforts — Which efforts does the catalog list for Codex models the operator's account cannot call (gpt-6-sol, gpt-6-astra and gpt-5.5 on a free account)?

- bundled-levels-marked — List the bundled catalog's levels, marked in the decision record as read, not confirmed by a real call — abandons: the rule that a real call settles an effort: a paying account may meet a level the API refuses
- called-levels-only — Catalog a Codex model only once a real call confirms its levels — abandons: Sol, Astra and GPT-5.5 for every paying account, because no real call is possible from this machine's free account

Recommendation: bundled-levels-marked — The bundled catalog is OpenAI's own word for its client, and the codex binary the operator runs is built from it. A level the API later refuses fails one phase loudly. Dropping three models fails every paying operator silently. The served models are still confirmed by a real call.

Decision: bundled-levels-marked — by operator (Rémy Loubradou), 2026-12-01
Why: The bundled catalog is OpenAI's own word for its client, and the codex binary the operator runs is built from it. A level the API later refuses fails one phase loudly. Dropping three models fails every paying operator silently. The served models are still confirmed by a real call. Advocate: The strongest case for called-levels-only: the catalog would never claim a level that no call has shown the API to accept. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-unscored-anchors — What happens to an edge whose end AA v5.0.1 does not score at the reading date (for example gpt-5.5, Sonnet 5 under Luna, or Sonnet 4.6)?

- reanchor-scored — Re-anchor every active Codex spoke to the closest Claude entry the read scores; deprecated spokes keep their recorded basis, fallback only; Mistral rests on the ECI as settled — abandons: an anchor to a still-served Claude entry the read cannot place, such as Luna ↔ Sonnet 5, which may be the truer peer; the Codex e2e pair may move with it
- keep-old-scale — Keep such an edge on its old basis, marked old-scale — abandons: the operator's rule for this refresh: every anchor on one scale

Recommendation: reanchor-scored — The point of this refresh is one comparable scale. An edge kept on an old score repeats the fault being fixed. A deprecated spoke's edge is fallback-only and never chosen hub-first, so keeping its basis compares nothing.

Decision: reanchor-scored — by operator (Rémy Loubradou), 2026-12-01
Why: The point of this refresh is one comparable scale. An edge kept on an old score repeats the fault being fixed. A deprecated spoke's edge is fallback-only and never chosen hub-first, so keeping its basis compares nothing. Advocate: The strongest case for keep-old-scale: an old but direct comparison may name a truer peer than the closest entry the new read happens to score. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-ml4-anchor — Which Claude entry anchors Mistral Large 4's efforts?

- sonnet-4-6 — claude-sonnet-4-6, straight across (low/medium/high → same effort), equivalent on the ECI tie — abandons: a good fallback: a Large 4 request falling back to Claude runs on Sonnet 4.6, at $3/$15 against Sonnet 5.5's $2/$10, and weaker
- sonnet-5-5-low — claude-sonnet-5-5 low for Large 4 high (26 = 26 on AA v5.0.1) — abandons: explicit routing: with Vibe first in the default priority, every Sonnet 5.5 low phase reaches Large 4 as equivalent, against the operator's settled point 1

Recommendation: sonnet-4-6 — Nobody names Sonnet 4.6 any more, so routing to Large 4 stays explicit in practice, as settled. Fallback is the rare case, and its cost is visible in the record.

Decision: sonnet-5-5-low — by operator (Rémy Loubradou), 2026-12-01
Why: Mistral Large 4 `high` is `equivalent` (not a downgrade) to claude-sonnet-5-5 `low`: 26 = 26 on AA v5.0.1. Its `low` and `medium` are placed below on the same read. The operator accepts that, with Vibe first in the priority, a Sonnet 5.5 `low` request may run on Large 4 by equivalence: this revises the Mistral brief's settled point 1 (explicit routing only), which the spec states as revised by this decision. Advocate: The strongest case for sonnet-4-6: routing to Large 4 stays explicit in practice, and the anchor follows the ECI, the one axis comparable across generations. Principles: E0, C1. Reversibility: cheap. Revised: context, productGoal, requirements, surface, nonGoals, acceptanceCriteria, planningNote, docsPage.

### q-medium-3-5 — What becomes of mistral-medium-3.5?

- deprecate — Deprecate it: kept, never deleted, its edges fallback-only — abandons: Vibe's off level, the only Mistral route for a Haiku 4.5 none request, and the Vibe e2e pair that rides on it
- keep-reanchored — Keep it active, re-anchored on the ECI (high → Haiku 4.5) — abandons: a single Mistral spoke: two active Mistral models, and a rule this spec would have to add for which one a hub request picks

Recommendation: deprecate — The real calls show that Large 4 serves cheap levels (low, medium), so the condition in the Mistral brief holds. Its high edge to Sonnet 4.6 overstates it (ECI 141.6 against 152.9). The e2e loses its off pair, so the Vibe suite moves to a pair routing to Large 4.

Decision: deprecate — by operator (Rémy Loubradou), 2026-12-01
Why: The real calls show that Large 4 serves cheap levels (low, medium), so the condition in the Mistral brief holds. Its high edge to Sonnet 4.6 overstates it (ECI 141.6 against 152.9). The e2e loses its off pair, so the Vibe suite moves to a pair routing to Large 4. Advocate: The strongest case for keep-reanchored: it keeps the only Mistral route for a Haiku 4.5 none request. Principles: S1, S7. Reversibility: cheap. Revised: none.

### q-ml4-off — Does Large 4 list the off effort?

- leave-out — Leave it out: Vibe's own table omits it — abandons: a cheap no-reasoning level on Large 4, which matters once mistral-medium-3.5's off route to Haiku 4.5 none is deprecated
- list-off — List it, anchored to Haiku 4.5 none as Medium 3.5's off is today — abandons: a level that rests on an API leniency Mistral may close without notice, and that nothing shows disables reasoning beyond a shorter answer

Recommendation: leave-out — The model's publisher does not list off. A level phax cannot show does what its name says would put a false effort in run records. Haiku 4.5 none keeps its Claude route.

Decision: leave-out — by operator (Rémy Loubradou), 2026-12-01
Why: The model's publisher does not list off. A level phax cannot show does what its name says would put a false effort in run records. Haiku 4.5 none keeps its Claude route. Advocate: The strongest case for list-off: a real call showed the API accepts it, and it would give Mistral a no-reasoning level. Principles: S1, C2. Reversibility: cheap. Revised: none.

### q-disabled-provider — What does phax do with a request whose serving provider is disabled?

- claude-while-enabled — claude-code stays the terminal fallback only while it is enabled; with nothing enabled to serve the request, refuse — abandons: running at all for an install with claude-code disabled and a gap in its edges, and the Mistral brief's wish that a Mistral-configured job be refused rather than run on Claude while Claude is enabled
- refuse-when-requested-disabled — Refuse whenever the requested model's own provider is disabled, even with claude-code enabled — abandons: the fallback AGENTS.md promises ('Claude Code is the default and fallback'), and the one preflight already allows phases through an edge
- warn-and-substitute — Keep today's fallback and print the substitution as a warning — abandons: the meaning of the operator's switch: a disabled provider, Claude included, still runs

Recommendation: claude-while-enabled — Of the three, only this option makes `enabled` true for every provider while keeping the documented fallback. When Vibe is disabled and Claude is enabled, a Mistral job runs on its Claude anchor, and the record names the relationship. That is honest and is the rule preflight already applies to phases. The refusal acceptance criteria are written for this option.

Decision: claude-while-enabled — by operator (Rémy Loubradou), 2026-12-01
Why: Of the three, only this option makes `enabled` true for every provider while keeping the documented fallback. When Vibe is disabled and Claude is enabled, a Mistral job runs on its Claude anchor, and the record names the relationship. That is honest and is the rule preflight already applies to phases. The refusal acceptance criteria are written for this option. Advocate: The strongest case for refuse-when-requested-disabled: a job configured on a disabled provider would never run anywhere else without the operator saying so. Principles: S1, S3. Reversibility: cheap. Revised: none.

### q-mistral-family — Which family holds Mistral Large 4?

- new-family — A new mistral-large family; a Mistral id that is not catalogued falls to the family whose first entry is active — abandons: a closed family list: one more family literal in routing and run records, and docs/model-routing.md grows a row
- join-medium — Prepend it to mistral-medium — abandons: an honest family name: a Large model in the Medium family, and the medium alias would resolve to Large 4

Recommendation: new-family — It is a different model line. A family's first active entry is what an alias resolves to, so mixing the two lines would make `mistral-medium` mean Large. The new literal is explicit per variant, as the schema policy wants.

Decision: new-family — by operator (Rémy Loubradou), 2026-12-01
Why: It is a different model line. A family's first active entry is what an alias resolves to, so mixing the two lines would make `mistral-medium` mean Large. The new literal is explicit per variant, as the schema policy wants. Advocate: The strongest case for join-medium: no new family literal enters routing or run records. Principles: S1, E0. Reversibility: costly. Revised: none.

### q-ml4-code-placement — On which measure is Mistral Large 4 placed, and which Claude entry anchors it?

- frontiercode-haiku — Place Large 4 on FrontierCode-AA 2.0: anchor claude-haiku-5-5, efforts straight across (low, medium, high), relation downgrade; no equivalent edge, so no Claude request reaches Large 4 by equivalence and Large 4 runs by name only — abandons: the q-ml4-anchor route by which a Sonnet 5.5 low request could run on Large 4, which costs less than Sonnet 5.5
- intelligence-sonnet-low — Keep the q-ml4-anchor verdict: Large 4 high equivalent to Sonnet 5.5 low on the Intelligence Index — abandons: a placement on code writing: a Sonnet 5.5 low phase would run on a model that writes code at about half Sonnet 5.5's level on FrontierCode
- coding-agent-haiku-max — Place Large 4 on the Coding Agent Index composite: medium equivalent to Haiku 5.5 max (29.61 against 29.59) — abandons: the same placement on code writing: the composite is carried by question answering, and Haiku 5.5 max would run on a model below it on FrontierCode

Recommendation: frontiercode-haiku — phax's jobs write code. FrontierCode-AA 2.0 is the component that measures it, and on it Large 4 sits in Haiku 5.5's class, below it. This question supersedes the placement decided in q-ml4-anchor; the body follows this recommendation.

Decision: frontiercode-haiku — by operator (Rémy Loubradou), 2026-12-02
Why: Decided by the operator on 2026-12-02 after reading the components of AA's Coding Agent Index: Large 4's composite is carried by question answering (SWE-Atlas-QnA-AA), while on FrontierCode-AA 2.0, the component that measures writing code, it scores 20 at high against 39 for Sonnet 5.5 max and 23 for Haiku 5.5 max. phax's jobs write code, so Large 4 is anchored on Haiku 5.5, straight across, as downgrade, and is reached by name only. This supersedes the placement of q-ml4-anchor. Advocate: The strongest case for intelligence-sonnet-low: it keeps the placement on the same scale as the other anchors, where Large 4 high ties Sonnet 5.5 low, and lets a Sonnet 5.5 low request run on a model that costs less. Principles: S1, E0. Reversibility: cheap. Revised: none.

### q-ml4-by-name-route — Today a hub request takes a downgrade edge whenever allowDowngrade is true (as Sonnet 5.5 high reaches gpt-6-sol). How are Large 4's downgrade edges kept from carrying a Claude request to it, while still serving its fallback to Haiku 5.5?

- status-by-name — A third catalog status for an entry reached by name only: hub → spoke routing skips it as it skips a deprecated entry, while preflight and the spoke → hub fallback accept it — abandons: a two-value status: every providers.json, the planner table, setup and the docs learn a third value, and mistral-large-4-0 is no longer plain active
- downgrade-never-hub-first — No hub → spoke route ever follows a downgrade edge, whatever allowDowngrade says — abandons: the Sol routes on downgrade edges (Sonnet 5.5 at low, high, xhigh and max to Codex), and allowDowngrade's meaning, which this spec keeps
- built-in-list — A fixed list in phax of spokes reached by name only, outside the catalog and the routing file — abandons: visibility: neither providers.json nor model-routing.json says how the entry routes, and a second mechanism stands beside deprecated status

Recommendation: status-by-name — It states the rule on the entry itself, as an explicit enum value, and reuses the skip that deprecated entries already get, with no new field. The other two either change Codex routing, which this spec does not touch, or hide the rule in code where the operator cannot see it.

Decision: status-by-name — by operator (Rémy Loubradou), 2026-12-02
Why: Decided by the operator on 2026-12-02. The rule reads on the entry itself, in providers.json, as an explicit enum value, and reuses the skip that deprecated entries already get on hub-to-spoke routing; preflight and the spoke-to-hub fallback accept the entry. This settles the plan's q-ml4-hub-first, which the revised plan drops. Advocate: The strongest case for downgrade-never-hub-first: it adds no status value, and one general rule would keep every request from silently landing on a weaker model. Principles: S1, E0. Reversibility: costly. Revised: none.

### q-anchor-before-priority — When a spoke request's provider is disabled and both claude-code and another spoke linked from its anchor are enabled, does the Claude anchor come first even when that spoke's provider precedes claude-code in providerPriority (as codex-cli does by default)?

- anchor-first — The Claude anchor always comes first while claude-code is enabled; another spoke is tried only when claude-code is disabled — abandons: providerPriority's order for this one case: an operator who put codex-cli before claude-code still gets Claude for a disabled Mistral request
- priority-order — Walk providerPriority: the first enabled provider reachable along the anchor path wins, Claude or spoke — abandons: the order the amendment states, and the anchor as the honest fallback: with the default priority, a disabled Mistral request goes to Codex through two edges before Claude, the model it is anchored on

Recommendation: anchor-first — The amendment states this order, and the anchor is the one edge measured for the request. A second edge stacks two placements, so it should serve only when the anchor's own provider cannot. A priority list already lets an operator order providers for requests that name nothing; a disabled spoke's request names one.

Decision: priority-order — by operator (Rémy Loubradou), 2026-12-02
Why: Decided by the operator on 2026-12-02: providerPriority keeps its meaning for a disabled spoke's request too. The first enabled provider reachable along the anchor path, in providerPriority order, wins, Claude or spoke; with the default priority a disabled Mistral request goes to Codex through its Claude anchor before Claude itself. The resolution and the records still name the path and each step's relationship (§5.18), so the substitution stays visible. Advocate: The strongest case for anchor-first: the anchor is the one edge measured for the request, so Claude on that anchor is the honest substitute, and a second edge stacks two placements. Principles: C1, E0. Reversibility: cheap. Revised: context, productGoal, terminology, requirements, surface, acceptanceCriteria, planningNote, docsPage.

## 10. Implementation-planning note

Settled:

- Routing to mistral-large-4-0 is explicit, with no exception: a phase or a configured job names it, and no request for a current Claude model reaches it by equivalence. The amendment of 2026-12-02 restores the Mistral brief's settled point 1 and withdraws the Sonnet 5.5 low route that q-ml4-anchor had opened.
- Mistral Large 4 is placed on FrontierCode-AA 2.0, the code-writing component (§4 of the reading): 20 at high and 18 at medium, against Haiku 5.5 max 23, GPT-6 Luna in Codex 24 and Sonnet 5.5 max 39. It anchors claude-haiku-5-5, efforts straight across (low, medium, high), relation downgrade. Its Intelligence Index v5.0.2 (high 26.12), Coding Agent Index v2.1 (high 40.59) and ECI (154.60, CI 151.88–157.42) scores are recorded beside it as documentation.
- mistral-large-4-0 carries the catalog status by-name (q-ml4-by-name-route). Hub → spoke routing and the anchor path skip it, as they skip a deprecated entry; preflight and the spoke → hub fallback accept it.
- The spoke → Claude anchor → spoke path stays (amendment of 2026-12-02, settling the plan's q-spoke-to-spoke). A request whose provider is disabled goes to the first enabled provider in providerPriority order reachable along that path, claude-code on the anchor or another spoke linked from it, else to the refusal (q-anchor-before-priority). With the default priority, Codex comes before Claude; this narrows the q-disabled-provider rationale, under which a Mistral job ran on its Claude anchor whenever Claude was enabled.
- AA's Intelligence Index v5.0.2 places every other anchor (Codex and the Claude hub, as q-unscored-anchors decided), compared only within one read.
- Mistral Large 4's served efforts come from the real calls of 2026-11-24: low, medium and high are served; xhigh and max get HTTP 400; off is accepted but omitted from Vibe's table.
- Sources and method follow docs/model-catalog.md: §1 sources, §3 anchor rules (efforts straight across, ultra → max, ultracode never anchored, equivalent within about one point), §4 cost rule, §5 checklist, §6 log row.
- The installed clients are the ground truth: codex 0.165.0's bundled catalog and the installed claude binary's embedded table, both read and never run for this purpose.
- providers.json and model-routing.json gain no field. Routing does not depend on what the Codex account serves, and every picker-visible Codex model is catalogued.
- PHASE_MODEL_POLICY keeps naming Claude models only. Plan extraction and decide stay on Claude, as hard-coded today.

Left open:

- The shape in which `phax agent resolve` and the records name the anchor path (the anchor and each step's relationship). It must be a required field, explicit per variant (direct, or through an anchor), not only the Reason line.
- The exact anchors and relations other than Large 4's, and the default picks. They follow from the reading date's figures under the catalog's rules.
- Claude Fable 5.2's efforts, pricing tier and alias position, and whether Fable 5.1, Sonnet 5, Sonnet 4.6, Haiku 4.5 and Opus 4.8 stay active. These follow the installed Claude Code table.
- The exact wording, exit code and JSON spelling of the refusals and of setup's new output key. They are indicative in §6.

Constraints:

- Facts the plan must obtain, and how. (1) codex 0.165.0 bundled catalog: locate the installed codex's binary and search it for `"slug": "`; record per slug the supported reasoning levels, visibility, upgrade and minimal_client_version. Do not run it, and do not npm-pack a downloaded copy. (2) The served set: read ~/.codex/models_cache.json (slugs and visibility only); never read ~/.codex/auth.json or any credential. (3) The Codex efforts the API accepts: a real call per catalogued level of each served model, `codex exec --model <slug> -c model_reasoning_effort="<level>" "Reply with the single word OK."`, run deliberately by the operator or the real e2e; levels of unserved models are recorded as read from the bundled catalog only. (4) Claude Fable 5.2: the installed claude binary's embedded table (efforts from xhigh_effort/max_effort, pricing tier, latest_per_family) and Anthropic's model page for prices. (5) AA Intelligence Index v5.0.2 per effort for every catalogued Claude, Codex and Mistral model, and the Coding Agent Index v2.1, all on one reading date. (6) Epoch ECI for mistral-large-4-0 and its Claude neighbours, from epoch.ai/data/eci_scores.csv. (7) FrontierCode-AA 2.0 per row for the Claude Code, Codex and Mistral Vibe harnesses, now in §4 of docs/research/catalog-reading-2026-12-01.md.
- Today a hub request takes a downgrade edge when allowDowngrade is true, and takes its anchor's nearest-effort edge when no exact one exists. Neither may carry any current Claude request, or any other spoke's request through its anchor, to mistral-large-4-0. Large 4's edges still serve its fallback to claude-haiku-5-5. Codex routing on downgrade edges is unchanged.
- A disabled provider never runs, along the anchor path included: the walk of providerPriority skips a disabled provider and a by-name entry, and the refusal names every disabled provider the path met.
- The codex refusal to recognise reads "The '<model>' model is not supported when using Codex with a ChatGPT account." Tests use a stand-in codex, never the real API.
- Real-provider checks run only under `pnpm test:e2e:real`, deliberately. Unit tests never reach a provider API, codex or vibe.
- The plan may split into more than one run. Suggested: (1) catalog data and the decision record (Codex re-read, Fable 5.2, Large 4 entry, family and anchor, mistral-medium-3.5 status, every active anchor on the reading date, planner table); (2) routing behaviour (Codex effort straight across or refused, the clear refusal of an unserved model, setup bringing catalog additions into an existing file, Large 4 by name only, the anchor path of a disabled spoke and its record, a disabled provider never runs); (3) a closing step that re-points the built-in defaults by cost (code review, compliance, plan adjustment, extraction, decide, authoring, verdicts) and adds the refresh-log row. A default that moves needs that closing step.
- Record in NEXT_STEPS the later step: declaring the served Codex models through `phax agent setup providers --write`.
- New persisted values are explicit per variant (the mistral-large family literal, the by-name status, the anchor path in run, review and authoring records) and required, with no back-compat shims. docs/upgrading.md says that mistral-medium-3.5 is deprecated, that setup now brings catalog entries into an existing file, that Mistral Large 4 is reached by name only, and which record formats changed.
- The real e2e's Codex suite keeps a pair that any ChatGPT account tier serves, and says so beside it. The Vibe suite moves off Haiku 4.5 none, since mistral-medium-3.5 is deprecated, and names mistral-large-4-0 directly at low, since no Claude pair routes to it.
- Docs to update: docs/model-catalog.md §1–§6, docs/model-routing.md (new family, by-name status, both refusals, Large 4 by name only with its FrontierCode placement, the anchor path of a disabled spoke and its priority order, terminal fallback only while enabled), the README's Vibe and Codex sections, the model-routing skill's worked examples, and docs/upgrading.md.
- Out of scope: everything in docs/briefs/single-provider.md.

## 11. Docs page

Page: docs/model-routing.md

Reader: An operator choosing which providers phax may run on, deciding when to name Mistral Large 4, and reading why a model was refused or substituted

Example: Mistral Large 4 runs only when a plan or job names it: no Claude request reaches it. On code writing it sits below Haiku 5.5, so its Claude anchor is claude-haiku-5-5 at the same effort (downgrade). When Vibe is disabled, providerPriority picks among the providers that anchor leads to.

| Measure (reading 2026-12-01) | Mistral Large 4 | Claude neighbour |
| FrontierCode-AA 2.0 (writing code) | high 20, medium 18 | Haiku 5.5 max 23, Sonnet 5.5 max 39 |
| AA Intelligence Index v5.0.2 (model alone) | high 26.12 | Sonnet 5.5 low 25.60 |
| AA Coding Agent Index v2.1 (composite) | high 40.59 | — |

$ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe disabled; codex-cli and claude-code enabled, default priority
Through anchor:   claude-haiku-5-5 @ high (upgrade)
Selected provider: codex-cli
Concrete model:   gpt-6-luna

✗ codex refused gpt-6-sol: your Codex account does not serve it
  served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (~/.codex/models_cache.json)

$ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe, claude-code and codex-cli disabled
✗ mistral-large-4-0 @ high cannot run: no enabled provider serves it
  mistral-vibe serves it, and is disabled
  claude-code, its fallback (claude-haiku-5-5 @ high), is disabled
  codex-cli, linked from claude-haiku-5-5 @ high, is disabled
  Enable one with "enabled": true under "providers" in ~/.phax/providers.json

## 12. Decision log

- 2026-12-01 q-codex-served decided refusal-only — operator (Rémy Loubradou) — revised 9 sections
- 2026-12-01 q-codex-uncalled-efforts decided bundled-levels-marked — operator (Rémy Loubradou)
- 2026-12-01 q-unscored-anchors decided reanchor-scored — operator (Rémy Loubradou)
- 2026-12-01 q-ml4-anchor decided sonnet-5-5-low — operator (Rémy Loubradou) — revised 8 sections
- 2026-12-01 q-medium-3-5 decided deprecate — operator (Rémy Loubradou)
- 2026-12-01 q-ml4-off decided leave-out — operator (Rémy Loubradou)
- 2026-12-01 q-disabled-provider decided claude-while-enabled — operator (Rémy Loubradou)
- 2026-12-01 q-mistral-family decided new-family — operator (Rémy Loubradou)
- 2026-12-02 q-ml4-code-placement decided frontiercode-haiku — operator (Rémy Loubradou)
- 2026-12-02 q-ml4-by-name-route decided status-by-name — operator (Rémy Loubradou)
- 2026-12-02 q-anchor-before-priority decided priority-order — operator (Rémy Loubradou) — revised 8 sections
