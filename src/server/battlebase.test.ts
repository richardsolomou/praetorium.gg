import { afterEach, expect, it, vi } from 'vitest'
import { battlebasePlayer, battlebaseRosters } from './battlebase'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** The answer BattleBase gives every request from outside its own apps. */
const refusal = () =>
  Response.json(
    {
      errors: [
        {
          message:
            "BattleBase's API is only for BattleBase's own apps. See https://www.battlebase.app/terms or contact hello@battlebase.app.",
          extensions: { code: 'FORBIDDEN' },
        },
      ],
    },
    { status: 403 },
  )

const answering = (answer: () => Response) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer()),
  )

async function refusedWith(lookup: Promise<unknown>) {
  const thrown = await lookup.then(
    () => null,
    (error: unknown) => error,
  )
  return thrown instanceof Response ? { status: thrown.status, message: await thrown.text() } : thrown
}

it('says a refused list lookup cannot work, and that the list can be pasted as text', async () => {
  answering(refusal)
  expect(await refusedWith(battlebaseRosters('league-player'))).toEqual({
    status: 403,
    message:
      'BattleBase no longer lets other apps read its lists and games. Copy the list from BattleBase as text and paste it under Paste.',
  })
})

it('says a refused player lookup cannot work, without asking to try again', async () => {
  answering(refusal)
  expect(await refusedWith(battlebasePlayer({ username: 'league-player' }))).toEqual({
    status: 403,
    message: 'BattleBase no longer lets other apps read its lists and games.',
  })
})

it.each([
  ['another refusal', () => new Response('bad request', { status: 400 })],
  ['an answer that cannot be read', () => new Response('<html>', { status: 200 })],
])('still asks to try again later after %s', async (_, answer) => {
  answering(answer)
  expect(await refusedWith(battlebaseRosters('league-player'))).toEqual({
    status: 502,
    message: 'BattleBase did not answer as expected. Try again later.',
  })
})
