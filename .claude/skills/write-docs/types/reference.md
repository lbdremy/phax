# Writing a reference page

A reference page describes the machinery, such as a command, a file format or an option. The reader comes to look
something up while they work, and they expect to find it in the same place on every entry. They read the part they
need and then go back to their work.

## What the page does

Give every entry the same structure, in the same order. For a command, that is what it does, its arguments and
options, what it prints or writes, how it fails and an example. Follow the way the tool is built, so that
the page has one entry for each command or each key. Be complete, because a reader who does not find an option will
think that it does not exist.

Describe without teaching. When a behaviour needs its reason, give the reason in a sentence or two, and link to the
explanation for the rest.

## How its sentences read

A reference sentence states a fact about the entry, with the entry as its subject. The praised reference pages
still link their sentences, because an option's effect often depends on a condition or has a cost. So say the
condition and the cost in sentences of their own, joined by words such as "when", "so" or "however".

## An example from the praised documentation

This passage comes from the PostgreSQL reference for `CREATE INDEX` and describes its `CONCURRENTLY` option. It
says what the option does, what it
costs and when to use it, each in its own sentence.

```text
PostgreSQL supports building indexes without locking out writes. This method is invoked by specifying the
CONCURRENTLY option of CREATE INDEX. When this option is used, PostgreSQL must perform two scans of the table, and
in addition it must wait for all existing transactions that could potentially modify or use the index to
terminate. Thus this method requires more total work than a standard index build and takes significantly longer to
complete. However, since it allows normal operations to continue while the index is built, this method is useful
for adding new indexes in a production environment. Of course, the extra CPU and I/O load imposed by the index
creation might slow other operations.
```

It is quoted from [the PostgreSQL 15.1 reference page for CREATE INDEX](https://github.com/postgres/postgres/blob/c5dc80c1bc216f0e21a2f79f5e0415c2d4cfb35d/doc/src/sgml/ref/create_index.sgml)
at commit `c5dc80c1`. PostgreSQL is published under the PostgreSQL License.

## Two more examples

React's reference for class components gives advice inside an entry, and each sentence adds one case.

```text
You don't need to wrap every component into a separate error boundary. When you think about the granularity of
error boundaries, consider where it makes sense to display an error message. For example, in a messaging app, it
makes sense to place an error boundary around the list of conversations. It also makes sense to place one around
every individual message. However, it wouldn't make sense to place a boundary around every avatar.
```

It is quoted from [the React reference for Component](https://github.com/reactjs/react.dev/blob/f35d831c928b1332e180f0a604caba661be78b91/beta/src/content/apis/react/Component.md) at commit
`f35d831c`. The React documentation is published under the Creative Commons Attribution 4.0 license.

The PostgreSQL reference for `pg_basebackup` describes one value of its `--wal-method` option. The entry says what
the value does, what it requires and when it saves space, each in a sentence of its own.

```text
stream
    Stream write-ahead log data while the backup is being taken. This method will open a second connection to the
    server and start streaming the write-ahead log in parallel while running the backup. Therefore, it will require
    two replication connections not just one. As long as the client can keep up with the write-ahead log data,
    using this method requires no extra write-ahead logs to be saved on the source server.
```

It is quoted from [the PostgreSQL 15.1 reference page for pg_basebackup](https://github.com/postgres/postgres/blob/c5dc80c1bc216f0e21a2f79f5e0415c2d4cfb35d/doc/src/sgml/ref/pg_basebackup.sgml)
at commit `c5dc80c1`. PostgreSQL is published under the PostgreSQL License.

## The numbers to compare with

<!-- targets: written by skill.py -->
Each range goes from the lowest to the highest value among the praised documentation sets listed under the
table, so a page that falls inside a range reads like them on that measure.

| Measure | The praised documentation |
|---|---|
| Words per sentence, on average | 14 to 16 |
| Sentences longer than 25 words | 7% to 14% |
| Appositions, per 100 words | 0.2 to 0.6 |
| Colons, per 100 sentences | 7 to 21 |
| Semicolons, per 100 sentences | 0 to 4 |
| Parentheses, per 100 sentences | 7 to 14 |
| Linking words such as because or so, per 100 words | 1.8 to 2.3 |
| Sentences that share a word with the one before | 58% to 73% |

- Django 4.1.3
- PostgreSQL 15.1
- Vue 2
- React (beta docs, 2022)
<!-- end of targets -->
