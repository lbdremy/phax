# Troubleshooting a failed agent session

Some commands drive an agent: `run`, `resume`, `artifact new`, `artifact decide`, `review-code` and `review-compliance`. Such a command can fail because the agent's session failed. This page is for the moment the command prints `✗ <provider> session failed (<kind>): …` and you want to know whether to retry, resume or fix something.

## Read the failure line

A run whose phase lost the network prints:

```console
✗ claude-code session failed (network): API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)
  session: 3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42
more: /home/you/.phax/runs/example.greet/phase-02/agent-error.log and output.jsonl

Run greet is paused at phase-02.
  There is no reset time to wait for.

Next steps:
  • Resume once the network is back.
    phax resume greet --yes
See /home/you/.phax/runs/example.greet/resume-instructions.md for details.
```

- The **kind** in parentheses says what happened. It is `network`, `provider-error`, `max-turns`, `killed`, `unknown`, or one of the limits, `rate-limit` and `usage-limit`.
- The text after the kind is the provider's own message, not phax's.
- `session:` gives the provider's session id, when the provider reported one.
- `more:` names the two files to read. `agent-error.log` starts with a `failure:` header that gives the cause, followed by the command that ran and the provider's stderr. The transcript, `output.jsonl`, sits beside it.
- A `network` failure gives the command to run again once you are back online. A paused run gives it under its next steps, and any other command gives it on a `help:` line. Every `phax resume` that it names carries `--yes`, because without it `phax resume` refuses with exit 15 and changes nothing.

## Example: the network went away

Say you run `phax artifact decide` while your DNS is down. The agent retries ten times and gives up. phax then prints the failure, with the decide session's own folder and the command that retries it:

```console
✗ claude-code session failed (network): API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)
  session: 3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42
more: /home/you/.phax/decide/2610281402-greet-spec/01/agent-error.log and output.jsonl
help: phax artifact decide docs/specs/2610041201-greet-spec.md --verdicts verdicts.json
      Once the network is back, run the command again. A person must agree first.
```

The command exits 14.

If records are on with transcripts and an in-repo destination, phax also asks `gh` whether the repository is public, and that needs the network too. So the record is refused, and the refusal is printed after the failure that it follows:

```console
⚠ decision record refused, following the failed session: this repo's visibility could not be determined — gh: error connecting to api.github.com, and transcripts are enabled with an in-repo destination (remedy: retry once the network is back)
```

Read this refusal as a consequence of the outage, not as a second problem. Once the network is back, run the command that the failure printed after `help:`, and the retry writes the record. Setting `acknowledgedUnknownVisibility` is not the fix, because phax suggests it only when `gh` failed for a reason that a retry cannot cure.

For a run, the failed phase's own record can be refused the same way, with `phase record refused, following the failed session: …`. A run that lost the network pauses instead of failing. `phax ls` lists it as `rate_limited`, which is the state that a limit leaves too. But there is no reset time to wait for, so you can resume the run as soon as the network is back. `phax resume <run> --yes` starts a new provider session in the same worktree, and the work that the phase had already done there stays.

Codex does not end its session when the network goes. It prints `Reconnecting...` and keeps waiting for the network. If a Codex phase sits there, interrupt phax with Ctrl-C, then resume the run once the network is back.

## Exit codes

| Exit | Meaning | What to do |
| ---- | ------- | ---------- |
| 1 | `review-code` or `review-compliance`: the review's session failed for a reason that is not the network. | Read `agent-error.log` and the provider's message, fix the cause, then run the review again. |
| 5 | The session failed for a reason that is not the network or a limit. | Read `agent-error.log` and the provider's message. Fix the cause (a bad model name, a refused request, a turn limit), then run the command again. Not resumable, except a failed handoff turn: the phase is committed and the run stops `interrupted`; `phax resume <run> --yes` runs only the handoff again. |
| 8 | A rate or usage limit. | The run keeps its place. `phax resume <run> --yes` once the limit resets (`resetAt` is printed when the provider gave one). |
| 14 | The provider could not be reached (a network failure). | Check your connection, then run the printed retry command; a paused run continues with `phax resume <run> --yes`, straight away. Resumable. |

## A failure after a retry

The next session can start in the same folder as the one that failed, for example when the phase is resumed or the handoff is retried. phax then first archives the failure that the earlier session left there, so `agent-error.log` only ever describes the latest failure:

- `agent-error.log` becomes `agent-error.failed-NN.log`, numbered from `01` in that folder.
- The transcript that the new session is about to write takes the same number before its extension. `output.jsonl` becomes `output.failed-NN.jsonl`, and a Vibe turn's `output.vibe-export/` becomes `output.failed-NN.vibe-export/`. The archived log's `transcript:` line names the new name.
- A transcript that the new session does not write stays where it is, and the archived log still names it. An earlier closing turn's `closing-turn-01.jsonl` is one example.

A phase's record carries `agent-error.failed-NN.log` as it carries `agent-error.log`. It never carries an archived transcript, because that transcript belongs to another session.

## When the same failure keeps coming back

- A `network` failure that persists while your connection works usually means that a proxy or a firewall stands in front of the provider. The provider's message names the error it got, such as `ENOTFOUND`, `ECONNREFUSED` or `All connection attempts failed`, but it does not always name the host.
- A `provider-error` that quotes an authentication message means that you need to log in to the provider's own CLI again.
- When phax does not recognise the wording as a connection problem, it reads the failure as `provider-error`, with exit 5, even when the cause is the network. If `agent-error.log` shows a connection error under exit 5, the retry is still the right move. Please report the wording.
