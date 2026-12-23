import { expect, it } from 'vitest'
import { dokployDeployment, dokployStatus, waitForWebRevision } from './webReadiness'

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

const FAILED = "Dokploy failed the deployment; its log is in the application's Deployments"
const timedOut = (state: string) => `Timed out waiting for https://example.test to serve new: HTTP 200, revision old; ${state}`

/** Waits a minute on a site that keeps the old revision while Dokploy answers each of `statuses` in turn, then the last one again. */
async function waitOnOldRevision(before: string, statuses: string[]) {
  let elapsed = 0
  let asked = 0
  const message = await waitForWebRevision('https://example.test', 'new', {
    timeoutMs: 60_000,
    now: () => elapsed,
    pause: async () => {
      elapsed += 1_000
    },
    request: async () => new Response(null, { headers: { 'x-praetorium-revision': 'old' } }),
    deployment: dokployDeployment(before, async () => statuses[Math.min(asked++, statuses.length - 1)]!),
  }).then(
    () => 'served',
    (error: Error) => error.message,
  )
  return { message, elapsed }
}

it.each([
  { when: 'it fails before the first look', before: 'done', statuses: ['error'], elapsed: 0 },
  { when: 'it fails after running', before: 'done', statuses: ['done', 'running', 'error'], elapsed: 10_000 },
  { when: 'it fails after an earlier failure', before: 'error', statuses: ['error', 'running', 'error'], elapsed: 10_000 },
])('stops as soon as Dokploy fails the deployment: $when', async ({ before, statuses, elapsed }) => {
  expect(await waitOnOldRevision(before, statuses)).toEqual({ message: FAILED, elapsed })
})

it.each([
  {
    when: "an error is the previous deployment's",
    before: 'error',
    statuses: ['error', 'error', 'running', 'done'],
    state: 'Dokploy deployed it, but its replica never became healthy',
  },
  {
    when: 'an older deployment was still running and then failed',
    before: 'running',
    statuses: ['running', 'error', 'running'],
    state: 'Dokploy is still deploying it',
  },
  { when: 'Dokploy does not answer', before: 'done', statuses: ['HTTP 502'], state: "Dokploy's status is HTTP 502" },
])('keeps waiting when $when', async ({ before, statuses, state }) => {
  expect(await waitOnOldRevision(before, statuses)).toEqual({ message: timedOut(state), elapsed: 60_000 })
})

it("reads one word of Dokploy's answer, which holds the application's secrets", async () => {
  const read = (answer: () => Response) =>
    dokployStatus('https://dokploy.test', 'key', 'web id', async (input, init) => {
      const { url, headers } = new Request(input, init)
      expect([url, headers.get('x-api-key')]).toEqual(['https://dokploy.test/api/application.one?applicationId=web+id', 'key'])
      return answer()
    })
  const env = 'AUTH_SECRET=hidden'

  expect([
    await read(() => Response.json({ applicationStatus: 'running', env })),
    await read(() => Response.json({ applicationStatus: env, env })),
    await read(() => new Response(env, { status: 502 })),
    await read(() => new Response(env)),
  ]).toEqual(['running', 'unknown', 'HTTP 502', 'no answer'])
})
