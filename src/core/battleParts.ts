import type { LoggedCommand } from './battle'
import type { BattleClock } from './battleClock'
import type { BattleView } from './battleView'

/**
 * Cuts a screen into named parts so an answer carries only those whose digest differs from the page's marks; server and page both cut,
 * join and check through this module alone.
 */

/** Raise when a mark, a part's name or a part's shape changes: a server answers any other version in full. */
export const BATTLE_PARTS_VERSION = 1

/** Entries of a list that only grows, as the report, that share a part. */
const CHUNK = 25
/** Past this share, the full screen is as good as the parts that differ. */
const MOST_DIFFERING = 0.5
/** They go in a read's address. */
const MARKS_SENT_MAX = 3_000

/** Without `parts` the screen comes in full; `log: true` asks for the whole log. */
export type BattleSince = { v: typeof BATTLE_PARTS_VERSION; parts?: string; log?: true | LogMark }
/** The digest is the server's, and only it reads it. */
export type LogMark = { seq: number; digest: string }
/** What a full answer to a page that sent `since` carries for it to send back next time. */
export type BattleMarks = { v: typeof BATTLE_PARTS_VERSION; parts: string; log?: LogMark }

/** The entries after `from`, 0 for the whole log, and what the log then ends on, holds and digests to. */
export type LogChanges = LogMark & { from: number; entries: LoggedCommand[]; count: number }
/** Never `unknown`, which a server function can't tell is sendable, so its whole answer would read as `{}`. */
type Part = object | null | undefined
/** `digest` covers the resulting marks. */
type ScreenChanges = { v: typeof BATTLE_PARTS_VERSION; parts: Record<string, Part>; digest: string }
export type BattleChanges<Copy = unknown> = ScreenChanges & {
  log?: LogChanges
  /** The rest of the device's copy, whenever `log` is there. */
  copy?: Copy
}

export type PartedScreen = {
  kind: 'battle' | 'spectator'
  view: BattleView
  clock: BattleClock
  mission?: unknown
  missions: readonly unknown[]
  report?: readonly unknown[]
  timeline?: readonly unknown[]
}

/** Read-only, since a part changed in place is not caught. */
export type HeldBattle<Screen extends PartedScreen = PartedScreen, Copy = unknown> = {
  readonly screen: Screen
  readonly marks: BattleMarks
  readonly log?: readonly LoggedCommand[]
  readonly copy?: Copy
}

/** Each list's length, which names every part. */
type Shape = { units: number[]; spans: number; report: number | null; timeline: number | null }
type Parts = Map<string, Part>

const DIGEST_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const DIGEST_LENGTH = 9

/** 54 bits over UTF-16 code units, to tell parts apart and never to guard anything. */
export function digestOf(text: string) {
  let one = 0xdeadbeef
  let two = 0x41c6ce57
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at)
    one = Math.imul(one ^ unit, 2654435761)
    two = Math.imul(two ^ unit, 1597334677)
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909)
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909)
  let digest = ''
  for (let low = one >>> 0, at = 0; at < 5; at++, low >>>= 6) digest += DIGEST_LETTERS[low & 63]
  for (let high = two >>> 0, at = 0; at < 4; at++, high >>>= 6) digest += DIGEST_LETTERS[high & 63]
  return digest
}

const textOf = (part: unknown) => JSON.stringify(part) ?? ''

const chunksOf = (length: number | null) => Array.from({ length: Math.ceil((length ?? 0) / CHUNK) }, (_, chunk) => chunk)

/** In the order marks list them. */
function namesOf({ units, spans, report, timeline }: Shape) {
  return [
    's',
    'view',
    'setup',
    'clock',
    'missions',
    ...chunksOf(spans).map((chunk) => `spans${chunk}`),
    ...chunksOf(report).map((chunk) => `report${chunk}`),
    ...chunksOf(timeline).map((chunk) => `timeline${chunk}`),
    ...units.flatMap((count, seat) => [
      `p${seat}`,
      `p${seat}roster`,
      `p${seat}stratagems`,
      `p${seat}cards`,
      ...Array.from({ length: count }, (_, unit) => `p${seat}u${unit}`),
    ]),
  ]
}

