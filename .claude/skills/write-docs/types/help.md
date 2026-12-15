# Writing a command line's help

The help is what a command prints on `--help`, and often on `-h`. The reader reads it in the terminal while they type
a command, so they want the answer to one question and then their prompt back. Nothing on the screen introduces the
help, so it must stand alone. The full detail belongs to the manual, which has its own type in `manual.md`.

## What the help does

The help gives a summary line, the usage, a short description, the options and an example or two, in that order. It
ends by saying where the manual is, as a command or an address, so that a reader who needs more knows where to go.
It fits on one screen, because a reader in the middle of a task does not scroll through a page.

- **The summary line** says what the command does, in a phrase that starts with a verb. It is the line that lists of
  commands show, so it must make sense without the rest.
- **The description** says what the command does in the usual case and what it does by default, in two or three
  sentences. Anything longer moves to the manual.
- **An option** gets one line, which starts with a verb that says what the option does. A short line may be a
  fragment, but every option of the program uses the same form. When the option has a default, the line gives it in
  the notation the tool's own help uses.
- **The exit codes** get one line each, with the condition that returns the code. Leave out a code whose meaning the
  reader can guess, such as 0 for success.

Some tools have two levels of help, such as `-h` for one line per option and `--help` for more. Then the short level
keeps the one-line form, and the long level says in full sentences what the option overrides, needs or changes.

## How its lines read

The summary and the option lines are fragments that start with a verb in the imperative, such as "Build all
packages". They never start with "This option" or the option's own name. The description and the long help are
sentences, so the rules of the skill hold for them. Each line keeps to one idea, because a reader scans the list for
the one option they need.

## An example from the praised documentation

ripgrep's help opens with this text. It says what the program does and what it does by default, then how to get the
short and the long help, and then where the project lives.

```text
ripgrep (rg) recursively searches the current directory for a regex pattern.
By default, ripgrep will respect gitignore rules and automatically skip hidden
files/directories and binary files.

Use -h for short descriptions and --help for more details.

Project home page: https://github.com/BurntSushi/ripgrep
```

It is quoted from [ripgrep 13.0.0's crates/core/app.rs](https://github.com/BurntSushi/ripgrep/blob/af6b6c543b224d348a8876f0c06245d9ea7929c5/crates/core/app.rs)
at commit `af6b6c54`. ripgrep is published under the MIT license and the Unlicense.

## Two more examples

The help of `cargo build` is written in its source as a summary and one line per option. Each line starts with a
verb, and the help ends by naming the command that opens the manual.

```text
        .about("Compile a local package and all of its dependencies")
        .arg_quiet()
        .arg_package_spec(
            "Package to build (see `cargo help pkgid`)",
            "Build all packages in the workspace",
            "Exclude packages from the build",
        )
        .arg_jobs()
```

```text
        .after_help("Run `cargo help build` for more detailed information.\n")
```

It is quoted from [Cargo 0.66's src/bin/cargo/commands/build.rs](https://github.com/rust-lang/cargo/blob/4bc8f24d3e899462e43621aab981f6383a370365/src/bin/cargo/commands/build.rs)
at commit `4bc8f24d`. Cargo is published under the MIT and Apache 2.0 licenses.

ripgrep gives each flag a short help for `-h` and a long help for `--help`. The short one names the job, and the long
one says what the flag does and what it overrides.

```text
fn flag_case_sensitive(args: &mut Vec<RGArg>) {
    const SHORT: &str = "Search case sensitively (default).";
    const LONG: &str = long!(
        "\
Search case sensitively.

This overrides the -i/--ignore-case and -S/--smart-case flags.
"
    );
```

It is quoted from [ripgrep 13.0.0's crates/core/app.rs](https://github.com/BurntSushi/ripgrep/blob/af6b6c543b224d348a8876f0c06245d9ea7929c5/crates/core/app.rs)
at commit `af6b6c54`. ripgrep is published under the MIT license and the Unlicense.

## The numbers to compare with

<!-- targets: written by skill.py -->
No range is measured for this type. Its lines are fragments and short sentences, which the sentence
measures do not describe, so follow the examples above instead.
<!-- end of targets -->
