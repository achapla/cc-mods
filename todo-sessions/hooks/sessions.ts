// One parked session as the mod keeps it, in a file named after the session id.
export type ParkedSession = {
  id: string
  // The project folder of the session. `claude --resume` finds the session only from there.
  cwd: string
  // What to do next, as one line.
  note: string
  // When the session was parked first, in milliseconds since 1970.
  parkedAt: number
  // The file where Claude Code keeps the conversation.
  transcriptPath: string
}

// A parked session, with the time its transcript last changed, or null when the transcript is gone.
export type ListedSession = ParkedSession & { transcriptAt: number | null }

export type Request =
  | { action: 'list' }
  // A null note means that the person wrote none.
  | { action: 'add'; note: string | null }
  // A null target means the session of this window.
  | { action: 'done'; target: string | null }
  | { action: 'help'; problem: string }

// The longest part of a prompt that becomes a note.
export const MAX_PROMPT = 80

// Claude Code deletes a transcript after this many days, when the settings do not say another number.
export const DEFAULT_KEEP_DAYS = 30

// The list warns when a transcript has this many days left, or fewer.
export const WARN_DAYS = 14

// With this many days left, or fewer, the warning gets a stronger color.
export const SOON_DAYS = 7

const DAY = 86_400_000

// The file names that this mod writes: a session id and ".json".
export const FILE_NAME = /^[0-9A-Za-z-]+\.json$/

export const USAGE = [
  'How to use it:',
  '  /todo-sessions               show the parked sessions',
  '  /todo-sessions add <note>    park this session (with no note, your last prompt is the note)',
  '  /todo-sessions done          take this session off the list',
  '  /todo-sessions done <id>     take another session off the list (the first 8 letters of the id are enough)',
].join('\n')

export const fileOf = (folder: string, id: string): string => `${folder}/${id}.json`

// The parked session in a file, or null when the text is not one of this mod.
export const parkedOf = (text: string): ParkedSession | null => {
  try {
    const value: unknown = JSON.parse(text)

    if (typeof value !== 'object' || value === null) return null

    const { id, cwd, note, parkedAt, transcriptPath } = value as Record<string, unknown>

    if (typeof id !== 'string' || typeof cwd !== 'string' || typeof note !== 'string') return null
    if (typeof parkedAt !== 'number' || typeof transcriptPath !== 'string') return null

    return { id, cwd, note, parkedAt, transcriptPath }
  } catch {
    return null
  }
}

export const textOf = (session: ParkedSession): string => `${JSON.stringify(session, null, 2)}\n`

// Spaces and new lines become one space.
const lineOf = (text: string): string => text.replace(/\s+/g, ' ').trim()

// A prompt as one short line; a long prompt is cut.
export const promptLineOf = (text: string): string => {
  const line = lineOf(text)

  return line.length > MAX_PROMPT ? `${line.slice(0, MAX_PROMPT - 1)}…` : line
}

export const requestOf = (args: string): Request => {
  const line = lineOf(args)

  if (line === '') return { action: 'list' }

  const [verb = '', ...words] = line.split(' ')

  switch (verb.toLowerCase()) {
    case 'add':
      return { action: 'add', note: words.length === 0 ? null : words.join(' ') }
    case 'done':
      if (words.length > 1) return { action: 'help', problem: 'Write only one session id after "done".' }

      return { action: 'done', target: words[0] ?? null }
    default:
      return { action: 'help', problem: `"${verb}" is not something this command knows.` }
  }
}

const daysOf = (days: number): string => (days === 1 ? '1 day' : `${days} days`)

const ageOf = (ms: number, now: number): string => {
  const days = Math.floor((now - ms) / DAY)

  return days < 1 ? 'less than a day ago' : `${daysOf(days)} ago`
}

// The command that opens the session again. `dc` is my PowerShell function that runs `claude`
// with my flags, so the command works only in PowerShell.
export const resumeOf = (session: ParkedSession): string =>
  `cd '${session.cwd.replaceAll("'", "''")}'; dc --resume ${session.id}`

// The warning about the transcript, or null when it has enough days left.
export const warningOf = (transcriptAt: number | null, now: number, keepDays: number): string | null => {
  if (transcriptAt === null) return 'The transcript is gone, so this session cannot be opened again.'

  const left = Math.ceil((transcriptAt + keepDays * DAY - now) / DAY)

  if (left > WARN_DAYS) return null
  if (left <= 0) return 'Claude Code can delete the transcript at any time now. Open the session and send a prompt to keep it.'

  return `Claude Code deletes the transcript in about ${daysOf(left)}. Open the session and send a prompt to keep it.`
}

// The parked sessions, the newest first.
export const listOf = (
  sessions: readonly ListedSession[],
  currentId: string,
  now: number,
  keepDays: number,
): string => {
  if (sessions.length === 0) return 'No session is parked.'

  const rows = [...sessions]
    .sort((a, b) => b.parkedAt - a.parkedAt)
    .flatMap(session => {
      const isCurrent = session.id === currentId
      const warning = warningOf(session.transcriptAt, now, keepDays)

      return [
        '',
        session.note,
        `  ${session.cwd} · parked ${ageOf(session.parkedAt, now)}${isCurrent ? ' · this session' : ''}`,
        ...(warning === null ? [] : [`  Warning: ${warning}`]),
        // Without its transcript, only the id is useful: "done" needs it.
        ...(isCurrent ? [] : [session.transcriptAt === null ? `  id: ${session.id}` : `  ${resumeOf(session)}`]),
      ]
    })

  return [`${sessions.length === 1 ? '1 session is' : `${sessions.length} sessions are`} parked.`, ...rows].join('\n')
}
