/** What a player who has never answered gets. Nothing reaches a device the player has not allowed at the system prompt. */
export const DEFAULT_PUSH_NOTIFICATIONS = true

/** Devices one account keeps; registering another forgets the one seen longest ago. */
export const PUSH_TOKENS_PER_USER = 10

export const PUSH_PLATFORMS = ['ios', 'android'] as const
export type PushPlatform = (typeof PUSH_PLATFORMS)[number]

/** Notices one account keeps; a new one past this drops the oldest. */
export const NOTICES_PER_USER = 50

/** A stored notice's id as it travels outside the database: a decimal bigint. */
export const NOTICE_ID = /^\d{1,20}$/

/** How long a notice stays listed, read or not. */
export const NOTICE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000
