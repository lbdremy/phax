# Writing a how-to guide

A how-to guide gives the steps to reach one goal that the reader already has. Unlike the reader of a tutorial,
this reader knows the tool and is in the middle of their own work. They came to the page with a question such as
"how do I hold a second linter against the base?", so they want the steps that answer it and nothing else.

## What the page does

Name the goal in the title, with a verb, such as "Accept a debt" or "Run the check in CI". Say in the first lines
which situation the guide is for and what the reader needs before they start. Then give the steps in the order
they are done. When the reader's situation can differ, say so with a condition, such as "if the project already
has a baseline", and give the step for each case.

Leave out what the reader does not need for the goal. The reason a feature exists belongs in an explanation, and
the full list of a command's options belongs in the reference, so link to them instead.

## How its sentences read

Most sentences in a how-to guide tell the reader what to do, starting with the verb. Put the condition before the
action when there is one, because the reader needs to know whether a step applies before they do it. When a step
has a consequence that the reader would not expect, say it right after the step.

## An example from the praised documentation

This passage comes from the FreeBSD Handbook and explains how to upgrade a jail's base system. It says what to do first and when to do the
next step. It also says why the reader must give the version by hand, before the command that does it.

```text
To upgrade the basejail to a new version, first upgrade the host system as described in "Performing Major and
Minor Version Upgrades". Once the host has been upgraded and rebooted, the basejail can then be upgraded.
freebsd-update(8) has no way of determining which version is currently installed in the basejail, so the original
version must be specified. Use file(1) to determine the original version in the basejail.
```

It is quoted from [the Jails chapter of the FreeBSD Handbook](https://github.com/freebsd/freebsd-doc/blob/a9f81805c39b8a6e0ec6e87ce6d7151764ea850c/documentation/content/en/books/handbook/jails/_index.adoc)
at commit `a9f81805`. The Handbook is published under the FreeBSD Documentation License. In the original, the
last sentence ends before the command that it introduces.

## Two more examples

Django's guide to upgrading gives a step that only some readers need, so it starts with the condition and then
says what goes wrong without the step.

```text
If you are using caching provided by Django, you should consider clearing your cache after upgrading. Otherwise
you may run into problems, for example, if you are caching pickled objects as these objects are not guaranteed to
be pickle-compatible across Django versions. A past instance of incompatibility was caching pickled HttpResponse
objects, either directly or indirectly via the cache_page() decorator.
```

It is quoted from [How to upgrade Django to a newer version](https://github.com/django/django/blob/7dfd29b84e5a27d61ae62cb5ed9122d5a99ee1be/docs/howto/upgrade-version.txt) at commit
`7dfd29b8`. Django is published under the BSD 3-Clause license.

Django's guide to custom model fields gives a way out for a rare case, and says what the reader takes on with it.

```text
Finally, if your column requires truly complex SQL setup, return None from db_type(). This will cause Django's SQL
creation code to skip over this field. You are then responsible for creating the column in the right table in some
other way, but this gives you a way to tell Django to get out of the way.
```

It is quoted from [How to create custom model fields](https://github.com/django/django/blob/7dfd29b84e5a27d61ae62cb5ed9122d5a99ee1be/docs/howto/custom-model-fields.txt) at commit
`7dfd29b8`. Django is published under the BSD 3-Clause license.

## The numbers to compare with

<!-- targets: written by skill.py -->
Each range goes from the lowest to the highest value among the praised documentation sets listed under the
table, so a page that falls inside a range reads like them on that measure.

| Measure | The praised documentation |
|---|---|
| Words per sentence, on average | 15 to 17 |
| Sentences longer than 25 words | 9% to 16% |
| Appositions, per 100 words | 0.4 to 0.6 |
| Colons, per 100 sentences | 16 to 22 |
| Semicolons, per 100 sentences | 0 to 2 |
| Parentheses, per 100 sentences | 8 to 10 |
| Linking words such as because or so, per 100 words | 1.5 to 2.2 |
| Sentences that share a word with the one before | 49% to 68% |

- Django 4.1.3
- FreeBSD Handbook
- Vue 2
<!-- end of targets -->
