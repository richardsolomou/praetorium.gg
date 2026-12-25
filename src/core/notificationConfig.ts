/** Applies to a player who has never answered; nothing reaches a device not allowed at the system prompt. */
export const DEFAULT_PUSH_NOTIFICATIONS = true

/** Registering another forgets the one seen longest ago. */
export const PUSH_TOKENS_PER_USER = 10

export const PUSH_PLATFORMS = ['ios', 'android'] as const
export type PushPlatform = (typeof PUSH_PLATFORMS)[number]

/** A new one past this drops the oldest. */
export const NOTICES_PER_USER = 50

/** A decimal bigint, as it travels outside the database. */
export const NOTICE_ID = /^\d{1,20}$/

/** Read or not. */
export const NOTICE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000
