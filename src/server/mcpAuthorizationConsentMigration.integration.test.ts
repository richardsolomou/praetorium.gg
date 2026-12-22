import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { migrateDatabase } from '../db/database'
import { freshDatabase } from '../db/testDatabase'

// Seeds MCP authorizations as they stood before drizzle/0015 bound each to its consent, then runs 0015 and the rest.
const tested = '0015_mcp_authorization_consent'
const resource = 'https://praetorium.gg/mcp'
const elsewhere = 'https://elsewhere.example/mcp'
const mcpScopes = ['mcp:read', 'offline_access']
const issued = Date.parse('2026-11-01T12:00:00Z')
const hour = 3_600_000

interface Consent {
  /** Milliseconds from the authorization's first refresh token. */
  at: number
  scopes?: string[]
  resources?: string[]
  owner?: 'another player' | 'another app'
}

interface Token {
  at: number
  scopes?: string[]
  resources?: string[] | null
}

interface Seed {
  consents: Record<string, Consent>
  /** Each authorization's refresh tokens, and the consent it should be bound to. */
  authorizations: { tokens: Token[]; boundTo: string | null }[]
}

const seeds: [string, Seed][] = [
  [
    'the newest consent made by the time its first refresh token was issued',
    {
      consents: { older: { at: -2 * hour }, newest: { at: -hour }, later: { at: hour } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: 'newest' }],
    },
  ],
  [
    'a consent stamped with the same second as its first refresh token',
    {
      consents: { older: { at: -hour }, sameSecond: { at: 0 } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: 'sameSecond' }],
    },
  ],
  [
    'the consent made by its first refresh token, not by a later rotation',
    {
      consents: { granted: { at: -hour }, afterwards: { at: hour } },
      authorizations: [{ tokens: [{ at: 2 * hour }, { at: 0 }], boundTo: 'granted' }],
    },
  ],
  [
    'its own consent, beside another authorization of the app bound to a newer one',
    {
      consents: { first: { at: -hour }, second: { at: hour } },
      authorizations: [
        { tokens: [{ at: 0 }], boundTo: 'first' },
        { tokens: [{ at: 2 * hour }], boundTo: 'second' },
      ],
    },
  ],
  [
    "the player's consent for the app, though another player's and another app's are newer",
    {
      consents: {
        own: { at: -2 * hour },
        anotherPlayer: { at: -hour, owner: 'another player' },
        anotherApp: { at: -hour, owner: 'another app' },
      },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: 'own' }],
    },
  ],
  [
    'a consent that covers its MCP scopes, whatever other scopes the token holds',
    {
      consents: { granted: { at: -hour } },
      authorizations: [{ tokens: [{ at: 0, scopes: ['openid', 'profile', ...mcpScopes] }], boundTo: 'granted' }],
    },
  ],
  [
    'a consent for any resource when the token names none',
    {
      consents: { granted: { at: -hour } },
      authorizations: [{ tokens: [{ at: 0, resources: null }], boundTo: 'granted' }],
    },
  ],
  [
    'no consent when the newest one made by then no longer covers its scopes, though an older one does',
    {
      consents: { older: { at: -2 * hour }, narrowed: { at: -hour, scopes: ['mcp:read'] } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: null }],
    },
  ],
  [
    'no consent when the newest one made by then has lost its MCP scope, though an older one holds it',
    {
      consents: { older: { at: -2 * hour }, unscoped: { at: -hour, scopes: ['offline_access'] } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: null }],
    },
  ],
  [
    'no consent when the newest one made by then covers another resource, though an older one covers its own',
    {
      consents: { older: { at: -2 * hour }, moved: { at: -hour, resources: [elsewhere] } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: null }],
    },
  ],
  [
    'no consent when none was made by then',
    {
      consents: { later: { at: hour } },
      authorizations: [{ tokens: [{ at: 0 }], boundTo: null }],
    },
  ],
]

let local: Awaited<ReturnType<typeof freshDatabase>>
const seeded = new Map<string, { codes: string[]; names: Map<string, string> }>()

beforeAll(async () => {
  const before = await migrationsBefore(tested)
  try {
    local = await freshDatabase(before)
  } finally {
    await rm(before, { recursive: true, force: true })
  }
  for (const [name, seed] of seeds) seeded.set(name, await store(seed))
  await migrateDatabase(local.database, path.resolve('drizzle'))
})

afterAll(() => local?.close())

/** A copy of the migrations folder whose journal stops before `tag`, so the database migrates only that far. */
async function migrationsBefore(tag: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'migrations-'))
  await cp(path.resolve('drizzle'), folder, { recursive: true })
  const journalPath = path.join(folder, 'meta', '_journal.json')
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { tag: string }[] }
  const index = journal.entries.findIndex((entry) => entry.tag === tag)
  if (index < 1) throw new Error(`${tag} is not a migration with earlier ones before it`)
  await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, index) }))
  return folder
}

/** Stores the seed in the tables' pre-migration shape and returns its authorization codes and consent IDs. */
async function store({ consents, authorizations }: Seed) {
  const client = local.database.$client
  // Timestamps go as text: the raw client infers no type for a Date inside an insert helper.
  const at = (offset: number) => new Date(issued + offset).toISOString()
  const [player, anotherPlayer, app, anotherApp] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  await client`insert into "user" ${client(
    [player, anotherPlayer].map((id) => ({
      id,
      name: 'MCP player',
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: at(-24 * hour),
      updatedAt: at(-24 * hour),
    })),
  )}`
  await client`insert into "oauthClient" ${client(
    [app, anotherApp].map((clientId) => ({ id: randomUUID(), clientId, redirectUris: ['https://client.example/callback'] })),
  )}`
  const names = new Map<string, string>()
  await client`insert into "oauthConsent" ${client(
    Object.entries(consents).map(([name, consent]) => {
      const id = randomUUID()
      names.set(id, name)
      return {
        id,
        userId: consent.owner === 'another player' ? anotherPlayer : player,
        clientId: consent.owner === 'another app' ? anotherApp : app,
        scopes: consent.scopes ?? mcpScopes,
        resources: consent.resources ?? [resource],
        createdAt: at(consent.at),
        updatedAt: at(consent.at),
      }
    }),
  )}`
  const codes = authorizations.map(() => randomUUID())
  await client`insert into "oauthRefreshToken" ${client(
    authorizations.flatMap(({ tokens }, index) =>
      tokens.map((token) => ({
        id: randomUUID(),
        token: randomUUID(),
        clientId: app,
        userId: player,
        authorizationCodeId: codes[index]!,
        scopes: token.scopes ?? mcpScopes,
        resources: token.resources === undefined ? [resource] : token.resources,
        createdAt: at(token.at),
        expiresAt: at(token.at + 24 * hour),
      })),
    ),
  )}`
  return { codes, names }
}

it.each(seeds)('binds an earlier MCP authorization to %s', async (name, seed) => {
  const { codes, names } = seeded.get(name)!
  const rows = await local.database.$client<{ authorizationCodeId: string; consentId: string }[]>`
    select "authorizationCodeId", "consentId" from "mcpAuthorizationConsent" where "authorizationCodeId" in ${local.database.$client(codes)}`
  // A consent from another case shows as itself, so a binding across cases can't pass as no binding.
  const bound = new Map(rows.map((row) => [row.authorizationCodeId, names.get(row.consentId) ?? `another case's consent ${row.consentId}`]))

  expect(codes.map((code) => bound.get(code) ?? null)).toEqual(seed.authorizations.map(({ boundTo }) => boundTo))
})
