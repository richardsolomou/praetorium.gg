import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { TOURNAMENT_LIST_WINDOW_DAYS } from '../core/tournamentDiscovery'
import { fetchWithRetry } from './fetch'
import { replaceFile } from './replaceFile'

export const MINI_HEADQUARTERS = 'https://miniheadquarters.com'
const TOURNAMENTS = `${MINI_HEADQUARTERS}/tournaments/individual`
export const MINI_HEADQUARTERS_RESULTS = `${TOURNAMENTS}/results`
const HEADERS = { 'user-agent': 'praetorium.gg (+https://praetorium.gg)' }
const PAUSE_MS = 1000
/** Results and lists can be published after an event ends, so one without them is checked again until it is this old. */
const SETTLED_DAYS = 14
const MAX_PAGES = 20
/** Marks an event whose every published list is held. A number, as releases that kept only the first places compare it with theirs. */
const ALL_PLACINGS = 1_000_000

export type Placing = { ranking: number; record: string; list: string }
export type MiniHeadquartersEvent = {
  eventId: string
  name: string
  url: string
  date: string
  rounds: number
  player_count: number
  players: Placing[]
  source: 'miniheadquarters'
}

type CachedMiniHeadquartersEvent = MiniHeadquartersEvent & {
  /** Places 5–10 of an event last read by a release that stored them apart. */
  extraPlacings?: Placing[]
  placingLimit?: number
}

const NAMED: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', copy: '©' }
const decoded = (text: string) =>
  text.replaceAll(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(Number.parseInt(code.slice(2), 16))
    if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)))
    return NAMED[code.toLowerCase()] ?? entity
  })
const plain = (html: string) =>
  decoded(html.replaceAll(/<[^>]+>/g, ''))
    .replaceAll(/\s+/g, ' ')
    .trim()

/** The date an event's address ends with, which is the day it was played once it has finished. */
const slugDate = (slug: string) => slug.match(/(\d{4}-\d{2}-\d{2})$/)?.[1] ?? null

