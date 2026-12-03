import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ModelForkResult, On } from 'claude-code'

import { MISSING, configOf, noteOf, promptOf, reasonOf, sendOf } from '../hooks/argue'

const RULES = 'Judge the flow as a strict reviewer.\n\n## Removed on purpose\n- Drafts'
const QUESTION = 'Walk through the flow. What is not needed?'
const FILE_TEXT = `These are my notes.\n\n# Rules\n${RULES}\n\n# Question\n\n${QUESTION}\n`

const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_read_input_tokens: 46_000,
  cache_creation_input_tokens: 1000,
}

const NOTE = '96% of the 48k input tokens came from the cache.'

const answerOf = (text: string): ModelForkResult => ({ isAnswered: true, text, usage: USAGE })

test('reads the rules and the question from the file, with smaller headings kept inside a section', () => {
  expect(configOf(FILE_TEXT)).toEqual({ rules: RULES, question: QUESTION })
  expect(configOf('# question\r\nWhy?\r\n# RULES\r\nBe strict.\r\n')).toEqual({ rules: 'Be strict.', question: 'Why?' })
})

test('says what is wrong with the file', () => {
  expect(configOf('')).toBe('.claude/argue.md has no text under "# Rules".')
  expect(configOf('# Rules\n\n# Question\nWhy?')).toBe('.claude/argue.md has no text under "# Rules".')
  expect(configOf('# Rules\nBe strict.')).toBe('.claude/argue.md has no text under "# Question".')
  expect(configOf('# Rules\nBe strict.\n# Questions\nWhy?')).toBe(
    '.claude/argue.md has a section "# Questions". Only "# Rules" and "# Question" are allowed.',
  )
  expect(configOf('# Rules\nBe strict.\n# Rules\nBe kind.\n# Question\nWhy?')).toBe(
    '.claude/argue.md has the section "# Rules" two times.',
  )
})

test('writes the rules, then the side chat with the age of each question, then the new question', () => {
  const first = promptOf({ rules: RULES, chat: [], question: QUESTION, turn: 1 })

  expect(first).toContain('Answer with text only.')
  expect(first).toContain(`The rules of this project for the side chat:\n${RULES}`)
  expect(first).not.toContain('The side chat so far:')
  expect(first.endsWith(`The person asks now:\n${QUESTION}`)).toBe(true)

  const later = promptOf({
    rules: RULES,
    chat: [
      { question: 'Why a new state?', answer: 'It is not needed.', turn: 1 },
      { question: 'And the option?', answer: 'Not needed too.', turn: 2 },
      { question: 'And the test?', answer: 'It is needed.', turn: 3 },
    ],
    question: 'What about the new screen?',
    turn: 3,
  })

  expect(later).toContain(
    '[Asked 2 prompts of the main conversation earlier. The work above went on since then, so "last response" here means an older one.]\nPerson: Why a new state?\nYou: It is not needed.',
  )
  expect(later).toContain('[Asked 1 prompt of the main conversation earlier.')
  expect(later).toContain('[Asked after the newest work above.]\nPerson: And the test?\nYou: It is needed.')
  expect(later.endsWith('The person asks now:\nWhat about the new screen?')).toBe(true)
})

test('says how much the cache served, and why there is no answer', () => {
  const none = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

  expect(noteOf(USAGE)).toBe(NOTE)
  expect(noteOf({ ...none, input_tokens: 800 })).toBe('0% of the 800 input tokens came from the cache.')
  expect(noteOf(none)).toBe('')

  expect(reasonOf({ isAnswered: false, reason: 'nothing-to-fork' })).toContain('no response to argue with yet')
  expect(reasonOf({ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: none })).toBe(
    'The model gave an error (overloaded, status 529). Ask again.',
  )
  expect(reasonOf({ isAnswered: false, reason: 'empty-reply', usage: none })).toBe('The model gave no text. Ask again.')
})

// Stands for the engine: holds the project's file, answers for the model, and records what the mod did.
const world = (on: On, file: string | null = FILE_TEXT) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  const filled: string[] = []
  const opened: string[] = []
  const engine = {
    turns: 1,
    file,
    reply: async (): Promise<ModelForkResult> => answerOf('The draft state is not needed.'),
  }

  on('session.root', () => ({ value: '/work' }))
  on('fs.read', (_$, e) => {
    // The engine hands the path on in the machine's own spelling.
    expect(e.path).toMatch(/work[\\/]\.claude[\\/]argue\.md$/)

    if (engine.file === null) throw new Error('ENOENT')

    return { value: engine.file }
  })
  on('session.turns', () => ({ value: engine.turns }))
  on('model.fork', async (_$, e) => {
    asked.push(e.prompt)

    return { value: await engine.reply() }
  })
  on('ui.open', (_$, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('prompt.fill', (_$, e) => {
    filled.push(e.text)

    return { isFilled: true }
  })

  return { clock, asked, filled, opened, engine }
}

// A reply the test gives later, so it can look at the side chat while the question waits.
const held = () => {
  let release: (reply: ModelForkResult) => void = () => undefined
  const reply = new Promise<ModelForkResult>(resolve => {
    release = resolve
  })

  return { reply: () => reply, release }
}

const run = async ($: Engine, args: string) =>
  (
    await $.command.run({
      command: 'argue',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 160 },
    })
  ).text ?? ''

