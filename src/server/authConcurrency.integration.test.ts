import { expect, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { account, user } from '../db/authSchema'
import { connect, type AppDatabase } from '../db/database'
import { freshDatabase } from '../db/testDatabase'
import { oauthResource } from '../db/oauthSchema'
import { AccountRepository } from './accountRepository'
import { createAuth } from './auth'

const SECRET = 'test-secret-0123456789abcdef0123456789abcdef'

/** Two independent connections to one empty database, as two app instances would hold. */
async function isolatedDatabase(work: (left: { database: AppDatabase }, right: { database: AppDatabase }) => Promise<void>) {
  const fresh = await freshDatabase()
  const right = connect(fresh.url)
  try {
    await work({ database: fresh.database }, { database: right })
  } finally {
    await right.$client.end({ timeout: 5 })
    await fresh.close()
  }
}

function auth(connection: { database: AppDatabase }) {
  return createAuth(connection.database, SECRET, {
    environment: { APP_URL: 'http://localhost', AUTH_RATE_LIMIT: 'off' },
    deleteUserData: async () => {},
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => ({ ok: true, data }),
  })
}

test('concurrent first sign-ups on independent connections create ordinary accounts', async () => {
  await isolatedDatabase(async (left, right) => {
    await Promise.all([
      auth(left).api.signUpEmail({ body: { email: 'left@example.test', password: 'password1234', name: 'Left' } }),
      auth(right).api.signUpEmail({ body: { email: 'right@example.test', password: 'password1234', name: 'Right' } }),
    ])
    const administrators = await left.database.select({ id: user.id }).from(user).where(eq(user.role, 'admin'))
    expect(administrators).toHaveLength(0)
  })
})

test('concurrent administrator demotions preserve one administrator', async () => {
  await isolatedDatabase(async (left, right) => {
    const leftAuth = auth(left)
    const rightAuth = auth(right)
    const first = await leftAuth.api.signUpEmail({ body: { email: 'first@example.test', password: 'password1234', name: 'First' } })
    const second = await rightAuth.api.signUpEmail({ body: { email: 'second@example.test', password: 'password1234', name: 'Second' } })
    await left.database.update(user).set({ role: 'admin' }).where(eq(user.id, first.user.id))
    await leftAuth.changeUserRole(first.user.id, second.user.id, 'admin')
    const results = await Promise.all([
      leftAuth.changeUserRole(first.user.id, second.user.id, 'user'),
      rightAuth.changeUserRole(second.user.id, first.user.id, 'user'),
    ])
    const administrators = await left.database.select({ id: user.id }).from(user).where(eq(user.role, 'admin'))
    expect({ administrators: administrators.length, results: results.toSorted() }).toEqual({
      administrators: 1,
      results: ['changed', 'forbidden'],
    })
  })
})

test('concurrent unlinks on independent connections preserve one sign-in method', async () => {
  await isolatedDatabase(async (left, right) => {
    const created = await auth(left).api.signUpEmail({ body: { email: 'player@example.test', password: 'password1234', name: 'Player' } })
    await left.database.insert(account).values({
      id: 'google-account',
      accountId: 'google-account',
      issuer: 'https://accounts.google.com',
      providerId: 'google',
      userId: created.user.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const results = await Promise.all([
      new AccountRepository(left.database).unlinkAccount(created.user.id, 'credential', ['credential', 'google']),
      new AccountRepository(right.database).unlinkAccount(created.user.id, 'google', ['credential', 'google']),
    ])
    const remaining = await left.database
      .select({ providerId: account.providerId })
      .from(account)
      .where(eq(account.userId, created.user.id))
    expect({ remaining: remaining.length, results: results.map((result) => result.status).toSorted() }).toEqual({
      remaining: 1,
      results: ['last-method', 'removed'],
    })
  })
})

test('concurrent startups on independent connections seed the MCP resource once without failing', async () => {
  await isolatedDatabase(async (left, right) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await Promise.all([auth(left).$context, auth(right).$context])
      const resources = await left.database.select({ identifier: oauthResource.identifier }).from(oauthResource)
      expect({ resources: resources.map((resource) => resource.identifier), errors: errors.mock.calls.length }).toEqual({
        resources: ['http://localhost/mcp'],
        errors: 0,
      })
    } finally {
      errors.mockRestore()
    }
  })
})
