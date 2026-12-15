# Structured answers and providers

Some of phax's jobs end with an answer in a fixed shape. They are a headless spec or plan, a decide verdict, a plan extraction, a first reading, a closing handoff, a code review and a compliance review. Each of these answers is a JSON document with its own published schema. This page is for choosing which provider runs those roles, so it says what each provider checks of an answer and what phax checks after it.

## One schema, handed three ways

Every answer has one strict schema, in which every object is closed and every key is required. `@lbdremy/phax-schemas` publishes the schema, and the prompt states it in full. How the provider receives the schema depends on the provider, and on Claude Code it also depends on the call.

| Call               | Claude Code     | Codex            | Mistral Vibe     |
| ------------------ | --------------- | ---------------- | ---------------- |
| `authoring`        | `--json-schema` | `--output-schema` | schema in prompt |
| `plan-extraction`  | `--json-schema` | `--output-schema` | schema in prompt |
| `decide-handback`  | `--json-schema` | `--output-schema` | schema in prompt |
| `decide-verdicts`  | `--json-schema` | `--output-schema` | schema in prompt |
| `revise`           | `--json-schema` | `--output-schema` | schema in prompt |
| `first-turn`       | `--json-schema` | `--output-schema` | schema in prompt |
| `closing-turn`     | `--json-schema` | `--output-schema` | schema in prompt |
| `code-review`      | `--json-schema` | `--output-schema` | schema in prompt |
| `compliance-review` | `--json-schema` | `--output-schema` | schema in prompt |

- **Claude Code** gets the schema inline on `--json-schema`, without the schema's root `$schema` property, because the API refuses a property key that does not match `^[a-zA-Z0-9_.-]{1,64}$`. phax sets the answer's `$schema` itself and tells the model to leave it out. A call whose cell reads `prompt` keeps the schema in the prompt alone instead. That is the fallback for a Claude Code combination that the real-CLI smoke test showed failing, such as a `--resume`, the read-only tools or stream-json.
- **Codex** gets the whole schema on `--output-schema`, both on `exec` and on `exec resume`. The schema is in a temporary `answer.schema.json`, which is removed when the process ends.
- **Mistral Vibe** has no such option, so it reads the schema in the prompt, like Claude Code on a `prompt` call.

## The compliance review

The compliance review is a read-only session, which writes no file and only answers. What it may run depends on the provider:

- **Claude Code**: its shell is limited to the same read-only git prefixes as the headless code review. They are given as `--allowedTools "Bash(git log:*)"` for `git log`, and likewise for `git diff`, `git show`, `git status`, `git ls-files` and `git blame`. An allowed command runs unconfined with your user's rights, because there is no OS sandbox.
- **Mistral Vibe**: `bash` is allowed only for commands that start with those git commands. There is no OS sandbox either.
- **Codex**: the session runs in Codex's read-only OS sandbox, which allows no writes and no network. But any reading command may run there. Codex has no per-command allowlist, so the git list is not applied.

See [Read-only review sessions](security.md#read-only-review-sessions) for what this leaves open.

The answer of the compliance review carries the verdict, a summary, one entry per phase, the two ledgers, the attention points and the pointers. The two ledgers are `unplannedChanges` and `unmetPromises`, and each of them may be empty.

The code review and compliance review sessions answer `code-review-answer` and `compliance-review-answer`, which carry no finding ids. phax gives each finding its id, and keeps the result as `code-review.json` and `compliance-review.json`. See [Review findings](findings.md).

In the run folder, phax writes `compliance-review.json`, which is the answer with each finding's id added. It also renders `compliance-review.md` from the answer alone, and it replaces the two files together. A failed review writes neither file, so the two files of an earlier review stay as they were, and no records entry is made. A review whose answer is refused twice is a failure, not a review with an unknown verdict.

For example, a run with the three phases `phase-01` to `phase-03` gets an answer that names `phase-01`, `phase-02` and `phase-04`. The schema lets that answer through, but the coverage check refuses it with `perPhase: phase "phase-04" is not a phase of this run; perPhase: phase "phase-03" is missing`. phax prints the refusal and resumes the session once. The model answers again, this time naming the three phases of the run, and the second answer is the one that phax writes.

## phax's decoder is the only judge

A provider's check is a convenience, not the verdict. Whatever the provider enforced, phax reads the answer's JSON and decodes it with the format's schema and the call's coherence checks, and only then accepts it. The providers differ in what they enforce. Codex's strict mode has no `minLength`, so phax's non-empty strings use a pattern, and Claude Code enforces `minItems` and `exclusiveMinimum` client-side. So the same answer can pass on one provider and need a second look on another. The decoder makes the outcome identical on all three.

Some rules cannot be written in a schema that every provider accepts, so phax keeps them as coherence checks of the call:

- An authoring session returns open questions only, so a non-empty `arbitratedQuestions` is refused at its first entry.
- A plan document's `sourceSpec` and `completesSpec` must pair up.
- A test line's oracle must not contain ` — ` inside, start with `— ` or end with ` ·`.
- A compliance answer's `perPhase` names each phase of the run exactly once, in any order.

## The one corrective resume

When the decoder refuses an answer, phax resumes the same session once with the refusal and asks again. For example, a headless plan authoring answers with a document whose `arbitratedQuestions` holds an entry. The schema lets that answer through, but the authoring check refuses it and names the first entry. The resume shows the model the refusal, and the model answers again with an empty list. The second answer is the one that phax writes. A second refusal fails the call, and the transcript is kept.

The plan-extraction fallback, in which the extraction model reads `plan.md`, has no resume, so its refusal is final.

## The handoff: a file and commands, not a structured call

A phase's handoff is not a row of the table above, because it takes another route, through a file and commands. phax writes a draft to `.phax-context/handoff.json` that lists every deviation of the phase's reconciliation. The agent fills the draft in through `phax handoff justify`, `add`, `check` and `deviations`. phax then judges the file with the same decoder as `phax handoff check`, and adds an exact coverage check of the deviations by path. A refused draft goes back to the same session at most twice. When gaps remain after that, phax records a warning in `phase-handoff-findings.json` and the run goes on. Only a draft that still does not decode pauses the run. See [The phase handoff](phase-handoff.md).

## When Claude Code cannot meet the schema

Claude Code enforces `--json-schema` itself. The model answers through a tool whose validation refuses a value that breaks the schema, and then the model retries. On 2026-10-30, a session whose model could not meet the schema ended `success`, with a prose result and no `structured_output`. phax reads that prose as the answer text, refuses it because it is not JSON, and takes the one corrective resume.

When Claude Code gives up on its own retries, the result subtype is `error_max_structured_output_retries`. phax reports that as a `provider-error` and never resumes it.
