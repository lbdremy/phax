---
name: write-docs
description: Write or rewrite a page of documentation so that a reader understands it the first time they read it. Use it for any page that a person reads to learn or use a tool, whether a tutorial, a how-to guide, an explanation, a reference page, a README, or a command line's help and manual. Use it too for the text inside an application, such as its first screen, an empty screen or a side panel.
---

# Write documentation that reads the first time

Readers told us that they had to read our pages twice, so we measured our pages against documentation that
developers praised before 2023. Our sentences were no longer than theirs and our words were no rarer, but each of
our sentences carried two or three ideas at once. This skill says how to give each idea its own place, and how to
keep the sentences linked so that the text still flows.

## Know which type of page you are writing

Documentation has four types of page, which Diátaxis names after what the reader needs from each. A tutorial is a
lesson that a new reader follows to learn the tool. A how-to guide gives the steps to reach one goal that the reader
already has. An explanation says why the tool works the way it does. A reference page describes the machinery,
entry by entry, for a reader who looks something up. A command line's help and its manual are reference too, but
each has a form of its own, so each has its own file, `types/help.md` and `types/manual.md`.

Some texts are not pages, because their reader did not come to read. The text inside an application is one of them, and
`types/app.md` is for its first screen, its empty screens and what explains the things it shows.

Each type asks for a different page, so decide which one you are writing before you start. Then read its file in
`types/`, which says what the page does, how its sentences read, and what the praised documentation measures for
that type. A page that mixes two types is harder to follow, because the reader cannot tell what it is for. When you
rewrite such a page, keep it whole and say that it could be split, since splitting it is not your decision alone.

The rules below hold for every type.

## Before you write

Start by naming the reader. Most of the time it is a developer who has never seen the project. They want to know
what it can do for them, so write down what they already know and what they do not know yet.

Then list the terms that the page needs. Each term that the reader does not know gets a sentence that says what it
is. That sentence comes before the first sentence that uses the term.

## Give each idea its own clause

An idea needs a subject and a verb of its own. It can have a sentence of its own, or a clause that a linking word
attaches to the sentence before. The mistake to avoid is adding a second idea by setting a phrase next to the
first one, because the reader then has to guess how the two are related. Four forms do that, and our pages used
them far more often than the praised documentation did.

- An apposition is a phrase placed after a noun to define it, as in "the baseline, a file of accepted findings,".
- A colon that introduces a detail or a consequence leaves the reader to work out which one it is.
- A semicolon joins two sentences into one without saying what links them.
- Parentheses hold a remark that interrupts the sentence the reader is in the middle of.

Here is a sentence that uses all four, followed by the same ideas written so that each link is said.

```text
Before: The baseline, a committed file of accepted findings, can only shrink: a new finding fails the check (the
old ones still pass); nothing else changes.

After: The baseline is a file in the repository that lists the findings you have accepted. It can only shrink,
because any new finding makes the check fail, while the findings that are already in it still pass.
```

Here is the same fault in one of our own pages, the explanation of why holdline exists, and the paragraph that
replaced it. The new paragraph keeps every claim, says what a protected configuration is for, and drops the image
of a door.

```text
Before: Protecting the linter's configuration closes the second door for the whole project, but one line at a time
it stays open: a `// oxlint-disable-next-line` above an error makes the gate pass, and nothing tells the maintainer
that a new one came in.

After: You can stop the agent from turning a rule off for the whole project if you protect the linter's
configuration file, so that the agent cannot edit it. But the agent can still turn the rule off for a single line,
because a comment such as `// oxlint-disable-next-line` above the error is enough to make the check pass. When that
happens, nothing tells you that a new comment came in.
```

A colon is still the right way to introduce a list or a code block. Parentheses are still the right place for an
abbreviation or a unit.

## Keep the sentences linked

Removing the packing does not mean cutting every sentence in two. When a sentence is cut and nothing says how its
halves are related, the reader has to work out the link again. That is the same work that the packed sentence
asked of them. So keep an idea and its reason in one sentence with "because", "so", "when", "but" or "which". Then
start the next sentence with a word that points back to the one before.

A linking word is a claim of its own, so use only the link that the facts support. If the page says two things
side by side without saying that one causes the other, write "and" or "also", not "because" or "so".

```text
Too choppy: An agent can make a gate pass in two ways. It can fix the code. It can turn the rule off. Nothing
tells you.

Linked: An agent can make a gate pass in two ways, either by fixing the code or by turning off the rule that fails.
When it turns the rule off, nothing tells you that it did.
```

The praised documentation has sentences of about 15 to 18 words on average, and about one in six is longer than 25
words. A long sentence reads well when its parts come in the order that the reader needs them. Each part should be
joined to the one before by a word that says how it follows.

## Keep related words close

Put the subject near the start of the sentence and its verb soon after it, without a long phrase between them. If
the subject needs a description, give that description a sentence of its own before it.

## Say it plainly

Use the words that a developer uses for the thing. Prefer a verb to a noun made from a verb, so write "when the
check fails" and not "on failure of the check". Avoid images that the reader has to translate back, such as
"closes the door" for "stops the agent from turning a rule off".

## Keep every claim

A rewrite changes how the page says things, never what it says. Every fact, condition, limit and example of the old
page stays in the new one, and no claim is added. Keep the headings, the links, the code blocks and the tables
unless they were part of the problem.

## When you change a page later

When a change touches a paragraph, rewrite the whole paragraph instead of inserting the new detail into a sentence.
Inserting one detail at a time is how our pages became hard to read.
