# Writing a tool's home page

The home page is the first text a reader meets. They arrived from a link or a search, and they will decide in a few
seconds whether to read on. So the page says what the tool is before anything else, and it says it in facts. This type
covers the home page of a documentation site and the opening of a README, which does the same job.

## What the pitch does

The pitch gives its parts in a fixed order, because the reader stops as soon as they have their answer.

- **One line** says what the tool is and what sets it apart. It names the kind of tool in words the reader already
  knows, such as a search tool or a package manager, then the one thing that differs. Everything else on the page
  supports that line.
- **The evidence** backs the line. A claim of speed gives the measurement or links to it, and a claim of use gives the
  number. A claim with no evidence is left out.
- **A list** says what the tool does, and each item holds one thing. Each item starts with a verb or a noun the reader
  can scan, and links to the page that explains it.
- **Where it stands** names the tools it resembles or replaces, so that the reader places it at once.
- **The first action** gives the command to install it or the page to start on.

A home page built from slots, such as a hero with a tagline and cards with a title and a detail, follows the same
order. The tagline is the one line, and each card is one item of the list.

## How its sentences read

The pitch is concise, so it keeps half the words a first draft has. It is easy to scan, so it uses a list rather than
a paragraph of features, and short items rather than long ones. It is objective. It states what the tool does and how
much, and it never boasts with words such as "blazingly", "powerful", "seamless" or "best".

The pitch uses the reader's words. It names their language, their tools and their problem. The tool's own concepts
belong to the pages behind it, so the pitch names one only when the line cannot do without it, and then says what it
means. The rules of the skill hold for every sentence, so the line never packs a list of adjectives.

## An example from the praised documentation

uv's documentation opens with this text. The line says what uv is, and the list says what it does. The speed claim
links to the benchmarks.

```markdown
# uv

An extremely fast Python package and project manager, written in Rust.
```

```markdown
## Highlights

- A single tool to replace `pip`, `pip-tools`, `pipx`, `poetry`, `pyenv`, `twine`, `virtualenv`, and
  more.
- [10-100x faster](https://github.com/astral-sh/uv/blob/main/BENCHMARKS.md) than `pip`.
- Provides [comprehensive project management](#projects), with a
  [universal lockfile](./concepts/projects/layout.md#the-lockfile).
- [Runs scripts](#scripts), with support for
  [inline dependency metadata](./guides/scripts.md#declaring-script-dependencies).
- [Installs and manages](#python-versions) Python versions.
```

It is quoted from [uv's docs/index.md](https://github.com/astral-sh/uv/blob/ff3415a0f5a1b04046e63c89fa48f00a0871dbee/docs/index.md)
at commit `ff3415a0`, where the list goes on to eleven items. uv is published under the MIT and Apache 2.0 licenses.

## Two more examples

ripgrep's README opens on a paragraph that says what the tool does, what it does by default and where it runs. Its
last sentence names the tools it resembles.

```markdown
ripgrep is a line-oriented search tool that recursively searches the current
directory for a regex pattern. By default, ripgrep will respect gitignore rules
and automatically skip hidden files/directories and binary files. ripgrep
has first class support on Windows, macOS and Linux, with binary downloads
available for [every release](https://github.com/BurntSushi/ripgrep/releases).
ripgrep is similar to other popular search tools like The Silver Searcher, ack
and grep.
```

It is quoted from [ripgrep 13.0.0's README.md](https://github.com/BurntSushi/ripgrep/blob/af6b6c543b224d348a8876f0c06245d9ea7929c5/README.md)
at commit `af6b6c54`. ripgrep is published under the MIT license and the Unlicense.

SQLite's home page states two facts, what it is and how much it is used. Its first sentence packs six adjectives,
which a pitch written with this skill would turn into a list.

```text
SQLite is a C-language library that implements a small, fast, self-contained,
high-reliability, full-featured, SQL database engine. SQLite is the most used
database engine in the world.
```

It is quoted from [sqlite.org](https://sqlite.org/index.html), read on 2026-12-11. SQLite and its site are in the
public domain.

## The numbers to compare with

<!-- targets: written by skill.py -->
No range is measured for this type. Its lines are fragments and short sentences, which the sentence
measures do not describe, so follow the examples above instead.
<!-- end of targets -->
