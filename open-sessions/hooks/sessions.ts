// One session as the mod keeps it, in a file named after the session id.
export type SessionRecord = {
  id: string
  cwd: string
  // When the session started or was opened again, in milliseconds since 1970.
  startedAt: number
  // The last prompt that the person typed, cut to one short line, or null before the first one.
  lastPrompt: string | null
  isOpen: boolean
}

export type Request =
  | { action: 'list' }
  | { action: 'forget'; target: string }
  | { action: 'help'; problem: string }

// The longest part of a prompt that the list shows.
export const MAX_PROMPT = 80

// The file names that this mod writes: a session id and ".json".
export const FILE_NAME = /^[0-9A-Za-z-]+\.json$/

export const USAGE = [
  'How to use it:',
  '  /open-sessions                 show the sessions that did not close',
  '  /open-sessions forget <id>     take one session off the list (the first 8 letters of the id are enough)',
  '  /open-sessions forget all      take all sessions off the list, except this one',
].join('\n')

export const fileOf = (folder: string, id: string): string => `${folder}/${id}.json`

// The record in a file, or null when the text is not a record of this mod.
export const recordOf = (text: string): SessionRecord | null => {
  try {
    const value: unknown = JSON.parse(text)

    if (typeof value !== 'object' || value === null) return null

    const { id, cwd, startedAt, lastPrompt, isOpen } = value as Record<string, unknown>

    if (typeof id !== 'string' || typeof cwd !== 'string' || typeof startedAt !== 'number') return null
    if (typeof isOpen !== 'boolean') return null

    return { id, cwd, startedAt, lastPrompt: typeof lastPrompt === 'string' ? lastPrompt : null, isOpen }
  } catch {
    return null
  }
}

export const textOf = (record: SessionRecord): string => `${JSON.stringify(record, null, 2)}\n`

// A prompt as one short line: spaces and new lines become one space, and a long prompt is cut.
export const promptLineOf = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()

  return line.length > MAX_PROMPT ? `${line.slice(0, MAX_PROMPT - 1)}…` : line
}

export const requestOf = (args: string): Request => {
  const words = args.trim().split(/\s+/).filter(word => word !== '')

  if (words.length === 0) return { action: 'list' }

  if (words[0]?.toLowerCase() === 'forget') {
    if (words.length === 2) return { action: 'forget', target: words[1] ?? '' }

    return { action: 'help', problem: 'Write one session id after "forget", or "all".' }
  }

  return { action: 'help', problem: `"${words[0]}" is not something this command knows.` }
}

const two = (n: number): string => String(n).padStart(2, '0')

// The local date and time, such as 2026-11-02 14:05.
export const timeOf = (ms: number): string => {
  const d = new Date(ms)

  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

// The command that opens the session again. `dc` is my PowerShell function that runs `claude`
// with my flags, so the command works only in PowerShell.
export const resumeOf = (record: SessionRecord): string =>
  `cd '${record.cwd.replaceAll("'", "''")}'; dc --resume ${record.id}`

// The open sessions, the newest first.
export const openOf = (records: readonly SessionRecord[]): SessionRecord[] =>
  records.filter(record => record.isOpen).sort((a, b) => b.startedAt - a.startedAt)

export const listOf = (records: readonly SessionRecord[], currentId: string | null): string => {
  const open = openOf(records)
  const others = open.filter(record => record.id !== currentId)

  if (others.length === 0) {
    return 'No other session is open or left open. Every other session closed in the normal way.'
  }

  const rows = open.flatMap(record => {
    const isCurrent = record.id === currentId
    const about = [`started ${timeOf(record.startedAt)}`]

    if (record.lastPrompt !== null) about.push(`last prompt: "${record.lastPrompt}"`)

    return [
      '',
      isCurrent ? `${record.cwd}   (this session)` : record.cwd,
      `  ${about.join(' · ')}`,
      ...(isCurrent ? [] : [`  ${resumeOf(record)}`]),
    ]
  })

  const count = others.length === 1 ? '1 other session' : `${others.length} other sessions`

  return [
    // Claude Code writes the mod's name before the first line, so the list starts on the next line.
    `${count} did not close. Some can still be running in another window.`,
    ...rows,
    '',
    'When you open a session again and close it in the normal way, it leaves this list.',
  ].join('\n')
}

// The open sessions that "forget <target>" takes off the list. The current session stays.
export const forgetOf = (
  records: readonly SessionRecord[],
  target: string,
  currentId: string | null,
): SessionRecord[] => {
  const open = openOf(records).filter(record => record.id !== currentId)

  if (target.toLowerCase() === 'all') return open

  return open.filter(record => record.id.startsWith(target))
}
