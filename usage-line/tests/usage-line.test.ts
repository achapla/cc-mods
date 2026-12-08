import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { COLORS } from '../hooks/colors'

const NOW = Date.UTC(2026, 9, 5, 12, 0, 0)
const HOUR = 3_600_000

const bandOf = (bodyColumns: number) =>
  ({
    plugin: 'usage-line',
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
    },
  }) as const

const LIMITS = [
  { kind: 'seven_day', percentUsed: 91.2, resetsAt: new Date(NOW + 76 * HOUR).toISOString() },
  { kind: 'five_hour', percentUsed: 78, resetsAt: new Date(NOW + 2 * HOUR + 600_000).toISOString() },
]

const measure = ($: Engine, rateLimits = LIMITS) =>
  $.session.measure({
    context: { window: 200_000, tokens: 76_000, percent: 38 },
    rateLimits,
    cost: { usd: 1.239 },
    changed: ['context', 'rateLimits', 'cost'],
  })

const lineOf = async ($: Engine, bodyColumns: number) => {
  const ui = await $.ui.mount({ ...bandOf(bodyColumns), surface: 'terminal' })
  const line = (await ui.findAll({ type: 'Text' })).map(text => text.text).join('')
  await ui.unmount()

  return line
}

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('shows the cost and a bar for each percent on every surface', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...bandOf(120), surface })
    const texts = await ui.findAll({ type: 'Text' })

    expect(texts.map(text => text.text).join('')).toBe(
      '$1.24 · ■■■□□□□□□□ 38% · ■■■■■■■□□□ 78% 1.4× 2h 10m, full in 48m · ■■■■■■■■■□ 91% 1.7× 3d 4h, full in 8h 53m',
    )
    expect((await ui.find({ type: 'Text', text: '38%' }))?.props.color).toBe(COLORS.low)
    expect((await ui.find({ type: 'Text', text: '78%' }))?.props.color).toBe(COLORS.full)
    expect((await ui.find({ type: 'Text', text: '91%' }))?.props.color).toBe(COLORS.full)
    expect((await ui.find({ type: 'Text', text: '■■■■■■■■■' }))?.props.color).toBe(COLORS.full)
    expect((await ui.find({ type: 'Text', text: '$1.24' }))?.props.color).toBe(COLORS.cost)
    await ui.unmount()
  }
})

test('shows the user, model and effort, and only the part of the email before the @', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.env(on, { CLAUDE_CONFIG_DIR: '/config' })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0 } },
  }))
  on('session.model', () => ({ value: 'claude-opus-5-5-20260101' }))
  on('settings.read', () => ({ value: { effortLevel: 'high' } }))
  on('fs.read', (_$, e) => {
    // The engine hands the path on in the machine's own spelling.
    expect(e.path).toMatch(/config[\\/]\.claude\.json$/)

    return { value: JSON.stringify({ oauthAccount: { emailAddress: 'sam.lee@example.com' } }) }
  })

  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

  const line = await lineOf($, 120)

  expect(line).toBe('sam.lee · opus-5-5 · high · $0.00')
  expect(line).not.toContain('example.com')
})

test('gets shorter in steps when the terminal is narrow', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($)

  expect(await lineOf($, 90)).toBe(
    '$1.24 · ■■■□□□□□□□ 38% · ■■■■■■■□□□ 78% 1.4× 2h 10m · ■■■■■■■■■□ 91% 1.7× 3d 4h',
  )
  expect(await lineOf($, 70)).toBe('$1.24 · ■□□□□ 38% · ■■■□□ 78% 1.4× 2h 10m · ■■■■□ 91% 1.7× 3d 4h')
  expect(await lineOf($, 60)).toBe('$1.24 · ■□□□□ 38% · ■■■□□ 78% 2h 10m · ■■■■□ 91% 3d 4h')
  expect(await lineOf($, 50)).toBe('$1.24 · ■□□□□ 38% · ■■■□□ 78% · ■■■■□ 91%')
  expect(await lineOf($, 30)).toBe('$1.24 · 38% · 78% · 91%')
})

