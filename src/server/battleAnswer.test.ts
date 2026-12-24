import { expect, it } from 'vitest'
import { submitSchema, tokenSchema, battleSinceSchema } from '../contracts/schemas'
import type { LoggedCommand } from '../core/battle'
import { logChanges } from './battleAnswer'

const note = (seq: number, text = `note ${seq}`): LoggedCommand => ({ seq, by: 'alice', at: seq, command: { kind: 'add-note', text } })
const log = [note(1), note(2), note(3)]
/** Where a page that holds the first `count` entries says its log ends. */
const heldAt = (count: number) => logChanges(log.slice(0, count), true).mark

it('sends only the entries after the ones a page holds', () => {
  const { mark, changes } = logChanges(log, heldAt(2))
  expect(changes).toEqual({ ...mark, from: 2, entries: [note(3)], count: 3 })
  expect(logChanges(log, mark).changes).toMatchObject({ from: 3, entries: [] })
})

it('sends the whole log to a page that holds none, or one that differs from what this reader is sent now', () => {
  const whole = { from: 0, entries: log, count: 3 }
  expect(logChanges(log, true).changes).toMatchObject(whole)
  // An army rewritten in place keeps its sequence, so only its content tells.
  const rewritten = [note(1, 'rewritten'), ...log.slice(1)]
  expect(logChanges(rewritten, heldAt(3)).changes).toMatchObject({ from: 0, entries: rewritten })
  // The page holds a command removed since.
  expect(logChanges(log.slice(0, 2), heldAt(3)).changes).toMatchObject({ from: 0, count: 2 })
  expect(logChanges([note(1), note(3)], heldAt(3)).changes).toMatchObject({ from: 0, count: 2 })
})

it('reads marks of another version, or none it can read, as nothing sent', () => {
  for (const since of [{ v: 2, parts: 'x' }, { v: 1, parts: 5 }, { v: 1, parts: 'x'.repeat(4_001) }, 'x', null])
    expect(battleSinceSchema.parse(since)).toBeUndefined()
  expect(battleSinceSchema.parse({ v: 1, log: true })).toEqual({ v: 1, log: true })
})

// These are what a server from before `since` reads, which a rollback puts back in front of pages that send it.
it('is dropped by the schemas a server from before it validates with', () => {
  const since = { v: 1, parts: '2.0..~', log: { seq: 3, digest: 'x' } }
  expect(tokenSchema.parse({ token: 'battle', since })).toEqual({ token: 'battle' })
  const sent = { token: 'battle', expectedSeq: 3, command: { kind: 'advance' } }
  expect(submitSchema.parse({ ...sent, since })).toEqual(sent)
})
