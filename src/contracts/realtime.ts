/** Every publication after a channel's position is a change made since. */
export type LivePositions = Record<string, { offset: number; epoch: string }>

export const REALTIME_TOKEN_SECONDS = 5 * 60
