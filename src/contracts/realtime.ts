/** Where each live channel stood at one moment: every publication after it is a change made since. */
export type LivePositions = Record<string, { offset: number; epoch: string }>

/** How long a connection or subscription token opens a connection. */
export const REALTIME_TOKEN_SECONDS = 5 * 60
