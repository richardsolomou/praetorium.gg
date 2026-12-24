import type { LoggedCommand } from './battle'
import type { BattleClock } from './battleClock'
import type { BattleView } from './battleView'

/**
 * A battle's screen as named parts, so an answer carries only the parts that differ from the ones a page holds. The page
 * sends its marks, a digest of each part, and the server compares them with the screen it would answer in full: nothing
 * here depends on what happened in between, so an undo, a correction or a page many moves behind needs no case of its
 * own. Both sides cut, join and check a screen through this module alone.
 */

/** Raised when a mark, a part's name or a part's shape changes: a server answers any other version in full. */
export const BATTLE_PARTS_VERSION = 1

/** Entries of a list that only grows, as the report, that share a part. */
const CHUNK = 25
/** The share of a screen's text past which the full screen is as good as the parts that differ. */
const MOST_DIFFERING = 0.5
/** The longest marks a page sends, as they go in a read's address. */
const MARKS_SENT_MAX = 3_000

/** What a page asks an answer to start from. Without `parts` the screen comes in full; `log: true` asks for the whole log. */
export type BattleSince = { v: typeof BATTLE_PARTS_VERSION; parts?: string; log?: true | LogMark }
/** Where a page's confirmed log ends, with the server's digest of it, which only the server reads. */
export type LogMark = { seq: number; digest: string }
/** What a full answer carries beside the screen for a page that sent `since`: what it sends back next time. */
export type BattleMarks = { v: typeof BATTLE_PARTS_VERSION; parts: string; log?: LogMark }

/** The log's entries after the one at `from`, 0 for the whole log, and what the log then ends on, holds and digests to. */
export type LogChanges = LogMark & { from: number; entries: LoggedCommand[]; count: number }
/** A part's value. Never `unknown`, which a server function can't tell is sendable, so its whole answer would read as `{}`. */
type Part = object | null | undefined
/** Each part of a screen that differs, whole, and the digest of the resulting marks. */
type ScreenChanges = { v: typeof BATTLE_PARTS_VERSION; parts: Record<string, Part>; digest: string }
/** What an answer sends in place of a screen and a log. */
export type BattleChanges<Copy = unknown> = ScreenChanges & {
  log?: LogChanges
  /** The rest of the device's copy of the battle, whenever `log` is there. */
  copy?: Copy
}

/** A screen as a seat, a referee or a spectator is answered it. */
export type PartedScreen = {
  kind: 'battle' | 'spectator'
  view: BattleView
  clock: BattleClock
  mission?: unknown
  missions: readonly unknown[]
  report?: readonly unknown[]
  timeline?: readonly unknown[]
}

/** The confirmed copy a page holds: read-only, since a part changed in place is not caught. */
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

/** A 54-bit digest of a text's UTF-16 code units in nine characters. It tells parts apart; it guards nothing. */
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

/** A part's text, as its digest covers it. */
const textOf = (part: unknown) => JSON.stringify(part) ?? ''

const chunksOf = (length: number | null) => Array.from({ length: Math.ceil((length ?? 0) / CHUNK) }, (_, chunk) => chunk)

/** Every part's name for a screen of this shape, in the order marks list them. */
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

/** The screen cut into its parts, each a value of the screen's own, never a copy. */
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

/** The screen these parts were cut from. */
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

/** Marks are the shape, which names the parts, then each part's digest in that order. */
const marksText = (shape: Shape, digests: ReadonlyMap<string, string>) =>
  `${[shape.units.join('-'), shape.spans, shape.report ?? '', shape.timeline ?? ''].join('.')}~${namesOf(shape)
    .map((name) => digests.get(name))
    .join('')}`

const MARKS = /^(\d{1,3}(?:-\d{1,3}){0,3})\.(\d{1,5})\.(\d{0,5})\.(\d{0,5})~([\w-]*)$/

/** Each part's digest by its name, or null for text that is no marks. */
function digestsIn(marks: string): Map<string, string> | null {
  const [, units, spans, report, timeline, digests] = MARKS.exec(marks) ?? []
  if (units === undefined || digests === undefined) return null
  const length = (text: string | undefined) => (text ? Number(text) : null)
  const names = namesOf({ units: units.split('-').map(Number), spans: Number(spans), report: length(report), timeline: length(timeline) })
  if (digests.length !== names.length * DIGEST_LENGTH) return null
  return new Map(names.map((name, at) => [name, digests.slice(at * DIGEST_LENGTH, (at + 1) * DIGEST_LENGTH)]))
}

/**
 * The marks of `screen` and, for a page that holds `marks`, the parts it lacks: null where they are no marks, or where
 * more than `MOST_DIFFERING` of the screen differs.
 */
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

/**
 * The copy a page holds after a full answer, its `workspace` cut into the log and the rest, or null for an answer without
 * marks, as a server from before them gives.
 */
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

/** What a page sends to be answered with only what differs from the copy it holds; with none, what to start one from. */
export function sinceOf(held: HeldBattle | null, { log }: { log: boolean }): BattleSince {
  const since = held && held.marks.parts.length <= MARKS_SENT_MAX ? { parts: held.marks.parts } : {}
  return { v: BATTLE_PARTS_VERSION, ...since, ...(log ? { log: (held?.log && held.marks.log) ?? true } : {}) }
}

/**
 * The copy a page holds once `changes` are joined onto `held`, the one its request was sent with, or null when they don't
 * add up to what the server compared. Only the parts that came are digested; the rest keep the digests they came with.
 */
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

/** The log with its new entries after the one at `from`; undefined where none was asked for, null where they don't fit. */
function joinedLog(held: readonly LoggedCommand[] = [], changes: LogChanges | undefined) {
  if (!changes) return undefined
  const log = [...held.filter((entry) => entry.seq <= changes.from), ...changes.entries]
  return log.length === changes.count && (log.at(-1)?.seq ?? 0) === changes.seq ? log : null
}
