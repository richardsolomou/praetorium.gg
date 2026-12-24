import { expect, it } from 'vitest'
import { anotherServerAnswers } from './otherServer'

/** What the public address answers to each request in turn, then the last one again. */
async function asked(answers: (number | Error)[], address: string | undefined = 'https://example.test') {
  const requests: string[] = []
  const found = await anotherServerAnswers({
    address,
    pause: async () => {},
    request: async (input) => {
      const answer = answers[Math.min(requests.push(new Request(input).url), answers.length) - 1]!
      if (answer instanceof Error) throw answer
      return new Response(null, { status: answer })
    },
  })
  return { found, requests }
}

const health = 'https://example.test/api/health'
it.each([
  { when: 'answers', answers: [200], found: true, requests: [health] },
  { when: 'misses a request first', answers: [new Error('timed out'), 503, 200], found: true, requests: [health, health, health] },
  { when: 'never answers healthy', answers: [new Error('refused'), 502], found: false, requests: [health, health, health] },
])('asks the public address whether another server $when', async ({ answers, found, requests }) => {
  expect(await asked(answers)).toEqual({ found, requests })
})

it('finds none without a public address', async () => {
  expect(await asked([200], '')).toEqual({ found: false, requests: [] })
})
