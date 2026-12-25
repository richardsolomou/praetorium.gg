/** A VS Data record as a release's definitions file it. */
export const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
