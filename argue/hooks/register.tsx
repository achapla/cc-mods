import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Side } from '../types'
import { FILE, MISSING, configOf, noteOf, promptOf, reasonOf, sendOf } from './argue'
import type { Config } from './argue'

const PANE = 'argue'
const TITLE = 'Argue'

const EMPTY: Side = { chat: [], pending: null, note: null }

const side = atom({ plugin: 'argue', key: 'side' } as const, EMPTY)

const HINT = `The side chat is empty. Type /argue to ask the question of ${FILE}, or /argue and your own question.`

const USAGE = [
  'How to use it:',
  '  /argue             ask the question of the project about the last response',
  '  /argue <question>  ask your own question, or a follow-up question',
  '  /argue send        put the last answer in the prompt box',
  '  /argue clear       empty the side chat',
  '',
  `The rules and the question of /argue come from ${FILE} in the project. An example:`,
  '',
  '  # Rules',
  '  Judge the work as a strict reviewer. Name what is not needed, and the simpler way.',
  '',
  '  # Question',
  '  Argue with your last response. What in it is not needed?',
].join('\n')

// Read again for each question, so a change of the file counts at once.
const configIn = async ($: EngineInterface): Promise<Config | string> => {
  const text = await $.fs.read(`${await $.session.root()}/${FILE}`).catch(() => null)

  return text === null ? MISSING : configOf(text)
}

// Counts the questions and the clears, so a late answer never enters a chat that was emptied.
let round = 0

const clear = async ($: EngineInterface): Promise<void> => {
  round++
  await update($, side, () => EMPTY)
}

const ask = async ($: EngineInterface, question: string, rules: string): Promise<void> => {
  const mine = ++round
  const { chat } = await read($, side)
  const turn = await $.session.turns()

  await update($, side, now => ({ ...now, pending: question, note: null }))
  // The new question is at the end. A pane that cannot scroll now only keeps its place.
  void $.ui.scroll({ in: PANE, to: 'end' }).catch(() => undefined)

  const reply = await $.model.fork({ prompt: promptOf({ rules, chat, question, turn }) })

  if (mine !== round) return

  await update($, side, now =>
    reply.isAnswered
      ? {
          chat: [...now.chat, { question, answer: reply.text.trim(), turn }],
          pending: null,
          note: noteOf(reply.usage),
        }
      : { ...now, pending: null, note: reasonOf(reply) },
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'argue',
      description: 'Argue with the last response in a side chat, or ask it a question',
      argumentHint: '[question | send | clear]',
    })
    // The side chat starts empty each time, also after a resume.
    await clear($)

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // After /clear the side chat would talk about a conversation that is gone.
    if (e.reason === 'clear') await clear($)

    return next(e)
  })

  on('command.run', { command: 'argue' }, async ($, e) => {
    const args = e.args.trim()

    switch (args.toLowerCase()) {
      case 'clear':
        await clear($)

        return { text: 'The side chat is empty now.' }
      case 'send': {
        const last = (await read($, side)).chat.at(-1)

        if (last === undefined) return { text: 'There is no answer to send yet.' }

        const { isFilled } = await $.prompt.fill({ text: sendOf(last) })

        return {
          text: isFilled
            ? 'The last answer is in your prompt box. Change it as you like, then press Enter.'
            : 'The prompt box did not take the text.',
        }
      }
      case 'help':
        return { text: USAGE }
    }

    if ((await read($, side)).pending !== null) {
      return { text: 'The last question still waits for its answer. Wait for it, or type /argue clear.' }
    }

    const config = await configIn($)

    // A wrong file stops the question here, before the model is asked.
    if (typeof config === 'string') return { text: config }

    await $.ui.open({ id: PANE, title: TITLE })

    // Not awaited: the answer can take a minute, and the prompt must stay free in that time.
    void ask($, args === '' ? config.question : args, config.rules).catch(() =>
      update($, side, now => ({ ...now, pending: null, note: 'The question failed. Ask again.' })),
    )

    return { text: 'Asked. The answer will show in the Argue pane.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Markdown } = $.ui.resolve(e)
    const { chat, pending, note } = await read($, side)

    if (chat.length === 0 && pending === null && note === null) {
      return (
        <Box>
          <Text dimColor wrap="wrap">
            {HINT}
          </Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        {chat.map(exchange => (
          <Box flexDirection="column">
            <Text bold wrap="wrap">
              {`> ${exchange.question}`}
            </Text>
            <Markdown text={exchange.answer} />
          </Box>
        ))}
        {pending !== null && (
          <Box flexDirection="column">
            <Text bold wrap="wrap">
              {`> ${pending}`}
            </Text>
            <Text dimColor>Waiting for the answer…</Text>
          </Box>
        )}
        {note !== null && note !== '' && (
          <Text dimColor wrap="wrap">
            {note}
          </Text>
        )}
      </Box>
    )
  })
}
