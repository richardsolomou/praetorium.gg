import type { VsDataConstruction } from './vsDataConstruction'

/** A VS Data record as a release's definitions file it. */
export const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** A release holding only these definitions. */
export const releaseOf = (definitions: VsDataConstruction['definitions']): VsDataConstruction => ({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions,
})
