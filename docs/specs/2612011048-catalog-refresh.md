---
status: Draft
date: 2026-12-01
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Catalog refresh: Codex, Claude Fable 5.2 and Mistral Large 4 on one AA v5.0.1 read, models the account serves, and a disabled provider that never runs

## 1. Context

On 2026-12-01 the operator chose to treat two briefs as one subject: the Codex catalog refresh (2026-11-30) and Mistral Large 4 (2026-11-24). The operator's note adds a third part: re-reading the Claude hub on Artificial Analysis Intelligence Index v5.0.1, together with Claude Fable 5.2.

The catalog today (src/domain/routing/defaults.ts, docs/model-catalog.md):
- Claude Code (the hub). claude-fable-5-1 is first in claude-fable, so `fable` resolves to it. claude-fable-5-2 is absent. Every AA figure in the decision record is on the 2026-09-23 scale or older. AA has since re-scaled again (v5.0.1): Sonnet 5.5 went from 36/41/47/52/56 to 26/31/42/50/55, and Haiku 5.5 now reads 19/25/30/35/36. Fable 5.2 scores 65 at max.
- Codex. The entries were last read on 2026-09-23 from the bundled catalog of codex 0.156.1. They are gpt-6-sol, gpt-6-luna, gpt-6-astra and gpt-5.5 (active) and gpt-5.6-luna/terra/sol (deprecated). The installed codex is 0.165.0. Since #282 (2026-11-30), routing's choice reaches Codex. When phax starts codex, it maps the effort: off and low become low; high, xhigh and max become high ('Codex does not accept xhigh'); anything else, such as ultra, becomes medium. The catalog, meanwhile, lists xhigh, max and ultra for the GPT-6 models.
- Accounts. On this machine a free ChatGPT account serves only gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna. They are listed in ~/.codex/models_cache.json, where gpt-reserve and codex-auto-review are hidden. Codex refuses gpt-6-sol and gpt-5.5 with "The '<model>' model is not supported when using Codex with a ChatGPT account."
- Mistral Vibe. There is one entry, mistral-medium-3.5, with efforts off and high: off anchors claude-haiku-4-5-20251001 @ none, and high anchors claude-sonnet-4-6 @ high. Mistral Large 4 (`mistral-large-4-0`) is Vibe 3.1.3's default model. A real call per level on 2026-11-24 showed that the API serves low, medium and high, accepts off (which Vibe's own table omits), and answers HTTP 400 to xhigh and max. Its prices are $0.70 in, $2.10 out and $0.07 cached, per million tokens. On the Epoch Capabilities Index it scores 154.6 (CI 151.8–157.4), tied with Opus 4.5 151.9, Sonnet 4.6 152.9 and Opus 4.6 156.3. On AA v5.0.1 it scores 26 at high and 23 at medium. Today `phax plans lint` refuses it: 'model id "mistral-large-4-0" not found in catalog'.
- Routing. resolveModel skips a disabled provider in its priority loop. It then always falls back to claude-code, even when claude-code is disabled, and on a complete miss it defaults to claude-sonnet. Only plan phases are checked by preflight. When ~/.phax/providers.json exists it replaces the built-in catalog, and `phax agent setup providers --write` keeps that file's model lists. So a catalog addition never reaches an operator who already has the file.
- Real e2e. The Codex suite runs claude-sonnet-5 @ medium (→ gpt-6-luna). The Claude Code and Vibe suites run claude-haiku-4-5-20251001 @ none (→ Vibe's off on mistral-medium-3.5).

The operator's settled points from the Mistral brief (2026-11-24) carry over unchanged:
1. Explicit routing: a phase or a configured job names mistral-large-4-0, and a request for a current Claude model never reaches it by equivalence.
2. Level equivalence, not task equivalence: the edges place Large 4 honestly in the Claude 4.x generation.
3. Axes: the ECI decides which Claude generation and model anchors a Mistral spoke; AA's Intelligence Index places efforts, compared only within one read; the AA Coding Agent Index is the check in the harness.

Ground read:

- `docs/briefs/codex-catalog-refresh.md` — Codex brief (2026-11-30): stale Codex entries (last read codex 0.156.1, installed 0.165.0), the effort clamp, a free ChatGPT account that serves only gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna, the account-served open question, and the e2e pair.
- `docs/briefs/mistral-large-4.md` — Mistral brief (2026-11-24): Vibe 3.1.3 table and the real call per level (low/medium/high served, off accepted, xhigh/max HTTP 400), ECI/AA/Coding Agent/Terminal-Bench placement, the operator's three settled points, and four §9 choices.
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

1. Mixed scales. Every AA-based anchor and cost figure rests on a scale AA has since replaced. Comparing them with a v5.0.1 figure, such as Large 4's 26 or Fable 5.2's 65, compares two scales. The newest Claude model, Fable 5.2, cannot be named.
2. Stale Codex data. The Codex ids, ladders and statuses date from 0.156.1. When a phase asks for xhigh, max or ultra, phax silently runs codex at high or at medium. The run record then names an effort the model never ran at.
3. Unserved Codex models. phax does not know which models the operator's account serves. On a free account, routing sends most anchors (everything Sol-anchored, including the planner's default Sonnet 5.5 @ medium) to a model Codex refuses after the phase has started.
4. Mistral Large 4 is missing. A plan cannot name the Mistral model the operator chose and already uses outside phax. Meanwhile mistral-medium-3.5's high edge claims Sonnet 4.6 level, which overstates it: it scores 141.6 on the ECI against Sonnet 4.6's 152.9.
5. A disabled provider still runs. A job configured on Mistral with Vibe disabled runs on Claude without an error. It also runs on Claude when claude-code is the provider the operator disabled. The `enabled` switch does not mean what it says.
6. New entries never reach an existing providers.json. An operator who already has that file would see none of this refresh, because setup keeps the file's model lists.

