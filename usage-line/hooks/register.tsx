import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage } from 'claude-code'

import type { Identity, Limit, Snapshot, Style } from '../types'
import { COLORS } from './colors'
import { DEFAULT_STYLE, NAMES, STYLES, styleOf } from './styles'

const NO_IDENTITY: Identity = { folder: null, user: null, model: null, effort: null }

const latest = atom({ plugin: 'usage-line', key: 'latest' } as const, null)
const now = atom({ plugin: 'usage-line', key: 'now' } as const, 0)
const identity = atom({ plugin: 'usage-line', key: 'identity' } as const, NO_IDENTITY)
const style = atom({ plugin: 'usage-line', key: 'style' } as const, DEFAULT_STYLE)

// The store key of the style the person chose with /usage-style.
const STYLE_KEY = 'style'

const ORDER = ['five_hour', 'seven_day', 'spend_limit']
const SEPARATOR = ' · '
const MINUTE = 60_000
const HOUR = 60 * MINUTE

// How long each limit window is. A kind that is not here gets no pace.
const WINDOWS: Record<string, number> = { five_hour: 5 * HOUR, seven_day: 168 * HOUR }

// Pace is the percent used divided by the percent of the window's time that has passed,
// to one decimal: at 1.0 the limit is reached exactly at the reset.
const PACE = { slow: 0.66, onTrack: 1, fast: 1.2 }

// A pace from the first tenth of a window says nothing yet, so none is given.
const PACE_FROM = 0.1

