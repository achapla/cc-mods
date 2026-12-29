// The colors follow the theme of Claude Code. Change a value here to change that part's color.
export const COLORS = {
  // This session, a command that worked, and an empty list.
  good: 'success',
  // The number of sessions that did not close.
  open: 'warning',
  // The command to copy.
  command: 'suggestion',
} as const

// A part of a line with one look. With no look it is normal text.
export type Piece = { text: string; color?: string; isBold?: boolean; isDim?: boolean }

// One session of the list: the folder, then lines that start with two spaces.
const sessionOf = ([folder = '', ...details]: readonly string[]): Piece[][] => [
  [{ text: folder, isBold: true, ...(folder.endsWith('   (this session)') ? { color: COLORS.good } : {}) }],
  ...details.map((line): Piece[] => {
    if (line.startsWith("  cd '")) return [{ text: line, color: COLORS.command }]

    // The start time is dim, and the last prompt is normal text.
    const at = line.indexOf('last prompt: ')

    return at === -1
      ? [{ text: line, isDim: true }]
      : [{ text: line.slice(0, at), isDim: true }, { text: line.slice(at) }]
  }),
]

const blockOf = (lines: readonly string[]): Piece[][] => {
  const [first = '', second] = lines

  if (first === 'How to use it:') return lines.map(text => [{ text, isDim: true }])
  if (second?.startsWith('  ')) return sessionOf(lines)
  if (first.startsWith('When you open a session again')) return lines.map(text => [{ text, isDim: true }])
  if (first.includes(' did not close.')) return lines.map(text => [{ text, color: COLORS.open }])
  if (/ left the list\.$|No other session is open/.test(first)) return lines.map(text => [{ text, color: COLORS.good }])

  return lines.map(text => [{ text }])
}

// The answer of the command as lines of colored pieces. The words stay the same.
export const linesOf = (text: string): Piece[][] =>
  text
    .split('\n\n')
    .flatMap((block, index) => [...(index === 0 ? [] : [[{ text: ' ' }]]), ...blockOf(block.split('\n'))])
