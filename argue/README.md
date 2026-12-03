# argue

A side chat that argues with Claude's last response, in a side pane.

## Why I made it

Claude often adds more than I asked for: a new helper with one user, an option nobody needs,
a new dependency for a few lines of code. I do not always notice it.

So I ask a second time, in a side chat: "What in your last response is not needed?" The side
chat reads the whole main conversation, so it knows what I asked for and what Claude did.

The answers of the side chat are not added to the main conversation. I read them, and I
decide what to send to Claude.

## Install

```
claude plugin marketplace add achapla/cc-mods
claude plugin install argue@cc-mods
```

## Commands

| Command | What it does |
| --- | --- |
| `/argue` | Asks the question of the project's file about the last response |
| `/argue <question>` | Asks my own question, or a follow-up question |
| `/argue send` | Puts the last answer in my prompt box, so I can change it and send it to Claude |
| `/argue clear` | Empties the side chat |
| `/argue help` | Lists the commands |

The answer shows in the Argue pane. It can take up to a minute, and I can keep typing in that
time. Only one question can wait at a time.

When I type `/argue` while Claude is working, the question is asked after the turn ends.

## How it works

Each question is one request to the model. The request holds, in this order:

1. The main conversation, exactly as Claude Code sent it the last time.
2. Three fixed lines (this is a side chat, answer with text only, do not continue the work),
   and the rules of the project's file.
3. The side chat so far.
4. The new question.

Part 1 is the same text that the main conversation already sent. So the model reads it from
the prompt cache (a store of text the model has read before, which costs much less to read
again). Under each answer, the pane shows how much came from the cache, for example
`96% of the 48k input tokens came from the cache.`

The side chat is always placed after the newest main conversation. When I ask a follow-up
question after Claude did more work, each old question gets a note that says how old it is.
So "your last response" in an old question is not read as the newest response.

The side chat is kept only for the session. It starts empty in a new session, after a resume
and after `/clear`.

## The file of the project

The mod has no rules of its own. Each project says how the side chat must judge, in the file
`.claude/argue.md` at the project root. The file has two sections:

```
# Rules

You judge the product flow of the work above. You wrote it, but do not defend it.
First walk through the flow step by step, as the user sees it. Then list every new
state, step and screen, and say for each one who needs it today.

## Removed on purpose

- Drafts on a live assessment. Every Save makes the next version live.

# Question

Walk through the flow of your last response. What in it is not needed?
```

- `# Rules` is sent with every question.
- `# Question` is what `/argue` asks when I type no question.
- A smaller heading, such as `## Removed on purpose`, is part of its section.

So one project can judge the product flow, and another one the code. A list of things I removed
on purpose keeps the answers the same over a long time.

The file is read again for each question, so a change counts at once.

When the file is missing, or a section is missing, empty or has a wrong name, `/argue` asks
nothing and says what is wrong.

## Limits

- The side chat uses the same model as the main conversation. A different model is not
  possible, because then the cache would not be used.
- The side chat cannot open files or run commands. It knows only what is in the main
  conversation.
- The cache is kept for a short time. When I ask after a long break, or after `/model`, the
  whole main conversation is read at the full price. The line under the answer then shows a
  low number.
- The command itself is written into the main conversation, like every slash command. So
  Claude can later see my question, but not the answer.
- The same model wrote the response and judges it. My rules tell it not to defend its work,
  but it can still be too kind.

## Check and test

I run both from the `cc-mods` folder:

```
claude plugin validate argue
claude plugin test argue
```
