# Writing the text inside an application

The text inside an application is met by someone who came to do something else. They scan the window, read what they
think they need, and stop as soon as they know what to do. So this text is short, it stands beside the thing it speaks
of, and it leads to an action. This type is for the first screen, for a screen that is empty, and for the words that
explain what is shown, such as a side panel, a legend or the line under a title.

Text cannot repair a confusing screen. When you need a paragraph to explain where to click, say so, because the screen
is the thing to change.

## What holds for all of them

- **The essential comes first**, because the reader may stop at any point. What can be skipped says so in its title,
  before its text and not after it.
- **The controls make sense alone.** Many people look at the buttons before the text above them. A button starts with
  a verb and says what happens, so it says "Copy the message" and not "OK".
- **The action is there.** If the text names something to do, its button, its link or its command stands beside it.
- **Each text adds something.** A sentence that repeats the title or the label costs a reading, so leave it out.
- **One thing keeps one word**, the same in the title, the button and the panel. "We" is avoided, since nobody can tell
  who speaks.
- **A state is not a step.** What the application already knows goes in a quiet line, never in the list of things to do.

## The first screen

The person has just arrived, and they have not decided to learn anything yet. Give them these parts in this order.

1. **The state**, as the title.
2. **What they gain**, in one or two sentences. A term that they do not know gets its meaning here.
3. **The one action that is always needed**, with its control. It is the only one that looks like the main action.
4. **What happens next**, in one sentence, so that they know when it has worked.
5. **What is optional**, marked as optional in its title.

When the result is something to look at, show a small example of it and say that it is an example. Say plainly what
happens to their work and where their data goes, at the action that sends it.

## The empty screen

An empty place says what is so, what will be there, and how to get it there. It is quieter than the first screen, and
one line is often enough.

- Write one text for each reason why the place can be empty. A list with nothing in it yet, a filter that matches
  nothing and a tool that is missing are three texts.
- Never say that there is nothing while something is still loading.
- Keep nothing there that the person needs later, because the text goes when the place fills.

## The text that explains what is shown

The person looks at a drawing or a result and wonders what it means.

- Speak of the thing that is selected, beside it, and change when the selection changes.
- Say what the result means in one or two sentences, then what it does not tell. Link to the page that explains the
  rest.
- A setting says what it does when it is on. The opposite follows by itself.
- A legend names each mark in the words of the drawing, and leaves out the marks that are not there.

## How its sentences read

The rules of the skill still hold, on less text. A title and a button have no period. A sentence has one. Two linked
sentences read better than four fragments, and a third sentence usually belongs on another page.

## Examples from praised applications

VS Code writes this in its source control view when the open folder has no repository. The first sentence is the state,
the second is the gain, and the third line is the button. The view has other texts for when Git is missing and for when
no folder is open.

```text
The folder currently open doesn't have a Git repository. You can initialize a repository which will enable source control features powered by Git.
[Initialize Repository](command:git.init?%5Btrue%5D)
```

It is quoted from [VS Code's extensions/git/package.nls.json](https://github.com/microsoft/vscode/blob/2b340e82846db589c2575b1aee8aa9edb49c1479/extensions/git/package.nls.json)
at commit `2b340e82`. VS Code is published under the MIT license.

Excalidraw says this in its empty library. One line gives the action and what it does.

```text
Select an item on canvas to add it here.
```

Its opening screen says where the person's work is kept, and what could go wrong with it.

```text
Your drawings are saved in your browser's storage.
Browser storage can be cleared unexpectedly.
Save your work to a file regularly to avoid losing it.
```

Both are quoted from [Excalidraw's locales/en.json](https://github.com/excalidraw/excalidraw/blob/65d0ecd9010eb5aaba3e504ca7c5bf851e36489e/packages/excalidraw/locales/en.json)
at commit `65d0ecd9`. Excalidraw is published under the MIT license.

Lighthouse defines a measure beside its value, in one sentence followed by a link. Under the list of accessibility
checks, it says what they cannot tell.

```text
Largest Contentful Paint marks the time at which the largest text or image is painted.
```

```text
Automatic detection can only detect a subset of issues and does not guarantee the accessibility of your web app
```

Both are quoted, without their links, from [Lighthouse's locales/en-US.json](https://github.com/GoogleChrome/lighthouse/blob/bae573ffaf7a096377d67e3d21f8cdaaf165a51d/shared/localization/locales/en-US.json)
at commit `bae573ff`. Lighthouse is published under the Apache 2.0 license.

## A first screen rewritten

This is the opening of one of our own tools, before and after. The tool checks a project's architecture, and a coding
agent writes the file it needs. The buttons are in brackets.

```text
Before
This project has no standard yet
A standard is a file that describes the architecture of your project, so that the tool can check that the code keeps it.
1. Check that the tool is installed
2. Connect your agent to this window
   Once it is connected, it knows what you are looking at here, so you can write "this one" instead of a name.
   What you look at is sent with your message to the service that runs its model. You can skip this step.   [Connect]
3. Ask for the first standard
   Open your agent in this project, and give it this message.   [Copy]
```

```text
After
This project has no standard yet
A standard is a file that names the layers of your program, such as its core or its command line, and says what each
may import. The tool then refuses the code that breaks it.
Ask your agent for the first standard
   Open your agent in this project, and give it this message.   [Copy the message]
   It reads your code, writes the standard, and brings you what only you can decide. The layers are drawn here as soon
   as the file exists.
Optional: connect your agent to this window
   It then knows what you are looking at here, so you can write "this one" instead of a name. What you look at is sent
   with your message to the service that runs its model.   [Connect]
The tool is installed.
```

The one step that everybody needs came last, after a state written as a step and a step that could be skipped. It now
comes first, and it says what happens next. The optional part says so in its title. A small drawing beside the text,
marked as an example, shows what the person will get.

## Where these rules come from

- Text helps most beside the thing and at the moment it is needed, and in an application that is unusual. In a study of
  more than 45,000 players, it made a difference in the most complex of three games and none in the two simpler ones
  ([Andersen and others, 2012](https://doi.org/10.1145/2207676.2207687)).
- Less text, built on a real task, teaches faster. Learners needed 40% less time with a short manual than with a
  commercial one ([Carroll and others, 1987](https://doi.org/10.1207/s15327051hci0302_2)).
- The three jobs of an empty screen come from
  [Nielsen Norman Group](https://www.nngroup.com/articles/empty-state-interface-design/), and verbs on the controls from
  [Apple](https://developer.apple.com/design/human-interface-guidelines/writing).
- That people scan a window, controls first, is how [Microsoft](https://learn.microsoft.com/en-us/windows/win32/uxguide/text-ui)
  asks to design for it. It cites no study.
- That a state is not a step, and that the optional part says so in its title, are our own practice.

## The numbers to compare with

<!-- targets: written by skill.py -->
No range is measured for this type. Its lines are fragments and short sentences, which the sentence
measures do not describe, so follow the examples above instead.
<!-- end of targets -->
