export type Limit = {
  kind: string
  percentUsed: number
  /** Milliseconds since the epoch, or null when the engine gave no reset time. */
  resetsAt: number | null
}

export type Snapshot = {
  costUsd: number | null
  contextPercent: number | null
  limits: Limit[]
}

export type Identity = {
  /** The last folder name of the folder the session started in. */
  folder: string | null
  /** The part of the account's email address before the '@'. */
  user: string | null
  model: string | null
  effort: string | null
}

/** The main thread's last request that used the prompt cache. */
export type Cache = {
  /** When the request was sent, in milliseconds since the epoch. */
  sentAt: number
  /** How long the cache keeps what it holds, counted from sentAt. */
  ttlMs: number
}

/** How a bar is drawn. */
export type Style = 'small' | 'block' | 'thin'

/** A part of the line that can be hidden. */
export type Part = 'folder' | 'user' | 'model' | 'effort' | 'cache' | 'cost' | 'context' | 'limits'

declare module 'claude-code' {
  interface PluginState {
    'usage-line': {
      latest: Snapshot | null
      now: number
      identity: Identity
      style: Style
      cache: Cache | null
      hidden: Part[]
    }
  }
}
