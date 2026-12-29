import { SOON_DAYS } from './sessions'

// The colors follow the theme of Claude Code. Change a value here to change that part's color.
export const COLORS = {
  // This session, and a command that worked.
  good: 'success',
  // The transcript will be deleted in 8 to 14 days. This theme color is purple.
  later: 'autoAccept',
  // The transcript will be deleted in 7 days or fewer.
  soon: 'warning',
  // The transcript is gone, or can be deleted at any time.
  gone: 'error',
  // The command to copy.
  command: 'suggestion',
} as const

// A part of a line with one look. With no look it is normal text.
export type Piece = { text: string; color?: string; isBold?: boolean; isDim?: boolean }

const warningColorOf = (line: string): string => {
  const days = / in about (\d+) days?\./.exec(line)?.[1]

  // Without a number of days, the transcript is gone or can be deleted at any time.
  if (days === undefined) return COLORS.gone

  return Number(days) > SOON_DAYS ? COLORS.later : COLORS.soon
}

// One session of the list: the note, then lines that start with two spaces.
const sessionOf = ([note = '', ...details]: readonly string[]): Piece[][] => {
  const warning = details.find(line => line.startsWith('  Warning: '))
  const color = warning === undefined ? undefined : warningColorOf(warning)

  return [
    [{ text: note, isBold: true, ...(color === undefined ? {} : { color }) }],
    ...details.map((line): Piece[] => {
      if (line === warning) return [{ text: line, color }]
      if (line.startsWith("  cd '")) return [{ text: line, color: COLORS.command }]

      const mark = ' · this session'

      return line.endsWith(mark)
        ? [{ text: line.slice(0, -mark.length), isDim: true }, { text: mark, color: COLORS.good }]
        : [{ text: line, isDim: true }]
    }),
  ]
}

const blockOf = (lines: readonly string[]): Piece[][] => {
  const [first = '', second] = lines

  if (first === 'How to use it:') return lines.map(text => [{ text, isDim: true }])
  if (second?.startsWith('  ')) return sessionOf(lines)
  if (first.startsWith('Warning: ')) return lines.map(text => [{ text, color: COLORS.soon }])
  // Claude Code can write the mod's name before the first line.
  if (/^(?:\S+ )?(?:Parked|Done): /.test(first)) return lines.map(text => [{ text, color: COLORS.good }])

  return lines.map(text => [{ text }])
}

// The answer of the command as lines of colored pieces. The words stay the same.
export const linesOf = (text: string): Piece[][] =>
  text
    .split('\n\n')
    .flatMap((block, index) => [...(index === 0 ? [] : [[{ text: ' ' }]]), ...blockOf(block.split('\n'))])
