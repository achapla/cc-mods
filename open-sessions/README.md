# open-sessions

Keeps a list of the sessions that did not close, with the command to open each one again.

## Why I made it

I work in many folders at the same time, with one session in each. Sometimes my PC crashes.
After that I have to remember which sessions were open, and find each one in
`claude --resume`, which shows only the sessions of the folder I am in.

## Install

```
claude plugin marketplace add achapla/cc-mods
claude plugin install open-sessions@cc-mods
```

## How it works

- When a session starts, the mod writes a small file that says the session is open.
- When I type a prompt, the mod saves it in the file (one short line), so I know what the
  session was about.
- When the session closes in the normal way, the mod marks the file as closed.

A crash does not close a session in the normal way, so its file stays open. After the crash,
the open files are the sessions that I lost.

A session without a person, such as `claude -p`, is not kept.

The files are in `open-sessions` inside the Claude Code config folder (`CLAUDE_CONFIG_DIR`, or
`~/.claude`). There is one file for each session, so sessions that run at the same time never
write the same file.

## Commands

| Command | What it does |
| --- | --- |
| `/open-sessions` | Shows the other sessions that did not close: folder, start time, last prompt, and the command to open it again |
| `/open-sessions forget <id>` | Takes one session off the list. The first letters of the id are enough |
| `/open-sessions forget all` | Takes all other sessions off the list |

The list also shows sessions that still run in another window. It cannot tell them apart from
lost ones.

The command uses `dc`, my PowerShell function that runs `claude` with my own flags. If you do not
have a `dc`, type `claude` in its place.

When I open a lost session again and close it in the normal way, it leaves the list.

`/open-sessions` also deletes the files of closed sessions, so the folder stays small.

## Colors

| Color | Meaning |
| --- | --- |
| Green | This session, or a command that worked |
| Yellow | How many other sessions did not close |
| Blue | The command to copy |

The exact colors follow the Claude Code theme. To change them, edit `hooks/colors.ts`.
