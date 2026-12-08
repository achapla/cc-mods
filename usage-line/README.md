# usage-line

Shows the folder I started in, the time left in the prompt cache, my session cost, my context use,
and my limits in one line above the prompt.

![My usage line above the prompt](../docs/screenshots/usage-line.png)

## Why I made it

I want to see how much of my limits I used without typing a command. I also want to know if I
am using a limit too fast, before I reach it in the middle of some work.

I think this one is useful to most people who have limit windows on their account.

## Install

```
claude plugin marketplace add achapla/cc-mods
claude plugin install usage-line@cc-mods
```

## What the line shows

From left to right:

| Part | Example | Meaning |
| --- | --- | --- |
| Folder | `cc-mods` | The last folder name of the folder the session started in. A `cd` in a command does not change it; `/cd` and a move to a worktree do. A name longer than 20 characters is cut |
| User | `alex` | The part of my account email before the `@` |
| Model | `opus-5-5` | The model in use |
| Effort | `medium` | The effort level in use |
| Cache | `◕ 42m` | Time left before the prompt cache expires. Shown after the first model request |
| Cost | `$0.80` | The cost of this session |
| Context | `□□□□□□□□□□ 8%` | How full the context window is |
| 5-hour limit | `■■■■■■□□□□ 65% 1.1× 2h 7m` | Percent used, pace, and time until the reset |
| Weekly limit | `■■■□□□□□□□ 38% 0.9× 4d 0h` | The same for the 7-day window |

A part is left out when Claude Code does not give its value. For example, there are no limit
bars when the account has no limit windows.

When the terminal is narrow, the line gets shorter: first the bars get shorter, then the pace
goes away, then the reset times and the cache time go away, and last the bars go away and only
the percents stay.

## Show or hide parts

| Command | What it does |
| --- | --- |
| `/usage-show` | Lists the parts and says which are on |
| `/usage-show user off` | Hides one part |
| `/usage-show user on` | Shows it again |

The parts are `folder`, `user`, `model`, `effort`, `cache`, `cost`, `context` and `limits`.

The setting is the same for all projects and is kept between sessions. Other open sessions pick
up the change within 15 seconds.

## Pace

Pace is the percent of the limit I used, divided by the percent of the window's time that has
passed.

- `1.0×`: I reach the limit exactly when the window resets.
- Above `1.0×`: I reach the limit before the reset.
- Below `1.0×`: part of the limit is still unused at the reset.

When the pace is above `1.2×`, the line also says how long it takes until the limit is full,
for example `full in 1h 20m`.

No pace is shown in the first tenth of a window, because the number means little that early.

## Cache time

The prompt cache keeps the start of the conversation for 5 minutes or 1 hour after each model
request. While it is alive, the next prompt costs less and is faster. After it expires, the
next prompt sends the whole conversation again at full price.

- The time counts from when the last request was sent. Every new request starts it again.
- A request that wrote to the cache gives the lifetime: 1 hour or 5 minutes. A request that
  only read the cache keeps the lifetime of the last write.
- The pie empties as the time runs out: `●` more than 3/4 of the lifetime left, `◕` more than
  half, `◑` more than 1/4, `◔` less, and a red `○ gone` after it expires.
- It is green, and orange in the last fifth of its lifetime.
- Only the main conversation counts. A subagent has a cache of its own.
- It can be a little wrong in a safe way: a background summary can renew the cache without the
  line seeing it, so the line may say `○ gone` too early, but never too late. `/model` and
  `/compact` throw the cache away, and the line does not see that either.

## Colors

| Color | A limit bar with a pace | A bar with no pace |
| --- | --- | --- |
| Green | Pace from `0.66×` to `1.0×` | Below 75% |
| Orange | Pace above `1.0×` | From 75% |
| Red | Pace above `1.2×`, or 90% used | From 90% |
| Cyan | Pace below `0.66×` | |

The colors are the ones I like on my dark terminal. To change one, edit `hooks/colors.ts`.

## Bar styles

| Command | What it does |
| --- | --- |
| `/usage-style` | Shows the styles and the one in use |
| `/usage-style small` | `■■■■□□□□□□` |
| `/usage-style block` | `████░░░░░░` |
| `/usage-style thin` | `━━━━──────` |

The chosen style is kept between sessions. Other open sessions pick it up within 15 seconds.

## Check and test

I run both from the `cc-mods` folder:

```
claude plugin validate usage-line
claude plugin test usage-line
```
