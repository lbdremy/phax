# Make the doctrine yours

phax writes specs and plans, reviews runs and decides open questions in its own way by default. This page shows how to make it do these things your way, for example to cut phases smaller, to write the tests you want first, or to review for what your team cares about. You need no knowledge of phax's internals, only a repository that uses phax.

## Two parts: the contract and the doctrine

Every session that phax starts for a kind of work receives two texts. The **contract** says what phax needs from the session, such as the sections of a spec, the fields of a finding or the shape of a verdict, and it belongs to phax, so you cannot edit it. The **doctrine** says how to do the work well, such as how small a phase should be and which tests come first, and it is the part you can change.

phax sends the contract first, then a sentence saying that the contract applies where the doctrine contradicts it, and then the doctrine. A doctrine of yours can therefore never loosen what phax checks.

## The five kinds of work and their places

Each kind of work has one doctrine file that you can put in your repository, and a default that phax uses when the file is absent.

| Kind of work                          | Your file                      | The default it replaces      |
| ------------------------------------- | ------------------------------ | ---------------------------- |
| Writing a spec                        | `.phax/doctrine/spec.md`       | `phax-spec-doctrine`         |
| Writing a plan                        | `.phax/doctrine/plan.md`       | `phax-planning-doctrine`     |
| Reviewing a run with `review-code`    | `.phax/doctrine/review.md`     | `phax-review-doctrine`       |
| Deciding a spec's open questions      | `.phax/doctrine/decide-spec.md` | `phax-decide-spec-doctrine` |
| Deciding a plan's open questions      | `.phax/doctrine/decide-plan.md` | `phax-decide-plan-doctrine` |

A file of yours **replaces the default whole**. phax does not merge the two, so your file must say everything you want the session to follow, and it gets none of the improvements that later releases make to the default. The easiest start is to copy the default skill's text into your file and change it. The default skills are in your agent's skills folder after `phax skills install`, and they are also in phax's own repository.

phax sends your file's text as it is, with no change, so everything in it reaches the session.

## An example

Suppose that you want the plan's phases to write a property test before the example tests for any parser. Start from the default planning doctrine and add one line:

```bash
mkdir -p .phax/doctrine
cp .claude/skills/phax-planning-doctrine/SKILL.md .phax/doctrine/plan.md
echo 'Write the property test before the example tests for any parser.' >> .phax/doctrine/plan.md
git add .phax/doctrine/plan.md
git commit -m 'docs: our planning doctrine'
phax artifact new plan my-feature --headless --brief brief.md
```

The session now follows your file instead of the default planning doctrine. The authoring record shows it, because its `doctrine` array names the file as a source of kind `project`. When records are on, `phax records explain <commit>` prints a `doctrine` line for each source of a spec's or a plan's commit, and with `--json` it answers the array:

```json
"doctrine": [
  {
    "kind": "project",
    "path": ".phax/doctrine/plan.md",
    "sha256": "…"
  }
]
```

The `sha256` is the hash of exactly the text that phax sent. phax reads the file as your working tree holds it, so a change that you have not committed also reaches the session. Commit the file before the session, as the example does, because you can then find in git the version that has this hash.

## Add a file for one session with `--doctrine`

`--doctrine <file>` adds a file after the doctrine in force, under its own heading, for that one session. It works on `phax artifact new --headless`, `phax artifact revise` and `phax artifact decide`. The file must be inside the repository, because the record names it by its path in the repository. So a note outside the repository has to be copied in before you can use it.

On `artifact decide`, the file must define at least one principle id and must not redefine an id that the doctrine in force defines. On a spec or a plan session it may define none.

## What stays phax's

Two things stay phax's whatever your doctrine says. The contract is always sent and always wins. The security floor, which is a short list of things a session must never do, is part of the contract of the spec, plan and decide kinds, so no doctrine can remove it.

Your doctrine also has no effect on what phax checks without an agent. `phax plans lint` and the gate never read a doctrine. When you want phax to enforce a rule of your project on every plan, write a `planAuditor` that checks it, as [Extend phax](../README.md#extend-phax) describes, because a rule in a doctrine only asks the agent to follow it.

## When a doctrine is refused

phax checks a doctrine before the session starts, so a refusal writes nothing. It exits 12 when the doctrine, or the `--doctrine` file, is:

- empty, or only whitespace;
- not a regular file, for example a directory;
- reached through a symbolic link, on any part of its path under `.phax`, because no file outside the repository may be read as a doctrine;
- unreadable;
- outside the repository, for a `--doctrine` file.

`phax review-code` also exits 12 for these reasons, but it checks the file in the run base, which the next section explains.

## The review reads its doctrine at the run base

A review runs after the agent has changed your repository, so phax does not trust the worktree for the review's doctrine. `phax review-code` reads `.phax/doctrine/review.md` from the commit the run started from, which is the run base, and never from the worktree or a phase branch. When the run changed that file, the command warns you, and it still follows the version at the base. The prompt also tells the session that the doctrine it was sent is the one in force, and that no file in the repository replaces it.

When the file at the run base is empty, is not a regular file or cannot be read, phax refuses the review. Changing the file in your working tree does not help that run, because its base stays the same. So commit a valid file, or delete it to follow the default doctrine, and start a new run from that commit. When phax cannot read the run base at all, it cannot tell whether your project has a doctrine, so it uses the default doctrine and warns that it could not read the base.

## Decide's ids come from the doctrine

A verdict cites a principle by its id, such as `S1`, and it may cite only the ids that the doctrines sent to the session define. An id is a backticked name that opens a list item, and it is a letter followed by letters and digits, such as `S1` or `noShim`. phax does not read a name with a hyphen or an underscore, such as `no-shim`, as an id. So when you replace a decide doctrine, define the ids that you want verdicts to cite. A doctrine without ids lets a verdict cite none.

## How the records name the doctrine

Every authoring, revision, decision and code-review record holds a `doctrine` array that lists each source the session followed, in the order phax sent them. A source is one of three kinds:

- `default` names the default doctrine skill and carries the `sha256` of its text.
- `project` names your file's path, and the `sha256` of its text. For a review it also names the run base's commit in `base`.
- `file` names a `--doctrine` file's path and the `sha256` of its text.

A record written by an earlier release names its doctrine differently. phax reads an earlier authoring, revision or code-review record as `doctrine: null`, which means that no doctrine was recorded, and it does not guess one. An earlier decision record already named its doctrine, so phax reads it in the new shape. There, a `project` source has the path `.claude/skills/<name>/SKILL.md`, because that is where a project kept its decide doctrine before. A compliance review follows no doctrine, so its record has none.

## Skills and doctrines are separate

`phax skills install` installs each contract skill and each default doctrine skill for your agent's own use, and it never writes a file under `.phax/doctrine/`. phax does not read a copy under `.claude/skills/` as your doctrine either. To move such a copy, see [Upgrading phax](upgrading.md).

## See also

- [Deciding open questions](arbitration.md) for the decide doctrines.
- [Revising a Draft](revising-drafts.md) for `--doctrine` on `phax artifact revise`.
- [Security](security.md) for how the review's doctrine is read.
- [Upgrading phax](upgrading.md) for moving an old `.claude/skills` copy.
