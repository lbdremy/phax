# Writing an explanation

An explanation helps the reader understand. It answers why the tool works the way it does, what problem it solves
and what it costs, so the reader reads it when they are not in the middle of a task. They want to see how the ideas
fit together, which is why an explanation is the type of page where the links between sentences matter most.

## What the page does

Start from the problem that the reader knows, and then bring in the idea that answers it. Each new idea should
follow from the one before, because the reader builds their understanding in the order that you give it. Say what
the approach costs and which other approaches exist, since a reader who knows the trade-off understands the choice.

An explanation does not give steps. When the reader needs to act, link to the how-to guide or the tutorial that
says how.

## How its sentences read

Explanations in the praised documentation have the longest sentences of the four types, because a sentence often
holds a cause and its effect together. That works when a word such as "because", "so" or "however" says how the
two parts are related. Keep the terms the same from one paragraph to the next, so that the reader can tell that you
are still talking about the same thing.

## An example from the praised documentation

This passage comes from the Rust Book and explains what trait objects cost. It says what Rust does, why it has to, and what that costs.
Its last sentence weighs the cost against what the reader gained in the chapter's examples.

```text
When we use trait objects, Rust must use dynamic dispatch. The compiler doesn't know all the types that might be
used with the code that's using trait objects, so it doesn't know which method implemented on which type to call.
Instead, at runtime, Rust uses the pointers inside the trait object to know which method to call. This lookup
incurs a runtime cost that doesn't occur with static dispatch. Dynamic dispatch also prevents the compiler from
choosing to inline a method's code, which in turn prevents some optimizations. However, we did get extra
flexibility in the code that we wrote in Listing 17-5 and were able to support in Listing 17-9, so it's a trade-off
to consider.
```

It is quoted from [chapter 17 of The Rust Programming Language](https://github.com/rust-lang/book/blob/72b2348d78082d6a09a666a64578655efbdc17c3/src/ch17-02-trait-objects.md)
at commit `72b2348d`. The book is published under the MIT or Apache 2.0 license.

## Two more examples

The PostgreSQL documentation weighs what preloading a library gains against what it costs, and says when to use
another setting instead.

```text
Other libraries can also be preloaded. By preloading a shared library, the library startup time is avoided when
the library is first used. However, the time to start each new server process might increase slightly, even if
that process never uses the library. So this parameter is recommended only for libraries that will be used in most
sessions. Also, changing this parameter requires a server restart, so this is not the right setting to use for
short-term debugging tasks, say. Use session_preload_libraries for that instead.
```

It is quoted from [the PostgreSQL 15.1 chapter on server configuration](https://github.com/postgres/postgres/blob/c5dc80c1bc216f0e21a2f79f5e0415c2d4cfb35d/doc/src/sgml/config.sgml) at commit
`c5dc80c1`. PostgreSQL is published under the PostgreSQL License.

Django's template documentation answers the question that the reader is about to ask, and gives two cases where
the answer applies.

```text
Why would you want to turn it off? Because sometimes, template variables contain data that you intend to be
rendered as raw HTML, in which case you don't want their contents to be escaped. For example, you might store a
blob of HTML in your database and want to embed that directly into your template. Or, you might be using Django's
template system to produce text that is not HTML -- like an email message, for instance.
```

It is quoted from [The Django template language](https://github.com/django/django/blob/7dfd29b84e5a27d61ae62cb5ed9122d5a99ee1be/docs/ref/templates/language.txt) at commit `7dfd29b8`. Django
is published under the BSD 3-Clause license. Django files the page under its reference, but this passage explains.

## The numbers to compare with

<!-- targets: written by skill.py -->
Each range goes from the lowest to the highest value among the praised documentation sets listed under the
table, so a page that falls inside a range reads like them on that measure.

| Measure | The praised documentation |
|---|---|
| Words per sentence, on average | 17 to 20 |
| Sentences longer than 25 words | 14% to 24% |
| Appositions, per 100 words | 0.3 to 0.4 |
| Colons, per 100 sentences | 8 to 25 |
| Semicolons, per 100 sentences | 2 to 4 |
| Parentheses, per 100 sentences | 3 to 16 |
| Linking words such as because or so, per 100 words | 2.0 to 2.4 |
| Sentences that share a word with the one before | 66% to 73% |

- Django 4.1.3
- PostgreSQL 15.1
- The Rust Book
<!-- end of targets -->
