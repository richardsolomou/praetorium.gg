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

/** Beside the pictures: what went wrong on a page. */
export const FAILURES = 'failures.txt'
