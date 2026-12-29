import type { EngineInterface, Register } from 'claude-code'

import { linesOf } from './colors'
import {
  DEFAULT_KEEP_DAYS,
  FILE_NAME,
  USAGE,
  fileOf,
  listOf,
  parkedOf,
  promptLineOf,
  requestOf,
  textOf,
} from './sessions'
import type { ListedSession, ParkedSession } from './sessions'

// The folder of the parked sessions: one file for each session, named after its id.
// One file for each session, so sessions that run at the same time never write the same file.
const folderOf = async ($: EngineInterface): Promise<string> => {
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')

  if (configDir !== undefined) return `${configDir}/todo-sessions`

  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))

  if (home === undefined) throw new Error('todo-sessions: no home folder is set')

  return `${home}/.claude/todo-sessions`
}

// The parked session with this id, or null when it is not parked.
const parkedAt = async ($: EngineInterface, id: string): Promise<ParkedSession | null> => {
  const path = fileOf(await folderOf($), id)

  return (await $.fs.exists(path)) ? parkedOf(await $.fs.read(path)) : null
}

const readAll = async ($: EngineInterface): Promise<ParkedSession[]> => {
  const folder = await folderOf($)

  // No folder yet: no session was parked.
  if (!(await $.fs.exists(folder))) return []

  const entries = await $.fs.list(folder)
  const names = entries.filter(entry => entry.kind === 'file' && FILE_NAME.test(entry.name)).map(entry => entry.name)
  const sessions = await Promise.all(names.map(async name => parkedOf(await $.fs.read(`${folder}/${name}`))))

  return sessions.filter(session => session !== null)
}

// When the transcript last changed, or null when it is gone.
const transcriptAtOf = async ($: EngineInterface, path: string): Promise<number | null> =>
  (await $.fs.exists(path)) ? (await $.fs.stat(path)).mtimeMs : null

const keepDaysOf = async ($: EngineInterface): Promise<number> => {
  const days: unknown = await $.settings.read({ key: 'cleanupPeriodDays' })

  return typeof days === 'number' ? days : DEFAULT_KEEP_DAYS
}

const listText = async ($: EngineInterface): Promise<string> => {
  const sessions = await Promise.all(
    (await readAll($)).map(
      async (session): Promise<ListedSession> => ({
        ...session,
        transcriptAt: await transcriptAtOf($, session.transcriptPath),
      }),
    ),
  )

  return listOf(sessions, await $.session.id(), await $.clock.now(), await keepDaysOf($))
}

const park = async ($: EngineInterface, typed: string | null, lastPrompt: string | null): Promise<string> => {
  const id = await $.session.id()
  const before = await parkedAt($, id)
  const note = typed ?? before?.note ?? lastPrompt

  if (note === null) {
    return 'You typed no prompt since this session was opened, so write a note: /todo-sessions add <note>'
  }

  const now = await $.clock.now()
  const { transcriptPath } = await $.session.info()
  const session: ParkedSession = {
    id,
    cwd: await $.session.root(),
    note,
    parkedAt: before?.parkedAt ?? now,
    transcriptPath,
  }

  await $.fs.write(fileOf(await folderOf($), id), textOf(session))

  if ((await transcriptAtOf($, transcriptPath)) === null) {
    return `Parked: ${note}\n\nWarning: this session has no saved conversation yet. Send a prompt before you close it, or it cannot be opened again.`
  }

  return `Parked: ${note}\n\nYou can close this session now. /todo-sessions shows how to open it again.`
}

const finish = async ($: EngineInterface, target: string | null): Promise<string> => {
  const currentId = await $.session.id()
  const found = (await readAll($)).filter(({ id }) => (target === null ? id === currentId : id.startsWith(target)))
  const [session] = found

  if (session === undefined) {
    return target === null ? 'This session is not parked.' : `No parked session has an id that starts with "${target}".`
  }

  if (found.length > 1) {
    return `${found.length} parked sessions have an id that starts with "${target}". Write more letters of the id.`
  }

  await $.fs.remove(fileOf(await folderOf($), session.id))

  return `Done: ${session.note}\n\n${await listText($)}`
}

// Shows the note of the session that was just opened, if it is parked.
const remind = async ($: EngineInterface): Promise<void> => {
  const session = await parkedAt($, await $.session.id())

  if (session !== null) $.ui.toast(`Parked session: ${session.note}`, { timeoutMs: 15_000 })
}

export const register: Register = on => {
  // The last prompt that the person typed, with its session: after /clear it is not the note of the new one.
  let last: { id: string; prompt: string } | null = null

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'todo-sessions',
      description: 'Park this session for later with a note, or show the parked sessions',
      argumentHint: '[add <note> | done [id]]',
    })

    const started = await next(e)

    if (e.isInteractive) await remind($)

    return started
  })

  // /resume opens another session in the same window, without a new session.start.
  on('session.load', async ($, e, next) => {
    const before = await $.session.id()
    const loaded = await next(e)

    if (loaded.skip === undefined && loaded.id !== before) await remind($)

    return loaded
  })

  on('prompt.submit', async ($, e, next) => {
    // A person types at the terminal, or on a phone or the web through Remote Control.
    const isTyped = e.origin.kind === 'composer' || e.origin.kind === 'bridge'

    if (isTyped && e.text.trim() !== '' && !e.text.trimStart().startsWith('/')) {
      last = { id: await $.session.id(), prompt: promptLineOf(e.text) }
    }

    return next(e)
  })

  on('command.run', { command: 'todo-sessions' }, async ($, e) => {
    const request = requestOf(e.args)

    switch (request.action) {
      case 'list':
        return { text: `${await listText($)}\n\n${USAGE}` }
      case 'add': {
        const id = await $.session.id()

        return { text: await park($, request.note, last?.id === id ? last.prompt : null) }
      }
      case 'done':
        return { text: await finish($, request.target) }
      case 'help':
        return { text: `${request.problem}\n\n${USAGE}` }
    }
  })

  // Draws the answer with colors. The saved text has no colors, so Claude reads the plain words.
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    if (e.props.command !== 'todo-sessions' || e.props.isErrored) return next(e)

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" paddingLeft={2}>
        {linesOf(e.props.text).map(pieces => (
          <Text>
            {pieces.map(piece => (
              <Text
                {...(piece.color === undefined ? {} : { color: piece.color })}
                {...(piece.isBold ? { bold: true } : {})}
                {...(piece.isDim ? { dimColor: true } : {})}
              >
                {piece.text}
              </Text>
            ))}
          </Text>
        ))}
      </Box>
    )
  })
}
