import { hash } from 'node:crypto'

/** Names what a version holds, which changes while its edit session is still open. */
export const rosterVersionKey = (content: string) => hash('sha256', content)

export const VERSION_CHANGED_MESSAGE = 'This version changed after it was proposed, so no roster was made. Read it again and ask again.'
