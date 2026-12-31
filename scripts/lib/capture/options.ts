export const VIEWERS = ['player', 'new', 'roster', 'notices', 'draft'] as const
export type Viewer = (typeof VIEWERS)[number]

export type Capture = { paths: string[]; script?: string; as?: Viewer; production: boolean; directory: string }

export const CAPTURE_VARIABLE = 'PRAETORIUM_CAPTURE'
export const capture = () => JSON.parse(process.env[CAPTURE_VARIABLE]!) as Capture

/** Beside the pictures, once a page has thrown or answered with an error. */
export const PAGE_ERRORS = 'page-errors.txt'