const EMAIL = /([^\s@<>"']+)@[^\s@<>"']+/

// A longer folder name is cut to this many characters, with '…' at the end.
const FOLDER_MAX = 20

// From widest to narrowest; the line takes the first that fits.
const LAYOUTS = [
  { cells: 10, hasResets: true, hasPace: true, hasFullIn: true },
  { cells: 10, hasResets: true, hasPace: true, hasFullIn: false },
  { cells: 5, hasResets: true, hasPace: true, hasFullIn: false },
  { cells: 5, hasResets: true, hasPace: false, hasFullIn: false },
  { cells: 5, hasResets: false, hasPace: false, hasFullIn: false },
  { cells: 0, hasResets: false, hasPace: false, hasFullIn: false },
] as const

type Layout = (typeof LAYOUTS)[number]
type Piece = { text: string; color?: string; isBold?: boolean }
// fullIn is how long until the limit is reached, given only when the pace is too fast.
type Gauge = { percent: number; reset?: string; pace?: number; fullIn?: string }
type Figures = Pick<SessionUsage, 'context' | 'rateLimits' | 'cost'>

const snapshotOf = (figures: Figures): Snapshot => ({
  costUsd: figures.cost?.usd ?? null,
  contextPercent: figures.context.percent ?? null,
  limits: figures.rateLimits.map(limit => ({
    kind: limit.kind,
    percentUsed: limit.percentUsed,
    resetsAt: limit.resetsAt === undefined ? null : Date.parse(limit.resetsAt),
  })),
})

const rankOf = (kind: string): number => {
  const rank = ORDER.indexOf(kind)

  return rank === -1 ? ORDER.length : rank
}

// A gauge with a pace takes its color from the pace; from 90% every gauge is red.
const colorOf = (percent: number, pace?: number): string => {
  if (percent >= 90) return COLORS.full
  if (pace === undefined) return percent >= 75 ? COLORS.high : COLORS.low
  if (pace > PACE.fast) return COLORS.full
  if (pace > PACE.onTrack) return COLORS.high
  if (pace < PACE.slow) return COLORS.slow

  return COLORS.low
}

const durationOf = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)

  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes % 60}m`

  return `${minutes}m`
}

// 'claude-opus-5-5-20260101' reads as 'opus-5-5'.
const modelNameOf = (model: string): string =>
  model.replace(/^claude-/, '').replace(/-\d{8}$/, '')

// The pace of a window whose reset is still to come, and the time until it is full.
const paceOf = (limit: Limit, resetsAt: number, nowMs: number): Pick<Gauge, 'pace' | 'fullIn'> => {
  const length = WINDOWS[limit.kind]

  if (length === undefined) return {}

  const passed = length - (resetsAt - nowMs)

  if (passed < length * PACE_FROM) return {}

  const pace = Math.round((limit.percentUsed / 100 / (passed / length)) * 10) / 10

  if (pace <= PACE.fast || limit.percentUsed >= 100) return { pace }

  return { pace, fullIn: durationOf((passed * (100 - limit.percentUsed)) / limit.percentUsed) }
}

// The context window first, then each limit window in ORDER.
const gaugesOf = (snapshot: Snapshot, nowMs: number): Gauge[] => {
  const gauges: Gauge[] = []

  if (snapshot.contextPercent !== null) {
    gauges.push({ percent: snapshot.contextPercent })
  }

  const limits = [...snapshot.limits].sort((a, b) => rankOf(a.kind) - rankOf(b.kind))

  for (const limit of limits) {
    if (limit.resetsAt === null || Number.isNaN(limit.resetsAt)) {
      gauges.push({ percent: limit.percentUsed })
    } else if (limit.resetsAt <= nowMs) {
      // The window has reset since the last reading, so the old percent is no longer true.
      gauges.push({ percent: 0 })
    } else {
      gauges.push({
        percent: limit.percentUsed,
        reset: durationOf(limit.resetsAt - nowMs),
        ...paceOf(limit, limit.resetsAt, nowMs),
      })
    }
  }

  return gauges
}

const gaugePiecesOf = (gauge: Gauge, layout: Layout, bar: Style): Piece[] => {
  const percent = Math.round(gauge.percent)
  const color = colorOf(percent, gauge.pace)
  // Rounded down, so a bar is full only at 100%.
  const filled = Math.min(layout.cells, Math.max(0, Math.floor((percent / 100) * layout.cells)))
  const pieces: Piece[] = []

  if (filled > 0) pieces.push({ text: STYLES[bar].filled.repeat(filled), color })
  if (filled < layout.cells) pieces.push({ text: STYLES[bar].empty.repeat(layout.cells - filled) })

  pieces.push({ text: `${layout.cells > 0 ? ' ' : ''}${percent}%`, color, isBold: true })

  if (layout.hasPace && gauge.pace !== undefined) {
    pieces.push({ text: ` ${gauge.pace.toFixed(1)}×`, color })
  }

  if (layout.hasResets && gauge.reset !== undefined) pieces.push({ text: ` ${gauge.reset}` })

  if (layout.hasFullIn && gauge.fullIn !== undefined) {
    pieces.push({ text: `, full in ${gauge.fullIn}`, color })
  }

  return pieces
}

// The last folder name of a path, with '\' or '/' between the parts. 'E:\' reads as 'E:'.
const folderOf = (path: string): string | null => {
  const name = path.split(/[\\/]+/).filter(part => part !== '').at(-1)

  if (name === undefined) return null

  return name.length > FOLDER_MAX ? `${name.slice(0, FOLDER_MAX - 1)}…` : name
}

// The line as groups of pieces, in a fixed order: folder, user, model, effort, cost, then the gauges.
const groupsOf = (
  who: Identity,
  snapshot: Snapshot,
  nowMs: number,
  layout: Layout,
  bar: Style,
): Piece[][] => {
  const groups: Piece[][] = []

  if (who.folder) groups.push([{ text: who.folder, color: COLORS.folder, isBold: true }])
  if (who.user) groups.push([{ text: who.user, color: COLORS.user }])
  if (who.model) groups.push([{ text: modelNameOf(who.model), color: COLORS.model }])
  if (who.effort) groups.push([{ text: who.effort, color: COLORS.effort }])

  if (snapshot.costUsd !== null) {
    groups.push([{ text: `$${snapshot.costUsd.toFixed(2)}`, color: COLORS.cost, isBold: true }])
  }

  for (const gauge of gaugesOf(snapshot, nowMs)) {
    groups.push(gaugePiecesOf(gauge, layout, bar))
  }

  return groups
}

const piecesOf = (groups: Piece[][]): Piece[] =>
  groups.flatMap((group, index) => (index > 0 ? [{ text: SEPARATOR }, ...group] : group))

const widthOf = (pieces: Piece[]): number =>
  pieces.reduce((width, piece) => width + piece.text.length, 0)

const change = async ($: EngineInterface, changes: Partial<Identity>): Promise<void> => {
  const current = await read($, identity)
  const keys = Object.keys(changes) as (keyof Identity)[]

  if (keys.some(key => changes[key] !== current[key])) {
    await update($, identity, held => ({ ...NO_IDENTITY, ...held, ...changes }))
  }
}

// The account's email is in Claude Code's own config file; only the part before '@' is kept.
const userOf = async ($: EngineInterface): Promise<string | null> => {
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  const folder = configDir ?? home

  if (folder === undefined) return null

  try {
    const config = JSON.parse(await $.fs.read(`${folder}/.claude.json`))
    const email: unknown = config?.oauthAccount?.emailAddress

    return typeof email === 'string' ? (EMAIL.exec(email)?.[1] ?? null) : null
  } catch {
    return null
  }
}

// The working folder can change during a session, for example after a cd in a command.
const locate = async ($: EngineInterface): Promise<void> => {
  try {
    const folder = folderOf(await $.session.cwd())

    if (folder !== null) await change($, { folder })
  } catch {
    // No working folder is known, so the line shows none.
  }
}

const identify = async ($: EngineInterface): Promise<void> => {
  const settings = await $.settings.read()
  const effort = settings.effortLevel
  const user = await userOf($)

  await change($, {
    model: await $.session.model(),
    ...(typeof effort === 'string' ? { effort } : {}),
    ...(user === null ? {} : { user }),
  })
}

const record = async ($: EngineInterface, figures: Figures): Promise<void> => {
  const time = await $.clock.now()
  await update($, now, () => time)
  await update($, latest, () => snapshotOf(figures))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await record($, await $.session.usage())
    await identify($)
    await locate($)

    const saved = styleOf(await $.store.get(STYLE_KEY))
    if (saved !== null) await update($, style, () => saved)

    await $.command.register({
      name: 'usage-style',
      description: 'Choose how the bars of the usage line are drawn',
      argumentHint: `[${NAMES.join(' | ')}]`,
    })

    // Keeps the reset times current while no turn runs.
    $.clock.every(MINUTE, async () => {
      const time = await $.clock.now()
      await update($, now, () => time)
    })

    return result
  })

  on('command.run', { command: 'usage-style' }, async ($, e) => {
    const current = await read($, style)
    const wanted = e.args.trim().toLowerCase()
    const chosen = styleOf(wanted)

    if (chosen === null) {
      const list = NAMES.map(name => {
        const { filled, empty } = STYLES[name]

        return `  ${name.padEnd(6)}${filled.repeat(4)}${empty.repeat(6)}${name === current ? '  (in use)' : ''}`
      })
      const problem = wanted === '' ? [] : [`There is no style named "${wanted}".`, '']

      return { text: [...problem, 'The bar styles:', ...list, '', 'Type /usage-style <name> to change it.'].join('\n') }
    }

    await $.store.set(STYLE_KEY, chosen)
    await update($, style, () => chosen)

    return { text: `The bars now use the "${chosen}" style.` }
  })

  on('session.measure', async ($, e, next) => {
    await record($, e)

    return next(e)
  })

  // Each main-thread model request names the model and effort really in use.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      await change($, { model: e.model, effort: e.effort === undefined ? null : String(e.effort) })
    }

    return yield* next(e)
  })

  // A command can change the working folder, so it is read again after each tool call.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    await locate($)

    return result
  })

  // The first message's context names the account's email, when the config file did not.
  on('prompt.context', async ($, e, next) => {
    const text = e.blocks.find(block => block.name === 'userEmail')?.text
    const user = text === undefined ? undefined : EMAIL.exec(text)?.[1]

    if (user !== undefined) {
      await change($, { user })
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const snapshot = await read($, latest)

    if (e.props.hasSurvey || snapshot === null) {
      return next(e)
    }

    const who = await read($, identity)
    const nowMs = await read($, now)
    const bar = await read($, style)
    const lines = LAYOUTS.map(layout => piecesOf(groupsOf(who, snapshot, nowMs, layout, bar)))
    const pieces = lines.find(line => widthOf(line) <= e.props.bodyColumns) ?? lines.at(-1) ?? []

    if (pieces.length === 0) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)

    // A piece with no color of its own (a separator, a bar's empty part, a reset time) is dim.
    return (
      <Box>
        {pieces.map(piece => (
          <Text
            wrap="truncate"
            {...(piece.color ? { color: piece.color } : { dimColor: true })}
            {...(piece.isBold ? { bold: true } : {})}
          >
            {piece.text}
          </Text>
        ))}
      </Box>
    )
  })
}