const PANE = {
  plugin: 'argue',
  component: 'Pane',
  requestId: 'argue',
  surface: 'terminal',
  props: {
    title: 'Argue',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

// The texts of the pane, top to bottom: each question, then its answer.
const paneOf = async ($: Engine) => {
  const ui = await $.ui.mount(PANE)
  const texts = (await ui.findAll({ type: 'Text' })).map(text => text.text)
  const answers = (await ui.findAll({ type: 'Markdown' })).map(markdown => markdown.props.text)
  await ui.unmount()

  return { texts, answers }
}

test('asks the question of the file over the main chat, and shows the answer in the pane', async ($, on) => {
  const { clock, asked, opened } = world(on)

  expect((await paneOf($)).texts).toEqual([
    'The side chat is empty. Type /argue to ask the question of .claude/argue.md, or /argue and your own question.',
  ])

  expect(await run($, '')).toBe('Asked. The answer will show in the Argue pane.')
  await clock.settle()

  expect(opened).toEqual(['argue'])
  expect(asked).toEqual([promptOf({ rules: RULES, chat: [], question: QUESTION, turn: 1 })])
  expect(await paneOf($)).toEqual({
    texts: [`> ${QUESTION}`, NOTE],
    answers: ['The draft state is not needed.'],
  })
})

test('asks nothing when the file is missing or wrong, and says why', async ($, on) => {
  const { clock, asked, opened, engine } = world(on, null)

  expect(await run($, '')).toBe(MISSING)
  expect(await run($, 'Why a new state?')).toBe(MISSING)

  engine.file = '# Rules\nBe strict.'
  expect(await run($, 'Why a new state?')).toBe('.claude/argue.md has no text under "# Question".')
  await clock.settle()

  expect(asked).toHaveLength(0)
  expect(opened).toHaveLength(0)
})

test('reads the file again for each question', async ($, on) => {
  const { clock, asked, engine } = world(on)

  await run($, '')
  await clock.settle()

  engine.file = '# Rules\nBe kind.\n# Question\nWhy?'
  await run($, 'clear')
  await run($, '')
  await clock.settle()

  expect(asked[1]).toBe(promptOf({ rules: 'Be kind.', chat: [], question: 'Why?', turn: 1 }))
})

test('sends the whole side chat again after the main chat went on', async ($, on) => {
  const { clock, asked, engine } = world(on)

  await run($, '')
  await clock.settle()

  engine.turns = 3
  engine.reply = async () => answerOf('Yes, save can make it live.')
  await run($, 'Can Save make it live?')
  await clock.settle()

  expect(asked[1]).toBe(
    promptOf({
      rules: RULES,
      chat: [{ question: QUESTION, answer: 'The draft state is not needed.', turn: 1 }],
      question: 'Can Save make it live?',
      turn: 3,
    }),
  )
  expect(asked[1]).toContain('[Asked 2 prompts of the main conversation earlier.')
  expect((await paneOf($)).answers).toEqual(['The draft state is not needed.', 'Yes, save can make it live.'])
})

test('shows the question while it waits, and takes no second question in that time', async ($, on) => {
  const { clock, asked, engine } = world(on)
  const { reply, release } = held()

  engine.reply = reply
  await run($, 'Why a new state?')
  await clock.settle()

  expect((await paneOf($)).texts).toEqual(['> Why a new state?', 'Waiting for the answer…'])
  expect(await run($, 'And the option?')).toContain('still waits for its answer')
  expect(asked).toHaveLength(1)

  release(answerOf('One state is enough.'))
  await clock.settle()

  expect(await paneOf($)).toEqual({ texts: ['> Why a new state?', NOTE], answers: ['One state is enough.'] })
})

test('empties the side chat, and drops an answer that comes after that', async ($, on) => {
  const { clock, engine } = world(on)
  const { reply, release } = held()

  await run($, '')
  await clock.settle()

  engine.reply = reply
  await run($, 'Why a new state?')
  await clock.settle()

  expect(await run($, 'clear')).toBe('The side chat is empty now.')

  release(answerOf('One state is enough.'))
  await clock.settle()

  expect((await paneOf($)).answers).toEqual([])
  expect(await run($, 'send')).toBe('There is no answer to send yet.')
})

test('empties the side chat when the main chat is cleared', async ($, on) => {
  const { clock } = world(on)

  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  await run($, '')
  await clock.settle()

  await $.session.end({ reason: 'clear', sessionId: 'one', resume: { id: 'one' } })

  expect((await paneOf($)).answers).toEqual([])
})

test('puts the last answer in the prompt box', async ($, on) => {
  const { clock, filled } = world(on)

  await run($, '')
  await clock.settle()

  expect(await run($, 'send')).toContain('is in your prompt box')
  expect(filled).toEqual([sendOf({ question: QUESTION, answer: 'The draft state is not needed.', turn: 1 })])
  expect(filled[0]?.endsWith('The draft state is not needed.')).toBe(true)
})

test('keeps the side chat and says why, when the model gave no answer', async ($, on) => {
  const { clock, engine } = world(on)

  await run($, '')
  await clock.settle()

  engine.reply = async () => ({ isAnswered: false, reason: 'nothing-to-fork' })
  await run($, 'Why a new state?')
  await clock.settle()

  const { texts, answers } = await paneOf($)

  expect(answers).toEqual(['The draft state is not needed.'])
  expect(texts.at(-1)).toContain('no response to argue with yet')
  expect(await run($, 'help')).toContain('How to use it:')
})