## 3. Product goal

After one refresh, phax's catalog states what each provider really serves, read on one date. The data comes from the installed clients: Codex 0.165.0's bundled catalog, Claude Code's embedded table, and real calls where only a call can tell. Cross-provider anchors use one AA v5.0.1 read, plus the ECI for Mistral's generation. Codex runs at exactly the effort routing chose, or refuses. Routing sends work only to models the operator's account serves. Mistral Large 4 is reachable by name. A provider the operator disabled never runs anything. The built-in defaults are then re-pointed by cost on the refreshed data.

> phax runs only what the operator enabled and the provider serves, at the level it recorded, on figures read on one scale.

## 4. Terminology

- **Claude hub, spoke, edge** — Claude entries are the hub. A Codex or Mistral entry is a spoke. An edge maps a spoke at one effort to a Claude entry at one effort with a relation (equivalent, upgrade or downgrade), stated hub-centric as today.
- **Anchor** — The Claude entry and effort a spoke's edge points to.
- **Reading date** — The single date on which every Artificial Analysis figure of this refresh is read: Intelligence Index v5.0.1 per effort, and Coding Agent Index v2.1. It is recorded once in the decision record.
- **Bundled catalog** — The model list compiled into the installed codex binary (0.165.0), read by searching the binary for `"slug": "`. Per slug it gives supported reasoning levels, visibility, an upgrade pointer and the minimal client version. The binary is read, never run, and never downloaded for this purpose.
- **Model cache** — ~/.codex/models_cache.json, Codex's own list of the slugs the signed-in account serves. It contains no credentials. It may be stale or absent.
- **Served model** — A catalogued Codex model that the model cache lists with a visibility other than hidden.
- **Real call** — One deliberate invocation of a provider CLI at one effort, run by the operator or by the real e2e (`pnpm test:e2e:real`), never by a unit test. Only a real call settles which efforts a provider's API accepts.
- **Terminal fallback** — claude-code, the provider routing falls back to when no provider in the priority list serves a request.
- **Disabled provider** — A provider whose `enabled` is false in the effective providers.json (the operator's file, or the built-in catalog when there is none).
- **Built-in default** — A model and effort phax uses for its own jobs when phax.json names none: code review, plan adjustment, decide, compliance, plan extraction, headless authoring, decide verdicts. Also the planner's default phase assignment.

## 5. Functional requirements

### 5.1 Codex entries as the bundled catalog reads

The built-in catalog SHALL list, newest first, each slug that the installed codex 0.165.0's bundled catalog shows in its picker. Each slug SHALL carry the efforts confirmed for it, and the status deprecated when it has an upgrade pointer. Hidden slugs SHALL NOT be listed, and a previously catalogued id SHALL never be deleted.

### 5.2 Codex effort straight across

WHEN phax starts codex for a model at an effort that the model's catalog entry lists, THE system SHALL pass codex that same effort level, unchanged.

### 5.3 Codex effort without a counterpart

IF phax would start codex at an effort that the model's catalog entry does not list, or that has no Codex counterpart (none, off, ultracode), THEN the system SHALL refuse before starting codex, naming the model, the effort and the efforts the entry lists.

### 5.4 Served Codex models written by setup

WHEN `phax agent setup providers --write` runs and the model cache is readable, THE system SHALL write as codex-cli's models exactly the served models, in catalog order and with their catalog efforts and status, and report both the served ids and the catalogued ids left out.

### 5.5 No model cache

IF the model cache is absent or unreadable when `phax agent setup providers --write` runs, THEN the system SHALL leave codex-cli's model list as the file had it (the built-in list on a first write) and report that the served set could not be read, naming the path.

### 5.6 Catalog additions reach an existing providers.json

WHEN `phax agent setup providers --write` runs on an existing providers.json, THE system SHALL write every built-in catalog entry of the providers other than codex-cli with its built-in efforts and status. It SHALL keep each provider's enabled flag as the file had it, and report the ids it added.

### 5.7 Routing only to listed models

WHILE the effective providers.json does not list a catalogued model, THE system SHALL never select that model for a phase or a job, and SHALL continue to the next candidate as for any absent route.

### 5.8 Naming an unlisted catalogued model

IF a plan phase names a model that the built-in catalog lists but the operator's providers.json does not, THEN `phax plans lint` and the run-start preflight SHALL refuse the phase. The refusal SHALL name the file, the models it lists for that provider, and `phax agent setup providers --write`.

### 5.9 One scale for every AA figure

Every AA-based anchor, cost-table figure and default justification in the refreshed decision record SHALL come from the single reading date on Intelligence Index v5.0.1. Mistral anchors SHALL rest on the ECI as settled.

### 5.10 Claude Fable 5.2

The built-in catalog SHALL list claude-fable-5-2 first in claude-fable, with the efforts read from the installed Claude Code's embedded table, so that the `fable` alias resolves to it.

### 5.11 Mistral Large 4 entry

The built-in catalog SHALL list mistral-large-4-0 under mistral-vibe, in its own mistral-large family, with efforts low, medium and high, and status active.

### 5.12 Large 4 by name

WHEN a plan phase or a configured job names mistral-large-4-0 at a catalogued effort while mistral-vibe is enabled, THE system SHALL run it on mistral-vibe as mistral-large-4-0 at that effort and record the model, the effort and the cost.

### 5.13 No implicit route to Large 4

The system SHALL select mistral-large-4-0 by equivalence only for a request that names its Claude 4.x anchor, never for a request that names a Claude 5.x model.

### 5.14 mistral-medium-3.5 deprecated

The built-in catalog SHALL keep mistral-medium-3.5 with status deprecated, so that its edges serve fallback only and a plan naming it fails preflight as deprecated.

### 5.15 A disabled provider never runs

The system SHALL never start a phase, a fix loop, a handoff, or a routed job on a disabled provider. Routed jobs are headless authoring and revise, code review, compliance, decide verdicts, and decide and extraction where they route.

### 5.16 Refusal when nothing enabled serves

IF no enabled provider serves a request, including the terminal fallback, THEN the system SHALL refuse before starting any agent. The refusal SHALL name the request, each disabled provider that would have served it, and the providers.json setting that enables it.

### 5.17 Claude terminal fallback while enabled

WHILE claude-code is enabled, THE system SHALL keep it as the terminal fallback for a request that no earlier provider serves, and record the relationship of the substitution.

### 5.18 Defaults re-pointed by cost

WHEN the refreshed catalog and anchors are in place, THE decision record SHALL re-apply the cost rule to every built-in default and record the pick, the previous value and the justification on the reading date's figures. Each built-in default SHALL equal the recorded pick.

### 5.19 Planner catalog table

The planner's rendered catalog table SHALL list every catalog id, including claude-fable-5-2 and mistral-large-4-0, with its family, status and efforts. The planner's default phase policy SHALL name Claude models only.

### 5.20 Real e2e pairs every account serves

The real e2e's Codex suite SHALL run a Claude model and effort that route to a Codex model a free ChatGPT account serves. Its Vibe suite SHALL run a pair that routes to an active Mistral entry. Each pair SHALL state that reason beside it.

### 5.21 Decision record of the refresh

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

    $ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe and claude-code disabled
    ✗ mistral-large-4-0 @ high cannot run: no enabled provider serves it
      mistral-vibe serves it, and is disabled
      claude-code, its fallback (claude-sonnet-4-6 @ high), is disabled
      Enable one with "enabled": true under "providers" in ~/.phax/providers.json
    $ echo $?
    1

    $ phax review code   # review.code.model: mistral-large-4-0, same providers
    ✗ code review refused: mistral-large-4-0 @ high cannot run: no enabled provider serves it
      …same lines…

### cli: phax agent setup providers --write — indicative

Summary: Setup now writes only the Codex models your account serves, adds new catalog entries to an existing providers.json, and says what it left out.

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
      codex-cli: the account serves gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (~/.codex/models_cache.json)
      codex-cli: not served, left out: gpt-6-sol, gpt-6-astra, gpt-5.5
      added from phax's catalog: claude-fable-5-2, mistral-large-4-0

    $ phax agent setup providers --write --json
    {
      "write": true,
      …,
      "catalogAdded": ["claude-fable-5-2", "mistral-large-4-0"],
      "codexServed": {
        "kind": "read",
        "path": "/Users/me/.codex/models_cache.json",
        "served": ["gpt-6-luna", "gpt-5.6-terra", "gpt-5.6-luna"],
        "notServed": ["gpt-6-sol", "gpt-6-astra", "gpt-5.5"]
      }
    }

    With no cache: "codexServed": { "kind": "absent", "path": "/Users/me/.codex/models_cache.json" }

### config: ~/.phax/providers.json — indicative

Summary: Your providers.json now lists Mistral Large 4 in its own family, marks mistral-medium-3.5 deprecated, and lists only the Codex models your account serves.

before:

    "mistral-vibe": { "enabled": true, "executable": "vibe", "defaultAgent": "auto-approve",
      "families": {
        "mistral-medium": { "models": [ { "id": "mistral-medium-3.5", "efforts": ["off", "high"], "status": "active" } ] }
      } },
    "codex-cli": { "enabled": true, "executable": "codex",
      "families": { "openai-gpt": { "models": [
        { "id": "gpt-6-sol", "efforts": ["low", "medium", "high", "xhigh", "max", "ultra"], "status": "active" },
        { "id": "gpt-6-luna", "efforts": ["low", "medium", "high", "xhigh", "max"], "status": "active" },
        …
      ] } } }

after:

    "mistral-vibe": { "enabled": true, "executable": "vibe", "defaultAgent": "auto-approve",
      "families": {
        "mistral-large": { "models": [ { "id": "mistral-large-4-0", "efforts": ["low", "medium", "high"], "status": "active" } ] },
        "mistral-medium": { "models": [ { "id": "mistral-medium-3.5", "efforts": ["off", "high"], "status": "deprecated" } ] }
      } },
    "codex-cli": { "enabled": true, "executable": "codex",
      "families": { "openai-gpt": { "models": [
        { "id": "gpt-6-luna", "efforts": ["low", "medium", "high", "xhigh", "max"], "status": "active" },
        { "id": "gpt-5.6-luna", "efforts": ["low", "medium", "high", "xhigh", "max"], "status": "deprecated" },
        { "id": "gpt-5.6-terra", "efforts": ["low", "medium", "high", "xhigh", "max", "ultra"], "status": "deprecated" }
      ] } } }

### cli: phax plans lint — indicative

Summary: A plan naming a catalogued model your providers.json leaves out now says which models it lists and how to refresh it, and plans may name claude-fable-5-2 and mistral-large-4-0.

before:

    phase 2: model id "gpt-6-sol" not found in catalog
    phase 3: model id "mistral-large-4-0" not found in catalog

after:

    phase 2: model id "gpt-6-sol" is in phax's catalog but ~/.phax/providers.json does not list it (codex-cli lists gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna); name a listed model, or run `phax agent setup providers --write`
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

Summary: The planner can now see and assign claude-fable-5-2 and mistral-large-4-0, and sees mistral-medium-3.5 as deprecated.

before:

    | `claude-fable-5-1` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `mistral-medium-3.5` | `mistral-medium` | active | `off` \| `high` |

after:

    | `claude-fable-5-2` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `claude-fable-5-1` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
    | `mistral-large-4-0` | `mistral-large` | active | `low` \| `medium` \| `high` |
    | `mistral-medium-3.5` | `mistral-medium` | deprecated | `off` \| `high` |

### file: docs/model-catalog.md refresh log — indicative

Summary: Readers of the catalog record see one refresh row naming the reading date every figure rests on.

before:

    | 2026-11-18 | The `phax-mistral-medium-3.5-*` alias ids are retired: … | `phax/vibe-model-and-thinking-level-by-vibe-s-own-flags` |

after:

    | 2026-12-xx | One refresh on AA v5.0.1 (read 2026-12-xx): Codex re-read from codex 0.165.0 (efforts straight across, served models via setup); Claude Fable 5.2 (`fable` → 5.2); Mistral Large 4 (low/medium/high, anchored on the ECI); mistral-medium-3.5 deprecated; every anchor re-read; a disabled provider never runs; defaults re-checked on cost | `phax/catalog-refresh` |

## 7. Non-goals

- Everything in docs/briefs/single-provider.md: decide and extraction on Vibe, the cost ledger, `phax cost` and `phax plans estimate` for Vibe, the planner's doctrine per provider, task floors, and Vibe interactive sessions.
- Reading the model cache at routing time, or any per-run account probe. The served set is read when setup runs.
- Reading ~/.codex/auth.json or any credential, or running a downloaded codex binary.
- Comparing the installed codex version with a slug's minimal_client_version. The model cache, written by the installed client, already reflects it.
- A new persisted field in providers.json or model-routing.json. The served set is the operator's openai-gpt model list.
- Routing a request for a current Claude model to mistral-large-4-0 by equivalence, or changing allowDowngrade's meaning.
- Anchoring ultracode cross-provider. It stays Claude-only.
- Deleting any previously catalogued id. Retirement is status deprecated.
- Cataloguing Codex hidden slugs (gpt-reserve, codex-auto-review, gpt-daybreak-*) or pro variants absent from the picker.
- Re-anchoring the deprecated GPT-5.6 spokes. Their July 2026 edges stay for fallback only, with their recorded basis.
- Making a unit test reach any provider API.

## 8. Acceptance criteria

### Codex entries match the bundled catalog

Given the refreshed built-in catalog and the codex 0.165.0 bundled-catalog read recorded in docs/model-catalog.md, when the openai-gpt entries are compared with that read, then every picker-visible slug is listed newest first with its recorded efforts, every slug with an upgrade pointer is deprecated, no hidden slug is listed, and every id the catalog listed before is still present. (refs §5.1, §5.21)

### Codex runs at the routed effort

Given a phase resolved to a Codex model at xhigh, and another at max or ultra where that model's entry lists it, when phax starts codex for each phase, then the codex invocation carries model_reasoning_effort set to exactly the routed level, and the run record names that same effort. (refs §5.2)

### Each served Codex effort is confirmed by a real call

Given codex 0.165.0 signed in on the operator's account, when the real e2e or the operator runs `codex exec` once per catalogued effort of each served model, with model_reasoning_effort at that level and the prompt 'Reply with the single word OK.', then each call exits 0 and answers OK, and docs/model-catalog.md records each level as confirmed by a real call on its date, and every unconfirmed level as read from the bundled catalog only. (refs §5.1, §5.21)

### An effort with no Codex counterpart is refused

Given a providers.json whose openai-gpt entry lists off, or a request that would reach codex at an effort its entry does not list, when phax is about to start codex, then it refuses without starting a codex process, naming the model, the effort and the efforts the entry lists. (refs §5.3)

### Setup writes the served Codex models

Given a model cache listing gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna as visible and gpt-reserve as hidden, when `phax agent setup providers --write` runs, then the written providers.json lists exactly gpt-6-luna, gpt-5.6-luna and gpt-5.6-terra (catalog order, catalog efforts and status) under codex-cli, and the output's `codexServed` has kind `read`, these ids as `served`, and the other catalogued Codex ids as `notServed`. (refs §5.4)

### Setup without a model cache

Given no ~/.codex/models_cache.json, and an existing providers.json listing gpt-6-sol and gpt-6-luna, when `phax agent setup providers --write` runs, then codex-cli's models are written as the file listed them, and the output's `codexServed` has kind `absent` with the path. (refs §5.5)

### Setup brings catalog additions into an existing file

Given a providers.json written before the refresh, with mistral-vibe enabled and claude-code disabled, when `phax agent setup providers --write` runs, then the file lists claude-fable-5-2 first in claude-fable and mistral-large-4-0 in mistral-large, mistral-medium-3.5 is deprecated, both enabled flags are unchanged, and `catalogAdded` names the two new ids. (refs §5.6)

### Routing skips an unlisted Codex model

Given a providers.json listing only the free-account Codex models, codex-cli first in priority, and claude-code enabled, when `phax agent resolve --model claude-sonnet-5-5 --effort medium` runs, then the selected model is never a Codex model the file does not list. It is a listed Codex model whose edge serves the request, or the next provider's answer. (refs §5.7)

### Preflight names the unlisted model

Given that providers.json and a plan whose phase names gpt-6-sol, when `phax plans lint` runs, then it fails on that phase, names ~/.phax/providers.json, the Codex models it lists, and `phax agent setup providers --write`, and does not say 'not found in catalog'. (refs §5.8)

### Every AA figure on one reading date

Given the refreshed docs/model-catalog.md, when its anchors, cost table and default justifications are read, then every AA Intelligence Index figure names Intelligence Index v5.0.1 and the same reading date, and every Mistral anchor cites its ECI score. (refs §5.9, §5.21)

### Fable 5.2 is the current Fable

Given the refreshed catalog, when `phax agent resolve --model fable --effort high` runs, and `phax plans lint` checks a phase naming claude-fable-5-2 at each effort Claude Code's table lists, then the concrete model is claude-fable-5-2, and lint accepts every such effort. (refs §5.10)

### plans lint accepts Large 4 at its efforts

Given the refreshed catalog, when `phax plans lint` checks phases naming mistral-large-4-0 at low, medium, high, off, xhigh and max, then low, medium and high pass, and off, xhigh and max fail naming the supported efforts low, medium, high. (refs §5.11)

### A real Vibe session at each catalogued effort

Given Vibe installed and signed in, when the real e2e runs a Vibe session on mistral-large-4-0 at low, medium and high, then each exits 0, and each export records the level asked for under config.models.mistral-large-4-0.thinking. (refs §5.11)

### A one-phase run on Large 4

Given mistral-vibe enabled and a one-phase plan naming mistral-large-4-0 at high, when `phax run` completes the phase, then the run record names provider mistral-vibe, model mistral-large-4-0, effort high, relationship exact, and the cost Vibe reported. (refs §5.12)

### No Claude 5.x request reaches Large 4

Given mistral-vibe enabled and first in priority, with allowDowngrade true, when `phax agent resolve` runs for every Claude 5.x catalog entry at each of its efforts, then no resolution selects mistral-large-4-0, and a request for its Claude 4.x anchor at an anchored effort does select it. (refs §5.13)

### mistral-medium-3.5 is fallback-only

Given the refreshed catalog with mistral-vibe enabled and first in priority, when `phax plans lint` checks a phase naming mistral-medium-3.5, and `phax agent resolve --model claude-haiku-4-5-20251001 --effort none` runs, then lint fails saying the model is deprecated and offers mistral-large-4-0 among the alternatives, and the resolution does not select mistral-medium-3.5. (refs §5.14)

### A job configured on Mistral with nothing enabled to serve it

Given mistral-vibe and claude-code disabled, codex-cli enabled, and review.code.model set to mistral-large-4-0 at high, when a headless code review runs, and `phax agent resolve --model mistral-large-4-0 --effort high` runs, then both exit non-zero before any agent starts, naming mistral-large-4-0 @ high, mistral-vibe and claude-code as disabled, and the "enabled" setting in ~/.phax/providers.json. (refs §5.16, §5.15)

### A disabled claude-code never runs

Given claude-code disabled, codex-cli enabled, and a request for claude-opus-5-5 at high, which has no Codex route, when each routed job (phase, fix loop, handoff, code review, compliance, headless authoring and revise, decide verdicts, extraction where it routes) resolves that request, then every one refuses before starting an agent, and no claude process is started. (refs §5.15, §5.16)

### Claude stays the fallback while enabled

Given mistral-vibe disabled, claude-code enabled, and review.code.model set to mistral-large-4-0 at high, when a headless code review runs, then it runs on claude-code as the Large 4 anchor at high, and the record names the relationship of the substitution. (refs §5.17)

### Defaults re-checked on the reading date

Given the refreshed catalog, when docs/model-catalog.md §4 is compared with the built-in defaults in code, then each default job row names the reading date, its pick, the previous value and a justification on that read, and each built-in default equals its row's pick. (refs §5.18)

### The planner sees the new ids

Given the refreshed catalog, when `pnpm gen:model-catalog` runs, then the rendered table lists claude-fable-5-2 and mistral-large-4-0 (active) and mistral-medium-3.5 (deprecated), the phase policy names only Claude models, and the drift check passes. (refs §5.19)

### Real e2e pairs every account serves

Given the refreshed catalog and a providers.json listing only the free-account Codex models, when the Codex and Vibe suites' pairs are resolved with their provider forced first, then the Codex pair selects a Codex model the free account lists, the Vibe pair selects an active Mistral entry, and each pair's comment states that reason. (refs §5.20)

## 9. Open questions

### q-codex-served — How does phax route only to the Codex models the operator's account serves?

- declare-via-setup — The operator's providers.json lists the served openai-gpt models; `phax agent setup providers --write` fills them from the model cache, and preflight names an unlisted catalogued model — abandons: freshness: an account that changes tier, or a cache Codex refreshes, goes unseen until the operator re-runs setup
- cache-at-routing — Read the model cache each time phax routes — abandons: determinism: the same plan and config resolve differently with the state of another tool's cache, which may be stale or absent, and phax reads outside its home on every run
- refusal-only — Leave routing as is and turn Codex's refusal into a phax refusal naming the served models — abandons: the run itself: a free-account Codex phase still starts and fails, instead of routing to a served model or to the next provider

Recommendation: declare-via-setup — phax stays a deterministic local CLI, and the served set lives in the file the operator already owns, with no new field. A stale list costs one re-run of setup, and preflight's refusal names that command. A stale cache read at routing time would instead change routing silently. This spec's requirements on served models are written for this option.

### q-codex-uncalled-efforts — Which efforts does the catalog list for Codex models the operator's account cannot call (gpt-6-sol, gpt-6-astra and gpt-5.5 on a free account)?

- bundled-levels-marked — List the bundled catalog's levels, marked in the decision record as read, not confirmed by a real call — abandons: the rule that a real call settles an effort: a paying account may meet a level the API refuses
- called-levels-only — Catalog a Codex model only once a real call confirms its levels — abandons: Sol, Astra and GPT-5.5 for every paying account, because no real call is possible from this machine's free account

Recommendation: bundled-levels-marked — The bundled catalog is OpenAI's own word for its client, and the codex binary the operator runs is built from it. A level the API later refuses fails one phase loudly. Dropping three models fails every paying operator silently. The served models are still confirmed by a real call.

### q-unscored-anchors — What happens to an edge whose end AA v5.0.1 does not score at the reading date (for example gpt-5.5, Sonnet 5 under Luna, or Sonnet 4.6)?

- reanchor-scored — Re-anchor every active Codex spoke to the closest Claude entry the read scores; deprecated spokes keep their recorded basis, fallback only; Mistral rests on the ECI as settled — abandons: an anchor to a still-served Claude entry the read cannot place, such as Luna ↔ Sonnet 5, which may be the truer peer; the Codex e2e pair may move with it
- keep-old-scale — Keep such an edge on its old basis, marked old-scale — abandons: the operator's rule for this refresh: every anchor on one scale

Recommendation: reanchor-scored — The point of this refresh is one comparable scale. An edge kept on an old score repeats the fault being fixed. A deprecated spoke's edge is fallback-only and never chosen hub-first, so keeping its basis compares nothing.

### q-ml4-anchor — Which Claude entry anchors Mistral Large 4's efforts?

- sonnet-4-6 — claude-sonnet-4-6, straight across (low/medium/high → same effort), equivalent on the ECI tie — abandons: a good fallback: a Large 4 request falling back to Claude runs on Sonnet 4.6, at $3/$15 against Sonnet 5.5's $2/$10, and weaker
- sonnet-5-5-low — claude-sonnet-5-5 low for Large 4 high (26 = 26 on AA v5.0.1) — abandons: explicit routing: with Vibe first in the default priority, every Sonnet 5.5 low phase reaches Large 4 as equivalent, against the operator's settled point 1

Recommendation: sonnet-4-6 — Nobody names Sonnet 4.6 any more, so routing to Large 4 stays explicit in practice, as settled. Fallback is the rare case, and its cost is visible in the record.

### q-medium-3-5 — What becomes of mistral-medium-3.5?

- deprecate — Deprecate it: kept, never deleted, its edges fallback-only — abandons: Vibe's off level, the only Mistral route for a Haiku 4.5 none request, and the Vibe e2e pair that rides on it
- keep-reanchored — Keep it active, re-anchored on the ECI (high → Haiku 4.5) — abandons: a single Mistral spoke: two active Mistral models, and a rule this spec would have to add for which one a hub request picks

Recommendation: deprecate — The real calls show that Large 4 serves cheap levels (low, medium), so the condition in the Mistral brief holds. Its high edge to Sonnet 4.6 overstates it (ECI 141.6 against 152.9). The e2e loses its off pair, so the Vibe suite moves to a pair routing to Large 4.

### q-ml4-off — Does Large 4 list the off effort?

- leave-out — Leave it out: Vibe's own table omits it — abandons: a cheap no-reasoning level on Large 4, which matters once mistral-medium-3.5's off route to Haiku 4.5 none is deprecated
- list-off — List it, anchored to Haiku 4.5 none as Medium 3.5's off is today — abandons: a level that rests on an API leniency Mistral may close without notice, and that nothing shows disables reasoning beyond a shorter answer

Recommendation: leave-out — The model's publisher does not list off. A level phax cannot show does what its name says would put a false effort in run records. Haiku 4.5 none keeps its Claude route.

### q-disabled-provider — What does phax do with a request whose serving provider is disabled?

- claude-while-enabled — claude-code stays the terminal fallback only while it is enabled; with nothing enabled to serve the request, refuse — abandons: running at all for an install with claude-code disabled and a gap in its edges, and the Mistral brief's wish that a Mistral-configured job be refused rather than run on Claude while Claude is enabled
- refuse-when-requested-disabled — Refuse whenever the requested model's own provider is disabled, even with claude-code enabled — abandons: the fallback AGENTS.md promises ('Claude Code is the default and fallback'), and the one preflight already allows phases through an edge
- warn-and-substitute — Keep today's fallback and print the substitution as a warning — abandons: the meaning of the operator's switch: a disabled provider, Claude included, still runs

Recommendation: claude-while-enabled — Of the three, only this option makes `enabled` true for every provider while keeping the documented fallback. When Vibe is disabled and Claude is enabled, a Mistral job runs on its Claude anchor, and the record names the relationship. That is honest and is the rule preflight already applies to phases. The refusal acceptance criteria are written for this option.

### q-mistral-family — Which family holds Mistral Large 4?

- new-family — A new mistral-large family; a Mistral id that is not catalogued falls to the family whose first entry is active — abandons: a closed family list: one more family literal in routing and run records, and docs/model-routing.md grows a row
- join-medium — Prepend it to mistral-medium — abandons: an honest family name: a Large model in the Medium family, and the medium alias would resolve to Large 4

Recommendation: new-family — It is a different model line. A family's first active entry is what an alias resolves to, so mixing the two lines would make `mistral-medium` mean Large. The new literal is explicit per variant, as the schema policy wants.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The Mistral brief's three operator points are not reopened: explicit routing to mistral-large-4-0; level equivalence, not task equivalence; the ECI places Mistral's Claude generation and model, AA's Intelligence Index places efforts within one read, and the AA Coding Agent Index is the harness check.
- Mistral Large 4's served efforts come from the real calls of 2026-11-24: low, medium and high are served; xhigh and max get HTTP 400; off is accepted but omitted from Vibe's table.
- Sources and method follow docs/model-catalog.md: §1 sources, §3 anchor rules (efforts straight across, ultra → max, ultracode never anchored, equivalent within about one point), §4 cost rule, §5 checklist, §6 log row.
- The installed clients are the ground truth: codex 0.165.0's bundled catalog and the installed claude binary's embedded table, both read and never run for this purpose.
- providers.json and model-routing.json gain no field. The served Codex set is the operator's openai-gpt model list.
- PHASE_MODEL_POLICY keeps naming Claude models only. Plan extraction and decide stay on Claude, as hard-coded today.

Left open:

- Every §9 question. The requirements on served models, Large 4's family, efforts and anchor, mistral-medium-3.5 and disabled providers are written for the recommended options and are revised with the verdicts.
- The exact anchors, relations and default picks. They follow from the reading date's figures under the catalog's rules and are not fixed here.
- Claude Fable 5.2's efforts, pricing tier and alias position, and whether Fable 5.1, Sonnet 5, Sonnet 4.6, Haiku 4.5 and Opus 4.8 stay active. These follow the installed Claude Code table.
- The exact wording, exit code and JSON spelling of the refusals and of setup's new output keys. They are indicative in §6.

Constraints:

- Facts the plan must obtain, and how. (1) codex 0.165.0 bundled catalog: locate the installed codex's binary and search it for `"slug": "`; record per slug the supported reasoning levels, visibility, upgrade and minimal_client_version. Do not run it, and do not npm-pack a downloaded copy. (2) The served set: read ~/.codex/models_cache.json (slugs and visibility only); never read ~/.codex/auth.json or any credential. (3) The Codex efforts the API accepts: a real call per catalogued level of each served model, `codex exec --model <slug> -c model_reasoning_effort="<level>" "Reply with the single word OK."`, run deliberately by the operator or the real e2e; levels of unserved models are recorded as read from the bundled catalog only. (4) Claude Fable 5.2: the installed claude binary's embedded table (efforts from xhigh_effort/max_effort, pricing tier, latest_per_family) and Anthropic's model page for prices. (5) AA Intelligence Index v5.0.1 per effort for every catalogued Claude, Codex and Mistral model, and the Coding Agent Index v2.1, all on one reading date. (6) Epoch ECI for mistral-large-4-0 and its Claude neighbours, from epoch.ai/data/eci_scores.csv.
- Real-provider checks run only under `pnpm test:e2e:real`, deliberately. Unit tests never reach a provider API, codex or vibe.
- The plan may split into more than one run. Suggested: (1) catalog data and the decision record (Codex re-read, Fable 5.2, Large 4 entry and family, mistral-medium-3.5 status, every anchor on the reading date, planner table); (2) routing behaviour (Codex effort straight across or refused, served models through setup and preflight, setup bringing catalog additions into an existing file, a disabled provider never runs); (3) a closing step that re-points the built-in defaults by cost (code review, compliance, plan adjustment, extraction, decide, authoring, verdicts) and adds the refresh-log row. A default that moves needs that closing step.
- New persisted values are explicit per variant (the mistral-large family literal; codexServed as read | absent) and required, with no back-compat shims. docs/upgrading.md says that mistral-medium-3.5 is deprecated and that setup now rewrites catalog families.
- The real e2e's Codex suite keeps a pair that any ChatGPT account tier serves, and says so beside it. The Vibe suite moves off Haiku 4.5 none if mistral-medium-3.5 is deprecated.
- Docs to update: docs/model-catalog.md §1–§6, docs/model-routing.md (new family, refusal, served models, terminal fallback only while enabled), the README's Vibe and Codex sections, the model-routing skill's worked examples, and docs/upgrading.md.
- Out of scope: everything in docs/briefs/single-provider.md.

## 11. Docs page

Page: docs/model-routing.md

Reader: An operator choosing which providers phax may run on and which models their Codex account serves

Example: $ phax agent setup providers --write
  codex-cli: the account serves gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (~/.codex/models_cache.json)
  codex-cli: not served, left out: gpt-6-sol, gpt-6-astra, gpt-5.5

$ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe and claude-code disabled
✗ mistral-large-4-0 @ high cannot run: no enabled provider serves it
  mistral-vibe serves it, and is disabled
  claude-code, its fallback (claude-sonnet-4-6 @ high), is disabled
  Enable one with "enabled": true under "providers" in ~/.phax/providers.json