// A 5-hour window with 2h 23m left: 52% of its time has passed.
const fiveHour = (percentUsed: number, leftMs = 2 * HOUR + 23 * 60_000) => [
  { kind: 'five_hour', percentUsed, resetsAt: new Date(NOW + leftMs).toISOString() },
]

const PACES = [
  { percentUsed: 20, shown: '■■□□□□□□□□ 20% 0.4× 2h 23m', color: COLORS.slow },
  { percentUsed: 50, shown: '■■■■■□□□□□ 50% 1.0× 2h 23m', color: COLORS.low },
  { percentUsed: 60, shown: '■■■■■■□□□□ 60% 1.1× 2h 23m', color: COLORS.high },
  { percentUsed: 80, shown: '■■■■■■■■□□ 80% 1.5× 2h 23m, full in 39m', color: COLORS.full },
]

test('colors a limit window by its pace, and says when a fast one will be full', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  for (const { percentUsed, shown, color } of PACES) {
    await measure($, fiveHour(percentUsed))

    const ui = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })
    const texts = await ui.findAll({ type: 'Text' })

    expect(texts.map(text => text.text).join('')).toBe(`$1.24 · ■■■□□□□□□□ 38% · ${shown}`)
    expect((await ui.find({ type: 'Text', text: `${percentUsed}%` }))?.props.color).toBe(color)
    expect((await ui.find({ type: 'Text', text: '×' }))?.props.color).toBe(color)
    await ui.unmount()
  }
})

test('gives no pace in the first tenth of a window, or for a window of unknown length', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($, fiveHour(8, 4 * HOUR + 40 * 60_000))
  expect(await lineOf($, 120)).toBe('$1.24 · ■■■□□□□□□□ 38% · □□□□□□□□□□ 8% 4h 40m')

  await measure($, [
    { kind: 'spend_limit', percentUsed: 80, resetsAt: new Date(NOW + 2 * HOUR).toISOString() },
  ])
  expect(await lineOf($, 120)).toBe('$1.24 · ■■■□□□□□□□ 38% · ■■■■■■■■□□ 80% 2h 0m')
})

test('is red from 90% even when the pace is fine', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($, fiveHour(92, 10 * 60_000))

  const ui = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: '92%' }))?.props.color).toBe(COLORS.full)
  expect((await ui.find({ type: 'Text', text: '1.0×' }))?.props.color).toBe(COLORS.full)
  expect(await ui.find({ type: 'Text', text: 'full in' })).toBeFalsy()
  await ui.unmount()
})

test('shows 0% for a window that has reset since the last reading', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($)
  await clock.advance(3 * HOUR)
  await measure($)

  const line = await lineOf($, 120)

  expect(line).toContain('□□□□□□□□□□ 0% · ')
  expect(line).toContain('91% 1.6× 3d 1h')
})

test('shows only cost and context when the account has no limit windows', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($, [])

  expect(await lineOf($, 120)).toBe('$1.24 · ■■■□□□□□□□ 38%')
})

const styleCommand = async ($: Engine, args: string) => {
  const ran = await $.command.run({
    command: 'usage-style',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })

  return ran.text ?? ''
}

test('/usage-style changes the bars and saves the choice', async ($, on) => {
  mock.clock(on, { now: NOW })
  const saved: unknown[] = []
  on('store.set', (_$, e) => {
    saved.push(e.value)

    return { value: undefined }
  })
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($, [])

  expect(await styleCommand($, 'block')).toContain('"block"')
  expect(await lineOf($, 120)).toBe('$1.24 · ███░░░░░░░ 38%')

  expect(await styleCommand($, 'THIN')).toContain('"thin"')
  expect(await lineOf($, 120)).toBe('$1.24 · ━━━─────── 38%')
  expect(saved).toEqual(['block', 'thin'])
})

test('/usage-style with no name, or a wrong name, lists the styles and changes nothing', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on, {})
  on('session.measure', (_$, e) => ({ changed: e.changed }))

  await measure($, [])

  expect(await styleCommand($, '')).toContain('small ■■■■□□□□□□  (in use)')
  expect(await styleCommand($, 'round')).toContain('There is no style named "round".')
  expect(await lineOf($, 120)).toBe('$1.24 · ■■■□□□□□□□ 38%')
})