/** Each event address on a page of finished tournaments. */
export function listedEvents(html: string) {
  return [...new Set([...html.matchAll(/\/tournaments\/individual\/details\/([a-z0-9-]+)"/g)].map((match) => match[1]!))]
}

/** Every player's final ranking, name and record from an event's results page, and how many rounds it played. */
export function eventResults(html: string, slug: string) {
  const name = plain(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').replace(/\s*\|\s*MiniHeadQuarters$/i, '')
  const rounds = new Set([...html.matchAll(new RegExp(`/results/${slug}/round/(\\d+)`, 'g'))].map((match) => match[1])).size
  const players = html
    .split('<article')
    .slice(1)
    .flatMap((article) => {
      const ranking = article.match(/text-2xl font-bold text-orange-400">\s*(\d+)\s*</)?.[1]
      const player = article.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1]
      if (!ranking || !player) return []
      const games = [...article.matchAll(/<span class="font-semibold text-\w+-400">([WLD])<\/span>/g)].map((match) => match[1])
      const tally = (result: string) => games.filter((game) => game === result).length
      return [{ ranking: Number(ranking), player: plain(player), record: `W${tally('W')} L${tally('L')} D${tally('D')}` }]
    })
  return { name, rounds, players }
}

/** Each army list on an event's lists page, by the "player - faction" label it is shown under. */
export function eventLists(html: string) {
  return html
    .split('<article')
    .slice(1)
    .flatMap((article) => {
      const label = article.match(/<span class="text-base font-semibold[^"]*">([\s\S]*?)<\/span>/)?.[1]
      const body = article.match(/<div[^>]*whitespace-pre-line[^>]*>([\s\S]*?)<\/div>/)?.[1]
      if (!label || !body) return []
      const text = decoded(body.replaceAll(/<br\s*\/?>/g, '\n').replaceAll(/<[^>]+>/g, '')).trim()
      return text ? [{ label: plain(label), text }] : []
    })
}

/** A player's list, matched by the name that starts its label, since the label goes on to name the faction. */
const listOf = (lists: readonly { label: string; text: string }[], player: string) =>
  lists.find(({ label }) => label === player || label.startsWith(`${player} - `))?.text

/** A stable id in the shape 40k Stats' list ids take, so both sources share one cache and one address. */
const listId = (slug: string, ranking: number) =>
  createHash('sha256').update(`miniheadquarters ${slug} ${ranking}`).digest('hex').slice(0, 32)

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10)

async function page(url: string) {
  const response = await fetchWithRetry(url, { headers: HEADERS })
  await sleep(PAUSE_MS)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Mini Headquarters answered ${response.status}`)
  return response.text()
}

/**
 * Adds every list from finished events in the last six months, including the rest of an event cached with only its first places.
 * Player names only match a ranking to its list. A failed fetch still returns the cached events and the error.
 */
export async function miniHeadquartersEvents(
  directory: string,
  writeList: (id: string, text: string) => Promise<void>,
  now = new Date(),
): Promise<{ events: MiniHeadquartersEvent[]; failure: unknown }> {
  const cache = path.join(directory, 'miniheadquarters')
  await fs.mkdir(cache, { recursive: true })
  const since = daysBefore(now, TOURNAMENT_LIST_WINDOW_DAYS)
  let failure: unknown = null
  try {
    await fetchNewEvents(cache, writeList, now, since)
  } catch (error) {
    failure = error
  }
  const events: MiniHeadquartersEvent[] = []
  for (const file of await fs.readdir(cache)) {
    if (!file.endsWith('.json')) continue
    const {
      extraPlacings = [],
      placingLimit: _limit,
      ...event
    } = JSON.parse(await fs.readFile(path.join(cache, file), 'utf8')) as CachedMiniHeadquartersEvent
    if (event.date >= since) events.push({ ...event, players: [...event.players, ...extraPlacings] })
  }
  return { events, failure }
}

async function fetchNewEvents(cache: string, writeList: (id: string, text: string) => Promise<void>, now: Date, since: string) {
  const today = now.toISOString().slice(0, 10)
  const slugs: string[] = []
  for (let number = 1; number <= MAX_PAGES; number++) {
    const found = listedEvents((await page(`${TOURNAMENTS}/?game_system=1&status=STATUS_ENDED&page_size=48&page=${number}`)) ?? '')
    // Pages run roughly newest first, so the first page with nothing in the window is the last one worth reading.
    const dated = found.filter((slug) => {
      const date = slugDate(slug)
      return date && date >= since && date <= today
    })
    slugs.push(...dated)
    if (!dated.length) break
  }
  for (const slug of new Set(slugs)) {
    const file = path.join(cache, `${slug}.json`)
    const previous = await fs.readFile(file, 'utf8').then(
      (text) => JSON.parse(text) as CachedMiniHeadquartersEvent,
      () => null,
    )
    if ((previous?.placingLimit ?? 0) >= ALL_PLACINGS) continue
    const date = slugDate(slug)!
    const { name, rounds, players } = eventResults((await page(`${MINI_HEADQUARTERS_RESULTS}/${slug}`)) ?? '', slug)
    const settled = date < daysBefore(now, SETTLED_DAYS)
    // A finished event without results, such as a cancelled one, is kept empty once settled so it is not asked for again.
    if (!players.length && !settled) continue
    const lists = players.length ? eventLists((await page(`${TOURNAMENTS}/army-lists/${slug}`)) ?? '') : []
    const placings = new Map(
      [...(previous?.players ?? []), ...(previous?.extraPlacings ?? [])].map((placing) => [placing.ranking, placing]),
    )
    for (const { ranking, player, record } of players) {
      const text = listOf(lists, player)
      if (!text || placings.has(ranking)) continue
      const id = listId(slug, ranking)
      await writeList(id, text)
      placings.set(ranking, { ranking, record, list: id })
    }
    if (players.length && !placings.size && !settled) continue
    const event: CachedMiniHeadquartersEvent = {
      // Results that have lost players since they were first read say less about the event than those did.
      ...(previous && players.length < previous.player_count
        ? previous
        : { eventId: slug, name, url: `${MINI_HEADQUARTERS_RESULTS}/${slug}`, date, rounds, player_count: players.length }),
      players: [...placings.values()],
      extraPlacings: undefined,
      source: 'miniheadquarters',
      placingLimit: settled || placings.size >= players.length ? ALL_PLACINGS : undefined,
    }
    await replaceFile(file, (temporary) => fs.writeFile(temporary, JSON.stringify(event)))
  }
}