const shapeOf = ({ view, clock, report, timeline }: PartedScreen): Shape => ({
  units: view.players.map((player) => player.units.length),
  spans: clock.spans.length,
  report: report ? report.length : null,
  timeline: timeline ? timeline.length : null,
})

/** Each part is a value of the screen's own, never a copy. */
function partsOf(screen: PartedScreen): Parts {
  const { view, clock, missions, report, timeline, ...rest } = screen
  const { players, setup, ...table } = view
  const { spans, ...running } = clock
  const { mission, ...kind } = rest
  const parts: Parts = new Map<string, Part>([
    ['s', { ...kind, shape: shapeOf(screen) }],
    ['view', table],
    ['setup', setup],
    ['clock', running],
    ['missions', { ...('mission' in rest ? { mission } : {}), missions }],
  ])
  const chunked = (name: string, list: readonly unknown[] = []) => {
    for (const chunk of chunksOf(list.length)) parts.set(`${name}${chunk}`, list.slice(chunk * CHUNK, (chunk + 1) * CHUNK))
  }
  chunked('spans', spans)
  chunked('report', report)
  chunked('timeline', timeline)
  players.forEach(({ roster, units, stratagems, remainingSecondaries, ...player }, seat) => {
    parts.set(`p${seat}`, player)
    parts.set(`p${seat}roster`, roster)
    parts.set(`p${seat}stratagems`, stratagems)
    parts.set(`p${seat}cards`, remainingSecondaries)
    units.forEach((unit, at) => parts.set(`p${seat}u${at}`, unit))
  })
  return parts
}

function joined(parts: Parts): PartedScreen {
  const { shape, ...kind } = parts.get('s') as { kind: PartedScreen['kind']; shape: Shape }
  const list = (name: string, length: number | null) =>
    length === null ? undefined : chunksOf(length).flatMap((chunk) => parts.get(`${name}${chunk}`) as unknown[])
  const report = list('report', shape.report)
  const timeline = list('timeline', shape.timeline)
  return {
    ...kind,
    view: {
      ...(parts.get('view') as object),
      setup: parts.get('setup'),
      players: shape.units.map((count, seat) => ({
        ...(parts.get(`p${seat}`) as object),
        roster: parts.get(`p${seat}roster`),
        units: Array.from({ length: count }, (_, unit) => parts.get(`p${seat}u${unit}`)),
        stratagems: parts.get(`p${seat}stratagems`),
        remainingSecondaries: parts.get(`p${seat}cards`),
      })),
    } as BattleView,
    clock: { ...(parts.get('clock') as object), spans: list('spans', shape.spans) } as BattleClock,
    ...(parts.get('missions') as { missions: unknown[] }),
    ...(report ? { report } : {}),
    ...(timeline ? { timeline } : {}),
  }
}

/** The shape, which names the parts, then each part's digest in that order. */
const marksText = (shape: Shape, digests: ReadonlyMap<string, string>) =>
  `${[shape.units.join('-'), shape.spans, shape.report ?? '', shape.timeline ?? ''].join('.')}~${namesOf(shape)
    .map((name) => digests.get(name))
    .join('')}`

const MARKS = /^(\d{1,3}(?:-\d{1,3}){0,3})\.(\d{1,5})\.(\d{0,5})\.(\d{0,5})~([\w-]*)$/

/** Null for text that is no marks. */
function digestsIn(marks: string): Map<string, string> | null {
  const [, units, spans, report, timeline, digests] = MARKS.exec(marks) ?? []
  if (units === undefined || digests === undefined) return null
  const length = (text: string | undefined) => (text ? Number(text) : null)
  const names = namesOf({ units: units.split('-').map(Number), spans: Number(spans), report: length(report), timeline: length(timeline) })
  if (digests.length !== names.length * DIGEST_LENGTH) return null
  return new Map(names.map((name, at) => [name, digests.slice(at * DIGEST_LENGTH, (at + 1) * DIGEST_LENGTH)]))
}

