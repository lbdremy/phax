# records-push-without-publish

With `records.autoPush` on, the records of a run that is never published stay on the machine that ran it. Asked by the
operator on 2026-12-31, after a `phax do` in a project that has automatic pushing on and `publish.auto` off.

## What happens

The run reached `review_open`. Its branch was merged by hand, and the run was archived. No command printed anything
about its records, and `phax records status` then said:

```text
Records branch: ahead of origin
Pending: 1 record(s) across 1 run(s)
  • Push the records branch with git: no phax command pushes it.
```

This is not specific to `phax do`: a `phax run` that is not published does the same.

## Why

`pushRecordsBranch` (`src/app/recordsSync.ts`) is the only place that pushes. It is called:

- by `publishRun.ts`, when a run is published;
- by `reviewEntry.ts`, when a compliance review or a code review leaves its entry;
- by the artifact commands `new --headless`, `revise` and `decide`, when each writes its record.

A phase's record is only committed. It leaves with the next of these calls, whatever run or artifact that call is
about. So the same setting pushes a spec's record at once and may never push a run's.

`phax records init` does say it: "Push records automatically when the run is published?". Nothing says it afterwards.
The README's comment on that command reads "push automatically", and the end of a run and `phax archive` are silent.

It matters most for `phax do`. A small task is the one most often merged by hand, without a pull request.

## What is wanted

With `records.autoPush` on, the records of a run reach the remote without a publication.

- **When.** Once, when the run stops: at `review_open`, and also when it fails or pauses, for a failed run's record is
  often the one worth reading. Pushing after each phase would share more, but it adds a network call to every phase.
- **It never fails the run.** `pushRecordsBranch` already returns a refusal instead of failing, and
  `describeRecordsPushFailure` already words it. A run without a network ends as it does today, and says that its
  records are pending.
- **The end of the run says it**, in the text and in the JSON answer: records pushed, or pending with the reason.
- **`phax archive` pushes what is still pending**, for the runs that stopped without a network.

## To decide

1. **Is a push before the review acceptable?** Today a project with `publish.auto` off sends nothing before a person has
   looked. A record holds the diff and, when it is kept, the transcript, so pushing at `review_open` shares both before
   the review. Someone who answered "yes" to the setup question agreed to a push at publication, not to this one.
   - Push at `review_open`, and change the setup question to say so.
   - Push at `phax archive` only, which is the point where a person has finished with the run. A run nobody archives
     stays pending.
   - Make `autoPush` name its moment instead of being a boolean.
2. **Does an existing `"autoPush": true` change meaning?** If it does, the release notes must say so.
3. **Is a command to push wanted?** The next step sends the reader to `git push`. `phax records sync` fetches and
   aligns, and pushes nothing.

## Whatever is decided

- The README says when automatic pushing happens, next to `phax records init` and to the `records` key.
- `docs/phax-do.md` says it too, for a task that is merged by hand.

## Until then

`phax records status` after a merge by hand, then the `git push` that it prints.
