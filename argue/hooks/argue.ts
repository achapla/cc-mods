import type { ModelForkResult, ModelUsage } from 'claude-code'

import type { Exchange } from '../types'

// The file of the project that holds the rules and the default question, from the project root.
export const FILE = '.claude/argue.md'

const SECTIONS = ['rules', 'question'] as const

/** What the project's file says: how the side chat must judge, and what /argue asks with no question. */
export type Config = Record<(typeof SECTIONS)[number], string>

const HEADING = /^#\s+(.+?)\s*$/

const isSection = (name: string): name is (typeof SECTIONS)[number] => SECTIONS.some(section => section === name)

// Reads the file's two sections. Answers a sentence that says what is wrong when it cannot.
export const configOf = (text: string): Config | string => {
  const found: Partial<Config> = {}
  let current: (typeof SECTIONS)[number] | null = null

  for (const line of text.split(/\r?\n/)) {
    const heading = HEADING.exec(line)?.[1]

    if (heading === undefined) {
      if (current !== null) found[current] = `${found[current] ?? ''}${line}\n`

      continue
    }

    const name = heading.toLowerCase()

    if (!isSection(name)) return `${FILE} has a section "# ${heading}". Only "# Rules" and "# Question" are allowed.`
    if (found[name] !== undefined) return `${FILE} has the section "# ${heading}" two times.`

    current = name
    found[name] = ''
  }

  const rules = found.rules?.trim() ?? ''
  const question = found.question?.trim() ?? ''

  if (rules === '') return `${FILE} has no text under "# Rules".`
  if (question === '') return `${FILE} has no text under "# Question".`

  return { rules, question }
}

export const MISSING = `There is no ${FILE} in this project. Create it with a "# Rules" section and a "# Question" section. Type /argue help to see an example.`

// The only fixed text: without it the model continues the work, or calls a tool and gives no text.
const FRAME = [
  'This message opens a side chat. It is not part of the work above, and nothing of it is added to the main conversation.',
  'Answer with text only. Do not call a tool, and do not continue the work.',
  'Follow the rules of this project for the side chat, which are below.',
].join('\n')

// Says how old an exchange is, so "your last response" in it is read as the response of that time.
const ageOf = (turn: number, now: number): string => {
  const prompts = now - turn

  if (prompts <= 0) return '[Asked after the newest work above.]'

  return `[Asked ${prompts} ${prompts === 1 ? 'prompt' : 'prompts'} of the main conversation earlier. The work above went on since then, so "last response" here means an older one.]`
}

type Ask = { rules: string; chat: Exchange[]; question: string; turn: number }

// The one message the fork answers: the rules, the side chat so far, then the new question.
export const promptOf = ({ rules, chat, question, turn }: Ask): string =>
  [
    FRAME,
    `The rules of this project for the side chat:\n${rules}`,
    ...(chat.length === 0 ? [] : ['The side chat so far:']),
    ...chat.map(exchange =>
      [ageOf(exchange.turn, turn), `Person: ${exchange.question}`, `You: ${exchange.answer}`].join('\n'),
    ),
    `The person asks now:\n${question}`,
  ].join('\n\n')

const countOf = (tokens: number): string => (tokens < 1000 ? `${tokens}` : `${Math.round(tokens / 1000)}k`)

// How much of the question's input the prompt cache served.
export const noteOf = (usage: ModelUsage): string => {
  const input = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens

  if (input === 0) return ''

  const percent = Math.round((usage.cache_read_input_tokens / input) * 100)

  return `${percent}% of the ${countOf(input)} input tokens came from the cache.`
}

export const reasonOf = (reply: Exclude<ModelForkResult, { isAnswered: true }>): string => {
  switch (reply.reason) {
    case 'nothing-to-fork':
      return 'There is no response to argue with yet. Ask again after Claude answered one prompt.'
    case 'api-error':
      return `The model gave an error (${reply.error}${reply.status === null ? '' : `, status ${reply.status}`}). Ask again.`
    case 'aborted':
      return 'The question was stopped, because the turn was interrupted. Ask again.'
    default:
      return 'The model gave no text. Ask again.'
  }
}

// What /argue send puts in the prompt box.
export const sendOf = (exchange: Exchange): string =>
  [
    'A reviewer read your work and wrote the points below. Apply the points that are right.',
    'Tell me which points you reject, and why.',
    '',
    exchange.answer,
  ].join('\n')
