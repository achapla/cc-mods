# todo-sessions

Keeps a list of the sessions I parked for later, each with a note on what to do next.

## Why I made it

Sometimes I stop in the middle of a session and want to continue on another day. If I close the
window, I forget the session. If I keep the window open, I have too many windows.

[open-sessions](../open-sessions) does not help here: it lists the sessions that did not close,
and a session leaves that list when I close it. This list keeps a session until I say it is done.

## Install

```
claude plugin marketplace add achapla/cc-mods
claude plugin install todo-sessions@cc-mods
```

## Commands

| Command | What it does |
| --- | --- |
| `/todo-sessions` | Shows the parked sessions: note, folder, age, and the command to open it again |
| `/todo-sessions add <note>` | Parks this session. It does not close the window |
| `/todo-sessions done` | Takes this session off the list |
| `/todo-sessions done <id>` | Takes another session off the list. The first letters of the id are enough |

`add` with no note uses the last prompt I typed since the session was opened. On a session that
is already parked, `add <note>` replaces the note, and `add` with no note keeps it.

When I open a parked session again, a small message shows the note for 15 seconds. The session
stays on the list until I type `/todo-sessions done`.

The command to open a session uses `dc`, my PowerShell function that runs `claude` with my own
flags. If you do not have a `dc`, type `claude` in its place.

## Colors

| Color | Meaning |
| --- | --- |
| Green | This session, or a command that worked |
| Purple | The transcript will be deleted in 8 to 14 days |
| Yellow | The transcript will be deleted in 7 days or fewer |
| Red | The transcript is gone, or can be deleted at any time |
| Blue | The command to copy |

A note with no color is a session with no problem. The exact colors follow the Claude Code theme.
To change them, edit `hooks/colors.ts`.

## Old sessions can disappear

Claude Code deletes the transcript of a session (the file with its conversation) when it has not
changed for 30 days. After that, the session cannot be opened again.

The list shows a warning when a transcript has 14 days left or fewer, and when it is gone. The
note stays on the list in both cases. To keep transcripts longer, set a higher number of days in
`settings.json`:

```
{ "cleanupPeriodDays": 90 }
```

The mod reads this setting for its warning.

## Where the list is

The files are in `todo-sessions` inside the Claude Code config folder (`CLAUDE_CONFIG_DIR`, or
`~/.claude`). There is one file for each parked session.
