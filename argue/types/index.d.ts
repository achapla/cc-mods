/** One answered question of the side chat, and how many prompts the main chat had when it was asked. */
export type Exchange = { question: string; answer: string; turn: number }

export type Side = {
  /** The answered questions, oldest first. */
  chat: Exchange[]
  /** The question that waits for its answer; null when none waits. */
  pending: string | null
  /** One line below the chat: how much the cache served, or why there is no answer. */
  note: string | null
}

declare module 'claude-code' {
  interface PluginState {
    argue: { side: Side }
  }
}
