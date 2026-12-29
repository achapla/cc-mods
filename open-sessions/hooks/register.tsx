import type { EngineInterface, Register } from 'claude-code'

import { linesOf } from './colors'
import { FILE_NAME, USAGE, fileOf, forgetOf, listOf, promptLineOf, recordOf, requestOf, textOf } from './sessions'
import type { SessionRecord } from './sessions'

// The folder of the session files: one file for each session, named after its id.
// One file for each session, so sessions that run at the same time never write the same file.
const folderOf = async ($: EngineInterface): Promise<string | null> => {
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')

  if (configDir !== undefined) return `${configDir}/open-sessions`

  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))

  return home === undefined ? null : `${home}/.claude/open-sessions`
}

const read = async ($: EngineInterface, file: string): Promise<SessionRecord | null> => {
  try {
    return recordOf(await $.fs.read(file))
  } catch {
    // No file yet.
    return null
  }
}

const save = async ($: EngineInterface, record: SessionRecord): Promise<void> => {
  const folder = await folderOf($)

  if (folder === null) return

  try {
    await $.fs.write(fileOf(folder, record.id), textOf(record))
  } catch {
    // The list misses this session, but the session itself goes on.
  }
}

// All session files in the folder, with their paths.
const readAll = async ($: EngineInterface): Promise<{ path: string; record: SessionRecord }[]> => {
  const folder = await folderOf($)

  if (folder === null) return []

  let names: string[]

  try {
    const entries = await $.fs.list(folder)
    names = entries.filter(entry => entry.kind === 'file' && FILE_NAME.test(entry.name)).map(entry => entry.name)
  } catch {
    // No folder yet: no session was saved.
    return []
  }

  const found = await Promise.all(
    names.map(async name => {
      const path = `${folder}/${name}`

      return { path, record: await read($, path) }
    }),
  )

  return found.flatMap(({ path, record }) => (record === null ? [] : [{ path, record }]))
}

// Deletes the files of closed sessions. The mod API cannot delete a file, so a small command does it.
// It runs after the answer, so the list shows at once.
const removeLater = ($: EngineInterface, paths: readonly string[]): void => {
  if (paths.length === 0) return

  $.clock.after(1, () => {
    void (async () => {
      const argv =
        (await $.env.get('SystemRoot')) === undefined
          ? ['rm', '-f', '--', ...paths]
          : [
              'powershell.exe',
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              // A single quote in a path is written twice inside a PowerShell string.
              `Remove-Item -Force -LiteralPath ${paths.map(path => `'${path.replaceAll("'", "''")}'`).join(',')}`,
            ]

      try {
        await $.process.run(argv, { timeoutMs: 10_000 })
      } catch {
        // The files stay; the list does not show closed sessions anyway.
      }
    })()
  })
}

// What the mod knows about the session that runs in this window.
type State = {
  // The record of this session, or null before it is known.
  current: SessionRecord | null
  // False for a session without a person, such as `claude -p`, which is not kept.
  isInteractive: boolean
}

// The record of the session that runs now. After /clear the session has a new id, so a new record starts.
const currentOf = async ($: EngineInterface, state: State): Promise<SessionRecord | null> => {
  if (!state.isInteractive) return null

  const id = await $.session.id()

  if (state.current?.id === id) return state.current

  const folder = await folderOf($)
  const before = folder === null ? null : await read($, fileOf(folder, id))

  state.current = {
    id,
    cwd: await $.session.cwd(),
    startedAt: await $.clock.now(),
    // A session opened again keeps its last prompt until a new one is typed.
    lastPrompt: before?.lastPrompt ?? null,
    isOpen: true,
  }
  await save($, state.current)

  return state.current
}

export const register: Register = on => {
  const state: State = { current: null, isInteractive: true }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'open-sessions',
      description: 'Show the sessions that did not close, with the command to open each one again',
      argumentHint: '[forget <id> | forget all]',
    })

    const started = await next(e)

    // A session without a person, such as `claude -p`, is not one to open again.
    state.isInteractive = e.isInteractive
    // This event also fires when the mod loads again; the record is then saved again, still open.
    state.current = null
    await currentOf($, state)

    return started
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' && !e.text.trimStart().startsWith('/')) {
      const record = await currentOf($, state)

      if (record !== null) {
        state.current = { ...record, lastPrompt: promptLineOf(e.text) }
        await save($, state.current)
      }
    }

    return next(e)
  })

  // A crash never gets here, so the session stays open in its file.
  on('session.end', async ($, e, next) => {
    if (state.current !== null && state.current.id === e.sessionId) {
      await save($, { ...state.current, isOpen: false })
      state.current = null
    }

    return next(e)
  })

  on('command.run', { command: 'open-sessions' }, async ($, e) => {
    const request = requestOf(e.args)
    const all = await readAll($)
    const records = all.map(({ record }) => record)
    const currentId = (await currentOf($, state))?.id ?? null

    switch (request.action) {
      case 'list':
        removeLater(
          $,
          all.filter(({ record }) => !record.isOpen).map(({ path }) => path),
        )

        return { text: `${listOf(records, currentId)}\n\n${USAGE}` }
      case 'forget': {
        const gone = forgetOf(records, request.target, currentId)

        if (gone.length === 0) {
          return { text: `No other open session has an id that starts with "${request.target}".` }
        }

        await Promise.all(gone.map(record => save($, { ...record, isOpen: false })))

        const left = records.map(record => (gone.some(g => g.id === record.id) ? { ...record, isOpen: false } : record))
        const count = gone.length === 1 ? '1 session' : `${gone.length} sessions`

        return { text: `${count} left the list.\n\n${listOf(left, currentId)}` }
      }
      case 'help':
        return { text: `${request.problem}\n\n${USAGE}` }
    }
  })

  // Draws the answer with colors. The saved text has no colors, so Claude reads the plain words.
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    if (e.props.command !== 'open-sessions' || e.props.isErrored) return next(e)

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
