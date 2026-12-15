# Writing a tutorial

A tutorial is a lesson. The reader is new to the tool and wants to learn it by doing something with it, so they
follow your steps one after the other and trust that each one will work. That trust is yours to keep. When a step
fails, the reader cannot tell whether they made a mistake or the page did, and most of them stop there.

## What the page does

The page takes the reader from nothing to one small thing that works, such as a first audit or a first plan run. Say
at the start what they will have at the end and what they need before they begin. Then give the steps in the order
they are done, each with the command or the code to type and what the reader should see after it. End by saying
what they have now and where to go next.

Keep the explanations short, because the reader is busy following the steps. One sentence that says why a step is
needed is enough, and a link can lead to the explanation for the reader who wants more. Do not offer choices either.
A tutorial takes one path, and the other paths belong in the how-to guides.

## How its sentences read

A tutorial speaks to the reader as "you", or as "we" when the reader and the page build something together. Each
step starts with what the reader does, followed by why when the why helps them go on. Tell the reader what they
will see, so that they know the step worked.

## An example from the praised documentation

This passage comes from the Rust Book's guessing game, which is the tutorial that the rest of the book builds on.
Each sentence says what we do next and why, and the last two say why the reader is about to add a library.

```text
Next, we need to generate a secret number that the user will try to guess. The secret number should be different
every time so the game is fun to play more than once. We'll use a random number between 1 and 100 so the game
isn't too difficult. Rust doesn't yet include random number functionality in its standard library. However, the
Rust team does provide a `rand` crate with said functionality.
```

It is quoted from [chapter 2 of The Rust Programming Language](https://github.com/rust-lang/book/blob/72b2348d78082d6a09a666a64578655efbdc17c3/src/ch02-00-guessing-game-tutorial.md)
at commit `72b2348d`. The book is published under the MIT or Apache 2.0 license.

## Two more examples

The opening of React's tutorial on thinking in React says what the reader will do, in the order they will do it.

```text
React can change how you think about the designs you look at and the apps you build. When you build a user
interface with React, you will first break it apart into pieces called components. Then, you will describe the
different visual states for each of your components. Finally, you will connect your components together so that
the data flows through them. In this tutorial, we'll guide you through the thought process of building a
searchable product data table with React.
```

It is quoted from [Thinking in React](https://github.com/reactjs/react.dev/blob/f35d831c928b1332e180f0a604caba661be78b91/beta/src/content/learn/thinking-in-react.md) at commit `f35d831c`. The
React documentation is published under the Creative Commons Attribution 4.0 license.

Django's tutorial on writing a first patch explains why each kind of patch needs a test, and what the test must do.

```text
In most cases, for a patch to be accepted into Django it has to include tests. For bug fix patches, this means
writing a regression test to ensure that the bug is never reintroduced into Django later on. A regression test
should be written in such a way that it will fail while the bug still exists and pass once the bug has been fixed.
For patches containing new features, you'll need to include tests which ensure that the new features are working
correctly. They too should fail when the new feature is not present, and then pass once it has been implemented.
```

It is quoted from [Writing your first patch for Django](https://github.com/django/django/blob/7dfd29b84e5a27d61ae62cb5ed9122d5a99ee1be/docs/intro/contributing.txt) at commit `7dfd29b8`.
Django is published under the BSD 3-Clause license.

## The numbers to compare with

<!-- targets: written by skill.py -->
Each range goes from the lowest to the highest value among the praised documentation sets listed under the
table, so a page that falls inside a range reads like them on that measure.

| Measure | The praised documentation |
|---|---|
| Words per sentence, on average | 15 to 18 |
| Sentences longer than 25 words | 6% to 19% |
| Appositions, per 100 words | 0.2 to 0.8 |
| Colons, per 100 sentences | 19 to 29 |
| Semicolons, per 100 sentences | 0 to 4 |
| Parentheses, per 100 sentences | 4 to 12 |
| Linking words such as because or so, per 100 words | 2.1 to 2.8 |
| Sentences that share a word with the one before | 51% to 67% |

- Django 4.1.3
- PostgreSQL 15.1
- Vue 2
- React (beta docs, 2022)
- The Rust Book
<!-- end of targets -->
