import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { COLORS, linesOf } from '../hooks/colors'
import { listOf, promptLineOf, recordOf, requestOf, resumeOf } from '../hooks/sessions'
import type { SessionRecord } from '../hooks/sessions'

const FOLDER = '/config/open-sessions'
const NOW = Date.UTC(2026, 10, 2, 12, 0, 0)

// The engine hands a path on in the machine's own spelling, such as E:\config\open-sessions on Windows.
const pathOf = (path: string): string => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')

// Stands for the engine: keeps the files in memory and records each command that would run.
const world = (on: On, session = { id: 'aaaa-1111', cwd: 'E:\\Work\\a' }) => {
  const files = new Map<string, string>()
  const ran: string[][] = []
  const state = { ...session }

  mock.env(on, { CLAUDE_CONFIG_DIR: '/config', SystemRoot: 'C:\\Windows' })
  const clock = mock.clock(on, { now: NOW })
  on('session.id', () => ({ value: state.id }))
  on('session.cwd', () => ({ value: state.cwd }))
  on('fs.read', (_$, e) => {
    const text = files.get(pathOf(e.path))

    return text === undefined ? { deny: 'ENOENT' } : { value: text }
  })
  on('fs.write', (_$, e) => {
    files.set(pathOf(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', () => ({
    value: [...files.keys()].map(path => ({
      name: path.slice(FOLDER.length + 1),
      kind: 'file' as const,
      size: 1,
      mtimeMs: 1,
      isLink: false,
    })),
  }))
  on('process.run', (_$, e) => {
    ran.push(e.argv)

    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.register', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))

  const recordAt = (id: string): SessionRecord | null => {
    const text = files.get(`${FOLDER}/${id}.json`)

    return text === undefined ? null : recordOf(text)
  }

  const put = (record: SessionRecord) => files.set(`${FOLDER}/${record.id}.json`, JSON.stringify(record))

  return { files, ran, state, recordAt, put, clock }
}

const start = ($: Engine, isInteractive = true) =>
  $.session.start({ cwd: 'E:\\Work\\a', surface: 'terminal', isInteractive })

const run = async ($: Engine, args: string) =>
  (
    await $.command.run({
      command: 'open-sessions',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
  ).text ?? ''

const other = (id: string, cwd: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id,
  cwd,
  startedAt: NOW - 3_600_000,
  lastPrompt: null,
  isOpen: true,
  ...extra,
})

test('saves the session as open when it starts, and as closed when it ends', async ($, on) => {
  const { recordAt } = world(on)

  await start($)
  expect(recordAt('aaaa-1111')).toEqual({
    id: 'aaaa-1111',
    cwd: 'E:\\Work\\a',
    startedAt: NOW,
    lastPrompt: null,
    isOpen: true,
  })

  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'aaaa-1111', resume: { id: 'aaaa-1111' } })
  expect(recordAt('aaaa-1111')?.isOpen).toBe(false)
})

test('keeps the last prompt that the person typed, as one short line', async ($, on) => {
  const { recordAt } = world(on)

  await start($)
  await $.prompt.submit({ text: 'fix the\n\nlogin test', wait: false, origin: { kind: 'composer' } })
  await $.prompt.submit({ text: '/open-sessions', wait: false, origin: { kind: 'composer' } })

  expect(recordAt('aaaa-1111')?.lastPrompt).toBe('fix the login test')
})

test('does not keep a session without a person, such as claude -p', async ($, on) => {
  const { files } = world(on)

  await start($, false)
  await $.prompt.submit({ text: 'hello', wait: false, origin: { kind: 'composer' } })

  expect(files.size).toBe(0)
})

test('after /clear, the old session closes and the new one is kept', async ($, on) => {
  const { recordAt, state } = world(on)

  await start($)
  await $.session.end({ reason: 'clear', sessionId: 'aaaa-1111', resume: { id: 'aaaa-1111' } })
  state.id = 'bbbb-2222'
  await $.prompt.submit({ text: 'new work', wait: false, origin: { kind: 'composer' } })

  expect(recordAt('aaaa-1111')?.isOpen).toBe(false)
  expect(recordAt('bbbb-2222')).toMatchObject({ isOpen: true, lastPrompt: 'new work' })
})

test('a session opened again keeps its last prompt and is open again', async ($, on) => {
  const { recordAt, put } = world(on)

  put(other('aaaa-1111', 'E:\\Work\\a', { lastPrompt: 'old work', isOpen: true }))
  await start($)

  expect(recordAt('aaaa-1111')).toMatchObject({ isOpen: true, lastPrompt: 'old work', startedAt: NOW })
})

test('lists the other open sessions with the command to open them, and deletes closed files', async ($, on) => {
  const { put, ran, clock } = world(on)

  put(other('cccc-3333', 'E:\\Work\\b', { lastPrompt: 'add the tests' }))
  put(other('dddd-4444', 'E:\\Work\\c', { isOpen: false }))
  await start($)

  const text = await run($, '')

  expect(text).toContain('1 other session did not close.')
  expect(text).toContain('E:\\Work\\b')
  expect(text).toContain('last prompt: "add the tests"')
  expect(text).toContain("cd 'E:\\Work\\b'; dc --resume cccc-3333")
  expect(text).toContain('E:\\Work\\a   (this session)')
  expect(text).not.toContain('E:\\Work\\c')

  await clock.advance(10)
  expect(ran).toHaveLength(1)
  expect(ran[0]?.at(-1)).toMatch(/config[\\/]open-sessions[\\/]dddd-4444\.json'/)
  expect(ran[0]?.at(-1)).not.toContain('cccc-3333')
})

test('forget takes a session off the list by the start of its id, and all takes every other one', async ($, on) => {
  const { put, recordAt } = world(on)

  put(other('cccc-3333', 'E:\\Work\\b'))
  put(other('eeee-5555', 'E:\\Work\\d'))
  await start($)

  expect(await run($, 'forget cccc')).toContain('1 session left the list.')
  expect(recordAt('cccc-3333')?.isOpen).toBe(false)
  expect(recordAt('eeee-5555')?.isOpen).toBe(true)

  expect(await run($, 'forget nothing')).toContain('No other open session')

  expect(await run($, 'forget all')).toContain('1 session left the list.')
  expect(recordAt('eeee-5555')?.isOpen).toBe(false)
  expect(recordAt('aaaa-1111')?.isOpen).toBe(true)
  expect(await run($, '')).toContain('No other session is open')
})

test('the helpers read requests, cut prompts and quote paths', () => {
  expect(requestOf('')).toEqual({ action: 'list' })
  expect(requestOf(' forget  abc ')).toEqual({ action: 'forget', target: 'abc' })
  expect(requestOf('forget').action).toBe('help')
  expect(requestOf('what').action).toBe('help')
  expect(promptLineOf('x'.repeat(200))).toHaveLength(80)
  expect(recordOf('not json')).toBeNull()
  expect(recordOf('{"id":"a"}')).toBeNull()
  expect(resumeOf(other('id-1', "E:\\it's"))).toBe("cd 'E:\\it''s'; dc --resume id-1")
  expect(listOf([], null)).toContain('No other session is open')
})

const drawn = ($: Engine, text: string) =>
  $.ui.mount({
    plugin: 'open-sessions',
    component: 'CommandOutput',
    requestId: 'row',
    props: { command: 'open-sessions', args: '', text, isErrored: false },
    surface: 'terminal',
  })

test('draws the list with colors and keeps the words', async ($, on) => {
  const { put } = world(on)

  put(other('cccc-3333', 'E:\\Work\\b', { lastPrompt: 'add the tests' }))
  await start($)

  const text = await run($, '')
  const ui = await drawn($, text)

  expect((await ui.findAll({ type: 'Text', text: 'E:\\Work\\a   (this session)' })).at(-1)?.props.color).toBe(COLORS.good)
  await ui.unmount()

  const pieces = linesOf(text).flat()

  expect(pieces).toContainEqual({ text: 'E:\\Work\\b', isBold: true })
  expect(pieces).toContainEqual({ text: 'last prompt: "add the tests"' })
  expect(pieces).toContainEqual({ text: "  cd 'E:\\Work\\b'; dc --resume cccc-3333", color: COLORS.command })
  expect(linesOf(text).map(line => line.map(piece => piece.text).join('').trimEnd()).join('\n')).toBe(text)
})
