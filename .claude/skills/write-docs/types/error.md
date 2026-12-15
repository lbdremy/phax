# Writing an error message

An error message is what a program prints when it cannot do what the reader asked. The reader is in the middle of a
task, and they read the message closely, because the fix depends on it. Nothing introduces it, so it must stand alone.
This type is for the messages of a command line and of its libraries. It covers what a command prints on standard
error, and the text of each error type that the code raises.

## What the message does

A message says what is wrong, then where and why, then what to do. It keeps that order, because the reader looks for
the problem first and the remedy last.

- **The main message** names the problem in one line and in the reader's terms. It names their file, their flag or
  their input. It makes sense on its own, because a list of errors or a log may show only that line.
- **Where and why** point at the place that caused it, such as the path, the line, the key or the flag. They show the
  value as the reader wrote it, so that the reader recognises it. When the program knows that two things disagree but
  not which one is wrong, it says what disagrees rather than guesses.
- **The help** says what the reader can do, on a line of its own. Only the help suggests a fix, and it states a fact
  rather than asks "did you mean". When the program knows the corrected value or command, the help gives it.
- **More** says where to read the long form, when one exists. It gives a command or an address.

When the program meets an error that it did not foresee, the message says so plainly. It gives the way to report it and
where the debug information was written. Many errors of one kind go under one header, so that the reader finds theirs.

## How its lines read

The main message and the help are lines, not paragraphs. Each starts with a lowercase letter and ends with no period,
unless it needs more than one sentence. Names, paths, flags and values go in backticks. The present tense says how
things are now, so a value "is missing" rather than "was not found".

The message names the reader's things and leaves the program out. It does not speak as "I" or "we", and it never
blames the reader, so it avoids words such as "illegal", "invalid" and "wrong". It says what the value is and what
was expected instead. A longer explanation, behind a code or in the manual, follows the rules of the skill.

## An example from the praised documentation

rustc prints this message when a program uses `True` for the boolean value. The header names the problem, the next
lines show the code as written, and the help gives the corrected line. The last line says where to read more.

```text
error[E0425]: cannot find value `True` in this scope
  --> $DIR/bool_typo_err_suggest.rs:5:13
   |
LL |     let x = True;
   |             ^^^^ not found in this scope
   |
help: you may want to use a bool value instead
   |
LL |     let x = true;
   |             ~~~~
```

```text
For more information about this error, try `rustc --explain E0425`.
```

It is quoted from [rust 1.83.0's tests/ui/suggestions/bool_typo_err_suggest.stderr](https://github.com/rust-lang/rust/blob/90b35a6239c3d8bdabc530a6a0816f7ff89a0aaf/tests/ui/suggestions/bool_typo_err_suggest.stderr)
at commit `90b35a62`. Rust is published under the MIT and Apache 2.0 licenses.

## Two more examples

Cargo prints this error when a build needs a new lock file but the reader passed `--locked`. The first line says the
state and the flag that caused it. The second line says what to do instead.

```text
error: the lock file [ROOT]/foo/Cargo.lock needs to be updated but --locked was passed to prevent this
If you want to try to generate the lock file without accessing the network, \
remove the --locked flag and use --offline instead.
```

It is quoted from [Cargo 0.66's tests/testsuite/offline.rs](https://github.com/rust-lang/cargo/blob/4bc8f24d3e899462e43621aab981f6383a370365/tests/testsuite/offline.rs)
at commit `4bc8f24d`, where the test pins the text. The backslash joins the two halves of one line. Cargo is
published under the MIT and Apache 2.0 licenses.

The Command Line Interface Guidelines give this message as an example of an error rewritten for people. It says what
failed, then the command that fixes it. It is two sentences, so it keeps its capitals and periods.

```text
Can’t write to file.txt. You might need to make it writable by running ‘chmod +w file.txt’.
```

It is quoted from the Errors section of [clig.dev](https://clig.dev/#errors), by Aanand Prasad, Ben Firshman, Carl
Tashian and Eva Parish.

## The numbers to compare with

<!-- targets: written by skill.py -->
No range is measured for this type. Its lines are fragments and short sentences, which the sentence
measures do not describe, so follow the examples above instead.
<!-- end of targets -->