test('uses the saved style when a session starts', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.env(on, {})
  mock.store(on, { style: 'block' })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW,
      context: { window: 200_000, tokens: 76_000, percent: 38 },
      rateLimits: [],
      cost: { usd: 0 },
    },
  }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))

  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

  expect(await lineOf($, 120)).toBe('opus-5-5 · $0.00 · ███░░░░░░░ 38%')
})

type On = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]

const startIn = async ($: Engine, on: On, root: string) => {
  const place = { root, cwd: root, usage: null as Usage | null, saved: {} as Record<string, unknown> }
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, {})
  // A store the test can change, as another session would.
  on('store.get', (_$, e) => ({ value: place.saved[e.key] }))
  on('store.set', (_$, e) => {
    place.saved[e.key] = e.value

    return { value: undefined }
  })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: place.root }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('turn.step', async function* () {
    return { turnId: 't1', index: 0, answer: 'ok', toolUses: [], stopReason: 'end_turn', usage: place.usage }
  })
  on('session.cwd', () => ({ value: place.cwd }))
  on('tool.call', () => ({ result: 'done' }))
  on('session.usage', () => ({
    value: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0 } },
  }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))

  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })

  return { place, clock }
}

test('shows the last folder name of the start folder first, in its own color', async ($, on) => {
  await startIn($, on, 'E:\\Work\\cc-mods')

  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · $0.00')

  const ui = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: 'cc-mods' }))?.props.color).toBe(COLORS.folder)
  await ui.unmount()
})

test('reads a Unix path, a path that ends with a slash, and a drive root', async ($, on) => {
  const { place, clock } = await startIn($, on, '/home/sam/project/')

  expect(await lineOf($, 120)).toBe('project · opus-5-5 · $0.00')

  place.root = 'E:\\'
  await clock.advance(15_000)

  expect(await lineOf($, 120)).toBe('E: · opus-5-5 · $0.00')
})

test('cuts a long folder name', async ($, on) => {
  await startIn($, on, '/work/a-very-long-folder-name-for-tests')

  expect(await lineOf($, 120)).toBe('a-very-long-folder-… · opus-5-5 · $0.00')
})

test('keeps the start folder when a command moves to another folder', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  place.cwd = 'E:\\Work\\cc-mods\\usage-line'
  await $.tool.call({ tool: 'Bash', command: 'cd usage-line' })
  await clock.advance(15_000)

  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · $0.00')
})

test('shows the new folder after /cd moves the session', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  place.root = 'E:\\Work\\other'
  await clock.advance(15_000)

  expect(await lineOf($, 120)).toBe('other · opus-5-5 · $0.00')
})

type Usage = ReturnType<typeof usageOf>

const usageOf = (cache: { read?: number; write5m?: number; write1h?: number; unnamed?: number }) => {
  const named = cache.write5m !== undefined || cache.write1h !== undefined

  return {
    input_tokens: 10,
    output_tokens: 20,
    cache_read_input_tokens: cache.read ?? 0,
    cache_creation_input_tokens:
      (cache.write5m ?? 0) + (cache.write1h ?? 0) + (cache.unnamed ?? 0),
    ...(named
      ? { ephemeral_5m_input_tokens: cache.write5m ?? 0, ephemeral_1h_input_tokens: cache.write1h ?? 0 }
      : {}),
    model: 'claude-opus-5-5',
  }
}

// One model request of the main thread, or of a subagent, that the API answers with usage.
const stepWith = async (
  $: Engine,
  place: { usage: Usage | null },
  usage: Usage | null,
  agentId?: string,
) => {
  place.usage = usage

  const stream = $.turn.step({
    turnId: 't1',
    index: 0,
    model: 'claude-opus-5-5',
    messageCount: 1,
    ...(agentId === undefined ? {} : { agentId }),
  })

  for await (const _ of stream) {
    // The test's step sends no chunks.
  }

  return stream.result
}

