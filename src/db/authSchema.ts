import { bigint, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { date, flag } from './columns'

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey().notNull(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: flag('emailVerified').notNull(),
    image: text('image'),
    createdAt: date('createdAt').notNull(),
    updatedAt: date('updatedAt').notNull(),
    role: text('role', { enum: ['admin', 'user'] })
      .notNull()
      .default('user'),
    banned: flag('banned').notNull().default(false),
    banReason: text('banReason'),
    banExpires: date('banExpires'),
    twoFactorEnabled: flag('twoFactorEnabled').notNull().default(false),
    /** When the player last signed in or refreshed a session of their own; signing out does not erase it. */
    lastSeenAt: date('lastSeenAt'),
    /** When the player last opened the mobile app, to the day; Home stops offering the app while this is recent. */
    lastNativeAppAt: date('lastNativeAppAt'),
    /**
     * When the newest data update the player cleared from their lists' notice was recorded; the notice counts only updates
     * after it and after each list's own save. Null until they first clear it.
     */
    rosterUpdatesSeenAt: date('rosterUpdatesSeenAt'),
    /** The `PLAYER_COLOURS` key the player chose for their name and side; null takes the one picked from their id. */
    colour: text('colour'),
  },
  (table) => [
    index('user_role_idx').on(table.role),
    index('user_createdAt_id_idx').on(table.createdAt, table.id),
    index('user_lastSeenAt_id_idx').on(table.lastSeenAt, table.id),
  ],
)

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey().notNull(),
    expiresAt: date('expiresAt').notNull(),
    token: text('token').notNull().unique(),
    createdAt: date('createdAt').notNull(),
    updatedAt: date('updatedAt').notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonatedBy'),
  },
  (table) => [index('session_userId_idx').on(table.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey().notNull(),
    accountId: text('accountId').notNull(),
    issuer: text('issuer'),
    providerId: text('providerId').notNull(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: date('accessTokenExpiresAt'),
    refreshTokenExpiresAt: date('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: date('createdAt').notNull(),
    updatedAt: date('updatedAt').notNull(),
  },
  (table) => [index('account_userId_idx').on(table.userId), uniqueIndex('account_provider_account').on(table.providerId, table.accountId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey().notNull(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: date('expiresAt').notNull(),
    createdAt: date('createdAt').notNull(),
    updatedAt: date('updatedAt').notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
)

export const twoFactor = pgTable(
  'twoFactor',
  {
    id: text('id').primaryKey().notNull(),
    secret: text('secret').notNull(),
    backupCodes: text('backupCodes').notNull(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    verified: flag('verified').notNull().default(true),
    failedVerificationCount: integer('failedVerificationCount').notNull().default(0),
    lockedUntil: date('lockedUntil'),
  },
  (table) => [index('twoFactor_secret_idx').on(table.secret), index('twoFactor_userId_idx').on(table.userId)],
)

export const rateLimit = pgTable('rateLimit', {
  id: text('id').primaryKey().notNull(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('lastRequest', { mode: 'number' }).notNull(),
})

export const jwks = pgTable('jwks', {
  id: text('id').primaryKey().notNull(),
  publicKey: text('publicKey').notNull(),
  privateKey: text('privateKey').notNull(),
  createdAt: date('createdAt').notNull(),
  expiresAt: date('expiresAt'),
  alg: text('alg'),
  crv: text('crv'),
})

/** GitHub's active sponsors, replaced whole on each refresh; a player supports the project when their linked GitHub account is here. */
export const githubSponsor = pgTable('githubSponsor', {
  githubId: text('githubId').primaryKey().notNull(),
  public: flag('public').notNull(),
})

/**
 * Ko-fi supporters by Discord user ID, from Ko-fi's payment webhook. Ko-fi has no
 * list to mirror, so each payment buys time: a player supports the project while
 * their linked Discord account's row has not expired.
 */
export const kofiSupporter = pgTable('kofiSupporter', {
  discordId: text('discordId').primaryKey().notNull(),
  /** Whether the latest payment was public; a private one shows no badge. */
  public: flag('public').notNull(),
  /** When the latest payment was made, so an older one delivered late leaves `public` alone. */
  paidAt: bigint('paidAt', { mode: 'number' }).notNull(),
  expiresAt: bigint('expiresAt', { mode: 'number' }).notNull(),
})

/** Discord members the Supporter role sync gave the role to, so it takes the role back only from them. */
export const discordSupporterGrant = pgTable('discordSupporterGrant', {
  discordId: text('discordId').primaryKey().notNull(),
  /** When a sync last gave the role, so a sync working from an older read forgets only the grant it saw. */
  grantedAt: bigint('grantedAt', { mode: 'number' }).notNull(),
})

/** Every account deleted, so a restore from an older product backup can delete that player's data again. */
export const deletedUser = pgTable('deletedUser', {
  id: text('id').primaryKey().notNull(),
  deletedAt: bigint('deletedAt', { mode: 'number' }).notNull(),
})

/**
 * App Attest keys Apple vouched for, one per iOS install, so each verified native sign-in start needs only an assertion.
 * The counter only moves forward: an assertion that doesn't move it past the stored one is a replay.
 */
export const nativeAppKey = pgTable('nativeAppKey', {
  keyId: text('keyId').primaryKey().notNull(),
  /** The key's public half, DER SubjectPublicKeyInfo in base64. */
  publicKey: text('publicKey').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull(),
  /** Apple's App Attest service the key was attested against; a key counts only while the server uses that one. */
  environment: text('environment').notNull(),
})

export const schema = { user, session, account, verification, twoFactor, rateLimit, jwks }
