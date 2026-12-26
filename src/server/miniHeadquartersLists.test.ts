import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { eventLists, eventResults, miniHeadquartersEvents } from './miniHeadquartersLists'

// Without the pause between pages.
vi.mock('node:timers/promises', async (original) => ({
  ...(await original<typeof import('node:timers/promises')>()),
  setTimeout: async () => undefined,
}))

const result = (ranking: number, player: string, games: string[]) => `
  <article class="rounded-3xl border">
    <div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-500/10 text-2xl font-bold text-orange-400">
      ${ranking}
    </div>
    <h2 class="text-2xl font-bold tracking-tight text-white">
      ${player}
    </h2>
    <p class="mt-3 text-base leading-7 text-slate-200">
      ${games.map((game) => `<span class="font-semibold text-green-400">${game}</span>`).join('<span class="mx-1 text-slate-500">/</span>')}
    </p>
  </article>`

it("reads each player's ranking and record from an event's results", () => {
  const html = `<title>GT n78 | MiniHeadQuarters</title>
    <a href="/tournaments/individual/results/gt-2026-07-12/round/1">Round 1</a>
    <a href="/tournaments/individual/results/gt-2026-07-12/round/2">Round 2</a>
    <a href="/tournaments/individual/results/gt-2026-07-12/round/3">Round 3</a>
    ${result(1, 'Elways', ['W', 'W', 'W'])}${result(2, 'Pat &amp; Co', ['W', 'D', 'L'])}`

  expect(eventResults(html, 'gt-2026-07-12')).toEqual({
    name: 'GT n78',
    rounds: 3,
    players: [
      { ranking: 1, player: 'Elways', record: 'W3 L0 D0' },
      { ranking: 2, player: 'Pat & Co', record: 'W1 L1 D1' },
    ],
  })
})

it('reads each army list as text under its player and faction label', () => {
  const html = `<article class="overflow-hidden">
      <span class="text-base font-semibold text-white sm:text-lg">
        Ayor - Imperium - Adeptus Custodes
      </span>
      <div class="whitespace-pre-line text-sm leading-7 text-slate-300">
        Shield Host (1 000 Points)<br><br>Allarus Custodians&#x27; axes
      </div>
    </article>`

  expect(eventLists(html)).toEqual([
    { label: 'Ayor - Imperium - Adeptus Custodes', text: "Shield Host (1 000 Points)\n\nAllarus Custodians' axes" },
  ])
})

it('adds the rest of an event cached with only its first places, keeping the links it had', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mini-headquarters-lists-'))
  const slug = 'gt-2026-07-12'
  const cache = path.join(directory, 'miniheadquarters')
  const cacheFile = path.join(cache, `${slug}.json`)
  const original = { ranking: 1, record: 'W3 L0 D0', list: 'existing-id' }
  await fs.mkdir(cache)
  await fs.writeFile(cacheFile, JSON.stringify({ eventId: slug, name: 'GT', date: '2026-07-12', player_count: 16, players: [original] }))
  const rows = Array.from({ length: 16 }, (_, index) => result(index + 1, `Player ${index + 1}`, ['W', 'L', 'W']))
  const lists = Array.from(
    { length: 16 },
    (_, index) =>
      `<article><span class="text-base font-semibold">Player ${index + 1}</span><div class="whitespace-pre-line">List ${index + 1}</div></article>`,
  )
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.pathname.endsWith('/' + slug)) {
      return new Response(url.pathname.includes('/results/') ? `<title>GT | MiniHeadQuarters</title>${rows.join('')}` : lists.join(''))
    }
    return new Response(url.searchParams.get('page') === '1' ? `<a href="/tournaments/individual/details/${slug}">GT</a>` : '')
  })
  const written: string[] = []
  try {
    const loaded = await miniHeadquartersEvents(
      directory,
      async (_id, text) => {
        written.push(text)
      },
      new Date('2026-07-30'),
    )
    const stored = JSON.parse(await fs.readFile(cacheFile, 'utf8')) as {
      players: { ranking: number; list: string }[]
    }
    expect(loaded.failure).toBeNull()
    expect(loaded.events[0]?.players.map(({ ranking }) => ranking)).toEqual(Array.from({ length: 16 }, (_, index) => index + 1))
    expect(stored.players[0]).toEqual(original)
    expect(written).toEqual(Array.from({ length: 15 }, (_, index) => `List ${index + 2}`))
  } finally {
    fetch.mockRestore()
  }
})