test('counts down a one-hour cache from when the request was sent', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  await stepWith($, place, usageOf({ write1h: 5000 }))
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ● 60m · $0.00')

  await clock.advance(15 * 60_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ◕ 45m · $0.00')

  await clock.advance(15 * 60_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ◑ 30m · $0.00')

  await clock.advance(20 * 60_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ◔ 10m · $0.00')

  const ui = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: '◔ 10m' }))?.props.color).toBe(COLORS.high)
  await ui.unmount()

  await clock.advance(10 * 60_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ○ gone · $0.00')

  const gone = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })
  expect((await gone.find({ type: 'Text', text: '○ gone' }))?.props.color).toBe(COLORS.full)
  await gone.unmount()
})

test('a five-minute cache shows less than a minute at the end', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  await stepWith($, place, usageOf({ write5m: 5000 }))
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ● 5m · $0.00')

  const ui = await $.ui.mount({ ...bandOf(120), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: '● 5m' }))?.props.color).toBe(COLORS.low)
  await ui.unmount()

  await clock.advance(4 * 60_000 + 30_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ◔ <1m · $0.00')
})

test('a request that only reads the cache renews it with the last lifetime', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  await stepWith($, place, usageOf({ write1h: 5000 }))
  await clock.advance(40 * 60_000)
  await stepWith($, place, usageOf({ read: 5000 }))

  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ● 60m · $0.00')
})

test('a write with no named lifetime counts as five minutes', async ($, on) => {
  const { place } = await startIn($, on, 'E:\\Work\\cc-mods')

  await stepWith($, place, usageOf({ unnamed: 5000 }))

  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ● 5m · $0.00')
})

test('a subagent request, a failed request, or one with no cache changes nothing', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  await stepWith($, place, usageOf({ write1h: 5000 }), 'agent-1')
  await stepWith($, place, null)
  await stepWith($, place, usageOf({}))
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · $0.00')

  await stepWith($, place, usageOf({ write5m: 5000 }))
  await clock.advance(60_000)
  await stepWith($, place, usageOf({}))
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · ● 4m · $0.00')
})

test('leaves out the cache time when the terminal is narrow', async ($, on) => {
  const { place } = await startIn($, on, 'E:\\Work\\cc-mods')
  await stepWith($, place, usageOf({ write1h: 5000 }))

  expect(await lineOf($, 30)).toBe('cc-mods · opus-5-5 · $0.00')
})

const showCommand = async ($: Engine, args: string) => {
  const ran = await $.command.run({
    command: 'usage-show',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })

  return ran.text ?? ''
}

test('/usage-show hides a part, saves it, and shows it again', async ($, on) => {
  const { place } = await startIn($, on, 'E:\\Work\\cc-mods')

  expect(await showCommand($, 'model off')).toContain('"model" part is now off')
  expect(await lineOf($, 120)).toBe('cc-mods · $0.00')

  await showCommand($, 'COST OFF')
  expect(await lineOf($, 120)).toBe('cc-mods')
  expect(place.saved.hidden).toEqual(['model', 'cost'])

  await showCommand($, 'model on')
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5')
})

test('/usage-show with no part, or a wrong one, lists the parts and changes nothing', async ($, on) => {
  const { place } = await startIn($, on, 'E:\\Work\\cc-mods')

  expect(await showCommand($, '')).toContain('user    on')
  expect(await showCommand($, 'name off')).toContain('"name off" is not a part')
  expect(await showCommand($, 'user')).toContain('"user" is not a part')
  expect(place.saved.hidden).toBeUndefined()
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · $0.00')
})

test('an open session picks up a change made in another session', async ($, on) => {
  const { place, clock } = await startIn($, on, 'E:\\Work\\cc-mods')

  place.saved.hidden = ['folder']
  await clock.advance(15_000)
  expect(await lineOf($, 120)).toBe('opus-5-5 · $0.00')

  place.saved.hidden = []
  await clock.advance(15_000)
  expect(await lineOf($, 120)).toBe('cc-mods · opus-5-5 · $0.00')
})
