import type { Part } from '../types'

// The parts of the line that /usage-show can hide, in the order the line shows them.
export const PARTS: Part[] = ['folder', 'user', 'model', 'effort', 'cache', 'cost', 'context', 'limits']

export const partOf = (value: unknown): Part | null => PARTS.find(part => part === value) ?? null

// The hidden parts as saved. Anything that is not the name of a part is dropped.
export const hiddenOf = (value: unknown): Part[] =>
  Array.isArray(value) ? PARTS.filter(part => value.includes(part)) : []
