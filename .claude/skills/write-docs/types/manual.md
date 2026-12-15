# Writing a command line's manual

A command line's manual is a man page or a page of the documentation site. The reader consults it when they need one
option, one exit status or the exact behaviour of a command, so it gives the full detail that the help leaves out.
It is reference, so the rules of the reference type hold for it. This type adds the form that the praised manuals
share. The help that `--help` prints has its own type, in `help.md`.

## What the manual does

Every command gets the same sections in the same order, so that a reader finds the same thing in the same place on
every page. That order is the name and summary, the synopsis, the description, the options, the exit status, the
environment and files, the examples, and the related commands.

- **The description** says what the command does in the usual case. It says what the command reads from files and
  standard input, and what it writes to standard output, standard error and files. It leaves the internals out, and
  it leaves the options to their own section.
- **An option** starts with a verb that says what the option does. Then it gives the option's default, says whether
  the option is required, and says what the option overrides or needs. The manual writes each option in full
  sentences, even when the help gives it a fragment.
- **The exit status** is a list, with one value per item, and each item says the conditions that return its value.
  When one value has several causes, each cause gets a line of its own, so that a reader can find the one they met.
- **An example** is a sentence that says the job, followed by the command that does it. The most common job comes
  first, because most readers come for it.

Often a generator builds the manual from the program's specification. It writes the synopsis and the sections, and
it renders the exit codes, the environment and the examples from entries of their own. Then the text to write is the
manual's text of each command and option, which the specification keeps apart from the help. That text is read under
the command's heading on a page, so it may refer to the page's other entries rather than repeat them. The help's text
still stands alone, so the two are written separately.

A manual is written for the reader of a page, not for the terminal. So it may explain a behaviour in a paragraph,
link to the guide that uses the command, and say what a concept means where the help could only name it. When the
synopsis is generated from the code, the manual keeps it as it is and writes the rest around it.

## How its sentences read

The sentences follow the rules of the skill and of the reference type. They use the present tense and the active
voice, with the command or the option as the subject. When the reader acts, the sentence addresses them as "you".
Names, options and values are written in code, and each placeholder is written the same way on every page.

## An example from the praised documentation

This passage opens the description of `git stash`. It says when to use the command, then what the command does,
then how to reach what it saved.

```text
Use `git stash` when you want to record the current state of the
working directory and the index, but want to go back to a clean
working directory.  The command saves your local modifications away
and reverts the working directory to match the `HEAD` commit.

The modifications stashed away by this command can be listed with
`git stash list`, inspected with `git stash show`, and restored
(potentially on top of a different commit) with `git stash apply`.
Calling `git stash` without any arguments is equivalent to `git stash push`.
```

It is quoted from [git 2.38.1's manual page for git stash](https://github.com/git/git/blob/d5b41391a472dcf9486055fd5b8517f893e88daf/Documentation/git-stash.txt)
at commit `d5b41391`. git is published under the GNU General Public License, version 2.

## Two more examples

Cargo describes its `--frozen` and `--locked` options in two paragraphs. The first says what the flags require and
what happens when the lock file is out of date. The second says when to use them.

```text
Either of these flags requires that the `Cargo.lock` file is
up-to-date. If the lock file is missing, or it needs to be updated, Cargo will
exit with an error. The `--frozen` flag also prevents Cargo from
attempting to access the network to determine if it is out-of-date.

These may be used in environments where you want to assert that the
`Cargo.lock` file is up-to-date (such as a CI build) or want to avoid network
access.
```

It is quoted from [Cargo 0.66's manual, the options-locked include](https://github.com/rust-lang/cargo/blob/4bc8f24d3e899462e43621aab981f6383a370365/src/doc/man/includes/options-locked.md)
at commit `4bc8f24d`. Cargo is published under the MIT and Apache 2.0 licenses.

The exit status of `git remote` gives each value its condition, in a sentence of its own.

```text
On success, the exit status is `0`.

When subcommands such as 'add', 'rename', and 'remove' can't find the
remote in question, the exit status is `2`. When the remote already
exists, the exit status is `3`.

On any other error, the exit status may be any other non-zero value.
```

It is quoted from [git 2.38.1's manual page for git remote](https://github.com/git/git/blob/d5b41391a472dcf9486055fd5b8517f893e88daf/Documentation/git-remote.txt)
at commit `d5b41391`. git is published under the GNU General Public License, version 2.

## The numbers to compare with

<!-- targets: written by skill.py -->
Each range goes from the lowest to the highest value among the praised documentation sets listed under the
table, so a page that falls inside a range reads like them on that measure.

| Measure | The praised documentation |
|---|---|
| Words per sentence, on average | 13 to 17 |
| Sentences longer than 25 words | 5% to 16% |
| Appositions, per 100 words | 0.4 to 0.6 |
| Colons, per 100 sentences | 9 to 13 |
| Semicolons, per 100 sentences | 0 to 6 |
| Parentheses, per 100 sentences | 8 to 19 |
| Linking words such as because or so, per 100 words | 1.2 to 2.2 |
| Sentences that share a word with the one before | 66% to 73% |

- git 2.38.1 manual pages
- Cargo 0.66 manual pages
- curl 7.86 manual
<!-- end of targets -->
