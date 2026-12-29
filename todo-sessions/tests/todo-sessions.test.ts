import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { COLORS, linesOf } from '../hooks/colors'
import { listOf, parkedOf, promptLineOf, requestOf, resumeOf, warningOf } from '../hooks/sessions'
import type { ParkedSession } from '../hooks/sessions'

const FOLDER = '/config/todo-sessions'
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0)

// The engine hands a path on in the machine's own spelling, such as E:\config\todo-sessions on Windows.
const pathOf = (path: string): string => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')

const transcriptOf = (id: string): string => `/config/projects/a/${id}.jsonl`

// Stands for the engine: keeps the files in memory and records each toast.
const world = (on: On, keepDays?: number) => {
  const files = new Map<string, { text: string; mtimeMs: number }>()
  const toasts: string[] = []
  const state = { id: 'aaaa-1111' }

  mock.env(on, { CLAUDE_CONFIG_DIR: '/config' })
  mock.clock(on, { now: NOW })
  on('session.id', () => ({ value: state.id }))
  on('session.root', () => ({ value: 'E:\\Work\\a' }))
  on('session.info', () => ({ value: { transcriptPath: transcriptOf(state.id) } }))
  on('settings.read', () => ({ value: keepDays === undefined ? {} : { cleanupPeriodDays: keepDays } }))
  on('fs.exists', (_$, e) => {
    const path = pathOf(e.path)

    return { value: files.has(path) || [...files.keys()].some(file => file.startsWith(`${path}/`)) }
  })
  on('fs.read', (_$, e) => {
    const file = files.get(pathOf(e.path))

    return file === undefined ? { deny: 'ENOENT' } : { value: file.text }
  })
  on('fs.stat', (_$, e) => {
    const file = files.get(pathOf(e.path))

    return file === undefined
      ? { deny: 'ENOENT' }
      : { value: { kind: 'file' as const, size: 1, mtimeMs: file.mtimeMs, isLink: false, version: 1 } }
  })
  on('fs.write', (_$, e) => {
    files.set(pathOf(e.path), { text: e.text, mtimeMs: NOW })

    return { value: undefined }
  })
  on('fs.remove', (_$, e) => {
    files.delete(pathOf(e.path))

    return { value: undefined }
  })
  on('fs.list', () => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${FOLDER}/`))
      .map(path => ({
        name: path.slice(FOLDER.length + 1),
        kind: 'file' as const,
        size: 1,
        mtimeMs: 1,
        isLink: false,
      })),
  }))
  on('ui.toast', (_$, e) => {
    toasts.push(e.text ?? '')

    return { value: undefined }
  })
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))

  const parked = (id: string): ParkedSession | null => parkedOf(files.get(`${FOLDER}/${id}.json`)?.text ?? '')

  // Saves a transcript that last changed some days ago.
  const talk = (id: string, daysAgo = 0) =>
    files.set(transcriptOf(id), { text: '', mtimeMs: NOW - daysAgo * DAY })

  const put = (session: ParkedSession) =>
    files.set(`${FOLDER}/${session.id}.json`, { text: JSON.stringify(session), mtimeMs: NOW })

  return { toasts, state, parked, put, talk }
}

const start = ($: Engine) => $.session.start({ cwd: 'E:\\Work\\a', surface: 'terminal', isInteractive: true })

const say = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

const run = async ($: Engine, args: string) =>
  (
    await $.command.run({
      command: 'todo-sessions',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
  ).text ?? ''

const other = (id: string, extra: Partial<ParkedSession> = {}): ParkedSession => ({
  id,
  cwd: 'E:\\Work\\b',
  note: `note of ${id}`,
  parkedAt: NOW - 3 * DAY,
  transcriptPath: transcriptOf(id),
  ...extra,
})

test('add parks this session with the note', async ($, on) => {
  const { parked, talk } = world(on)

  talk('aaaa-1111')
  await start($)

  const text = await run($, 'add finish the login test')

  expect(text).toContain('Parked: finish the login test')
  expect(text).not.toContain('Warning')
  expect(parked('aaaa-1111')).toEqual({
    id: 'aaaa-1111',
    cwd: 'E:\\Work\\a',
    note: 'finish the login test',
    parkedAt: NOW,
    transcriptPath: transcriptOf('aaaa-1111'),
  })
})

test('add with no note uses the last prompt, but not the one of another session', async ($, on) => {
  const { parked, talk, state } = world(on)

  talk('aaaa-1111')
  await start($)
  expect(await run($, 'add')).toContain('write a note')
  expect(parked('aaaa-1111')).toBeNull()

  await say($, 'fix the\n\nlogin test')
  await say($, '/cost')
  await run($, 'add')
  expect(parked('aaaa-1111')?.note).toBe('fix the login test')

  state.id = 'bbbb-2222'
  expect(await run($, 'add')).toContain('write a note')
})

test('add on a parked session changes the note only when one is written, and keeps the date', async ($, on) => {
  const { parked, put, talk } = world(on)

  talk('aaaa-1111')
  put(other('aaaa-1111', { note: 'old note' }))
  await start($)
  await say($, 'some prompt')

  await run($, 'add')
  expect(parked('aaaa-1111')).toMatchObject({ note: 'old note', parkedAt: NOW - 3 * DAY })

  await run($, 'add new note')
  expect(parked('aaaa-1111')).toMatchObject({ note: 'new note', parkedAt: NOW - 3 * DAY })
})

test('add warns when the session has no transcript yet', async ($, on) => {
  world(on)
  await start($)

  expect(await run($, 'add later')).toContain('no saved conversation yet')
})

test('lists the parked sessions, the newest first, with the command to open them', async ($, on) => {
  const { put, talk } = world(on)

  put(other('aaaa-1111', { cwd: 'E:\\Work\\a' }))
  put(other('cccc-3333', { parkedAt: NOW - DAY }))
  talk('aaaa-1111')
  talk('cccc-3333')
  await start($)

  const text = await run($, '')

  expect(text).toContain('2 sessions are parked.')
  expect(text).toContain('parked 1 day ago')
  expect(text).toContain('parked 3 days ago · this session')
  expect(text).toContain("cd 'E:\\Work\\b'; dc --resume cccc-3333")
  expect(text).not.toContain('--resume aaaa-1111')
  expect(text).not.toContain('Warning')
  expect(text.indexOf('note of cccc')).toBeLessThan(text.indexOf('note of aaaa'))
})

test('warns about a transcript that is gone or will be deleted soon', async ($, on) => {
  const { put, talk } = world(on)

  put(other('cccc-3333'))
  put(other('dddd-4444'))
  talk('cccc-3333', 28)
  await start($)

  const text = await run($, '')

  expect(text).toContain('deletes the transcript in about 2 days')
  expect(text).toContain('The transcript is gone')
  expect(text).toContain('id: dddd-4444')
  expect(text).not.toContain('--resume dddd-4444')
})

test('reads the number of days from the settings', async ($, on) => {
  const { put, talk } = world(on, 90)

  put(other('cccc-3333'))
  talk('cccc-3333', 28)
  await start($)

  expect(await run($, '')).not.toContain('Warning')
})

test('done takes off this session, or another one by the start of its id', async ($, on) => {
  const { put, parked } = world(on)

  put(other('aaaa-1111'))
  put(other('cccc-3333'))
  put(other('cccc-4444'))
  await start($)

  expect(await run($, 'done')).toContain('Done: note of aaaa-1111')
  expect(parked('aaaa-1111')).toBeNull()
  expect(await run($, 'done')).toContain('This session is not parked.')

  expect(await run($, 'done cccc')).toContain('Write more letters')
  expect(await run($, 'done zzzz')).toContain('No parked session')
  expect(parked('cccc-3333')).not.toBeNull()

  expect(await run($, 'done cccc-3')).toContain('1 session is parked.')
  expect(parked('cccc-3333')).toBeNull()
  expect(parked('cccc-4444')).not.toBeNull()
})

test('shows the note when a parked session is opened, and keeps it on the list', async ($, on) => {
  const { toasts, state, put, parked } = world(on)

  // The test kit cannot answer session.load, so /resume inside a window has no test here.
  put(other('aaaa-1111'))
  await start($)
  expect(toasts).toEqual(['Parked session: note of aaaa-1111'])

  expect(parked('aaaa-1111')).not.toBeNull()

  state.id = 'dddd-4444'
  await start($)
  expect(toasts).toHaveLength(1)
})

test('the helpers read requests, cut prompts and quote paths', () => {
  expect(requestOf(' ')).toEqual({ action: 'list' })
  expect(requestOf('add  a \n b')).toEqual({ action: 'add', note: 'a b' })
  expect(requestOf('done')).toEqual({ action: 'done', target: null })
  expect(requestOf('done a b').action).toBe('help')
  expect(requestOf('what').action).toBe('help')
  expect(promptLineOf('x'.repeat(200))).toHaveLength(80)
  expect(parkedOf('not json')).toBeNull()
  expect(parkedOf('{"id":"a"}')).toBeNull()
  expect(resumeOf(other('id-1', { cwd: "E:\\it's" }))).toBe("cd 'E:\\it''s'; dc --resume id-1")
  expect(warningOf(NOW - 31 * DAY, NOW, 30)).toContain('at any time now')
  expect(warningOf(NOW - 16 * DAY, NOW, 30)).toContain('in about 14 days')
  expect(warningOf(NOW - 15 * DAY, NOW, 30)).toBeNull()
  expect(listOf([], 'a', NOW, 30)).toBe('No session is parked.')
})

const drawn = ($: Engine, text: string) =>
  $.ui.mount({
    plugin: 'todo-sessions',
    component: 'CommandOutput',
    requestId: 'row',
    props: { command: 'todo-sessions', args: '', text, isErrored: false },
    surface: 'terminal',
  })

test('draws each session in the color of its state', async ($, on) => {
  const { put, talk } = world(on)

  put(other('aaaa-1111'))
  put(other('cccc-3333'))
  put(other('dddd-4444'))
  put(other('eeee-5555'))
  talk('aaaa-1111')
  talk('cccc-3333', 28)
  talk('eeee-5555')
  await start($)

  const text = await run($, '')
  const ui = await drawn($, text)
  const propsOf = async (words: string) => (await ui.findAll({ type: 'Text', text: words })).at(-1)?.props

  expect((await propsOf('note of cccc-3333'))?.color).toBe(COLORS.soon)
  expect((await propsOf('note of dddd-4444'))?.color).toBe(COLORS.gone)
  expect(linesOf(text)).toContainEqual([{ text: 'note of eeee-5555', isBold: true }])
  expect(linesOf(text).flat()).toContainEqual({ text: ' · this session', color: COLORS.good })
  expect(linesOf(text)).toContainEqual([
    { text: "  cd 'E:\\Work\\b'; dc --resume eeee-5555", color: COLORS.command },
  ])
  await ui.unmount()
})

test('the color of a note follows the days that its transcript has left', () => {
  const colorAt = (daysLeft: number) =>
    linesOf(listOf([{ ...other('cccc-3333'), transcriptAt: NOW - (30 - daysLeft) * DAY }], 'a', NOW, 30))
      .flat()
      .find(piece => piece.text === 'note of cccc-3333')?.color

  expect([15, 14, 8, 7, 1, 0].map(colorAt)).toEqual([
    undefined,
    COLORS.later,
    COLORS.later,
    COLORS.soon,
    COLORS.soon,
    COLORS.gone,
  ])
})

test('the colors do not change the words', () => {
  const text = listOf([{ ...other('cccc-3333'), transcriptAt: null }], 'a', NOW, 30)
  const words = linesOf(text).map(pieces => pieces.map(piece => piece.text).join('').trimEnd())

  expect(words.join('\n')).toBe(text)
  expect(linesOf('Parked: a\n\nWarning: b').flat().map(piece => piece.color)).toEqual([
    COLORS.good,
    undefined,
    COLORS.soon,
  ])
})