/** `parts` is null for unreadable marks, or where more than `MOST_DIFFERING` of the screen differs. */
export function screenChanges(screen: PartedScreen, marks: string | undefined): { marks: string; changes: ScreenChanges | null } {
  const parts = partsOf(screen)
  const texts = new Map([...parts].map(([name, part]) => [name, textOf(part)]))
  const digests = new Map([...texts].map(([name, text]) => [name, digestOf(text)]))
  const now = marksText(shapeOf(screen), digests)
  const held = marks === undefined ? null : digestsIn(marks)
  if (!held) return { marks: now, changes: null }
  const differing = [...parts.keys()].filter((name) => held.get(name) !== digests.get(name))
  const weight = (names: Iterable<string>) => [...names].reduce((total, name) => total + texts.get(name)!.length, 0)
  if (weight(differing) > weight(parts.keys()) * MOST_DIFFERING) return { marks: now, changes: null }
  return {
    marks: now,
    changes: {
      v: BATTLE_PARTS_VERSION,
      parts: Object.fromEntries(differing.map((name) => [name, parts.get(name)])),
      digest: digestOf(now),
    },
  }
}

/** Null for an answer without marks, as a server from before them gives. */
export function heldFrom<Screen extends PartedScreen, Workspace extends { log: readonly LoggedCommand[] }>(answer: {
  screen: Screen
  marks?: BattleMarks
  workspace?: Workspace
}): HeldBattle<Screen, Omit<Workspace, 'log'>> | null {
  const { screen, marks, workspace } = answer
  if (marks?.v !== BATTLE_PARTS_VERSION) return null
  if (!marks.log || !workspace) return { screen, marks: { v: marks.v, parts: marks.parts } }
  const { log, ...copy } = workspace
  return { screen, marks, log, copy }
}

export function sinceOf(held: HeldBattle | null, { log }: { log: boolean }): BattleSince {
  const since = held && held.marks.parts.length <= MARKS_SENT_MAX ? { parts: held.marks.parts } : {}
  return { v: BATTLE_PARTS_VERSION, ...since, ...(log ? { log: (held?.log && held.marks.log) ?? true } : {}) }
}

/** Null when the parts don't add up to what the server compared; only those that came are digested again. */
export function applyChanges<Screen extends PartedScreen, Copy>(
  held: HeldBattle<Screen, Copy>,
  changes: BattleChanges<Copy>,
): HeldBattle<Screen, Copy> | null {
  const heldDigests = digestsIn(held.marks.parts)
  if (changes.v !== BATTLE_PARTS_VERSION || !heldDigests) return null
  const sent = Object.entries(changes.parts)
  const parts = new Map([...partsOf(held.screen), ...sent])
  const digests = new Map([...heldDigests, ...sent.map(([name, part]) => [name, digestOf(textOf(part))] as const)])
  const { shape } = parts.get('s') as { shape: Shape }
  const marks = marksText(shape, digests)
  if (digestOf(marks) !== changes.digest) return null
  const log = joinedLog(held.log, changes.log)
  if (log === null) return null
  return {
    screen: joined(parts) as Screen,
    marks: { v: BATTLE_PARTS_VERSION, parts: marks, ...(changes.log ? { log: { seq: changes.log.seq, digest: changes.log.digest } } : {}) },
    ...(log ? { log, copy: changes.copy } : {}),
  }
}

/** Undefined where none was asked for, null where the entries don't fit. */
function joinedLog(held: readonly LoggedCommand[] = [], changes: LogChanges | undefined) {
  if (!changes) return undefined
  const log = [...held.filter((entry) => entry.seq <= changes.from), ...changes.entries]
  return log.length === changes.count && (log.at(-1)?.seq ?? 0) === changes.seq ? log : null
}
