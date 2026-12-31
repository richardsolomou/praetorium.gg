export const VIEWERS = ['player', 'new', 'roster', 'notices', 'draft'] as const
export type Viewer = (typeof VIEWERS)[number]

export type Capture = { paths: string[]; script?: string; as?: Viewer; production: boolean; directory: string }

export const CAPTURE_VARIABLE = 'PRAETORIUM_CAPTURE'
export const capture = () => JSON.parse(process.env[CAPTURE_VARIABLE]!) as Capture

export const SIZES = [
  [1440, 900],
  [768, 1024],
  [390, 844],
  [360, 640],
  [844, 390],
] as const
export const sizeName = ([width, height]: (typeof SIZES)[number]) => `${width}x${height}`

/** Beside the pictures: what went wrong in any attempt, as a retry that passes would otherwise hide it. */
export const FAILURES = 'failures.txt'

/** Marks an attempt during which the computer's network changed, the one thing the retry is there for. */
export const INTERRUPTED = 'interrupted'
