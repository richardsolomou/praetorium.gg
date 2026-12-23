import { expect, it } from 'vitest'
import { dokployDeployment, waitForWebRevision } from './webReadiness'

it('waits through the old deployment and catalogue preparation until the new revision is healthy', async () => {
  let calls = 0
  let elapsed = 0
  await waitForWebRevision('https://example.test', 'new', {
    now: () => elapsed,
    pause: async () => {
      elapsed += 1_000
    },
    request: async () => {
      calls++
      return calls === 2
        ? new Response(null, { status: 503 })
        : new Response(null, { headers: { 'x-praetorium-revision': calls === 1 ? 'old' : 'new' } })
    },
  })

  expect(calls).toBe(3)
})

it('refuses to call an old healthy revision a successful deployment', async () => {
  let elapsed = 0
  await expect(
    waitForWebRevision('https://example.test', 'new', {
      timeoutMs: 1_000,
      now: () => elapsed,
      pause: async () => {
        elapsed += 1_000
      },
      request: async () => new Response(null, { headers: { 'x-praetorium-revision': 'old' } }),
    }),
  ).rejects.toThrow('Timed out waiting')
})

/** Waits on a site that stays on the old revision while Dokploy answers each of `statuses` in turn, then the last one again. */
async function waitOnOldRevision(statuses: (string | Response)[]) {
  let elapsed = 0
  const asked: string[] = []
  const outcome = waitForWebRevision('https://example.test', 'new', {
    timeoutMs: 60_000,
    now: () => elapsed,
    pause: async () => {
      elapsed += 1_000
    },
    request: async () => new Response(null, { headers: { 'x-praetorium-revision': 'old' } }),
    deployment: dokployDeployment('https://dokploy.test', 'key', 'web id', async (input, init) => {
      const { url, headers } = new Request(input, init)
      asked.push(`${url} ${headers.get('x-api-key')}`)
      const status = statuses[Math.min(asked.length, statuses.length) - 1]!
      return typeof status === 'string' ? Response.json({ applicationStatus: status, env: 'AUTH_SECRET=hidden' }) : status.clone()
    }),
  })
  const error = await outcome.then(
    () => 'served',
    (reason: Error) => reason.message,
  )
  return { error, elapsed, asked }
}

it('stops as soon as Dokploy fails the deployment', async () => {
  const { error, elapsed, asked } = await waitOnOldRevision(['running', 'error'])

  expect({ error, elapsed, asked: asked[0] }).toEqual({
    error: expect.stringContaining('Dokploy failed the deployment'),
    elapsed: 5_000,
    asked: 'https://dokploy.test/api/application.one?applicationId=web+id key',
  })
})

it("ignores the previous deployment's error until the new one starts", async () => {
  const { error, elapsed } = await waitOnOldRevision(['error', 'error', 'running', 'done'])

  expect({ error, elapsed }).toEqual({
    error:
      'Timed out waiting for https://example.test to serve new: HTTP 200, revision old; Dokploy deployed it, but its replica never became healthy',
    elapsed: 60_000,
  })
})

it('keeps waiting for the revision when Dokploy does not answer', async () => {
  const { error, elapsed } = await waitOnOldRevision([new Response('AUTH_SECRET=hidden', { status: 502 })])

  expect({ error, elapsed }).toEqual({ error: expect.stringMatching(/revision old; Dokploy answered 502$/), elapsed: 60_000 })
})
