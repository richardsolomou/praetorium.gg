import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { CombatAnswer, CombatRequest } from '../core/combatMatchup'
import { combatAnswerStore } from './combatAnswerStore'

let directory: string
let engine: string

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'combat-answers-'))
  engine = path.join(directory, 'engine.mjs')
  fs.writeFileSync(engine, 'export const version = 1')
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

const request = { ranged: { attacks: 10 } } as unknown as CombatRequest
const answer = { ranged: { result: { meanDamage: 4 } } } as unknown as CombatAnswer

it('reads back an answer saved before a restart', async () => {
  const before = combatAnswerStore(directory, engine)
  await before.load(1024)
  before.save(request, answer)
  await before.close()
  expect(await combatAnswerStore(directory, engine).load(1024)).toEqual([[request, answer]])
})

it('forgets answers a different engine computed', async () => {
  const before = combatAnswerStore(directory, engine)
  await before.load(1024)
  before.save(request, answer)
  await before.close()
  fs.writeFileSync(engine, 'export const version = 2')
  expect(await combatAnswerStore(directory, engine).load(1024)).toEqual([])
})

it('keeps the newest answers that fit, so the file stays bounded', async () => {
  const before = combatAnswerStore(directory, engine)
  await before.load(1024)
  const older = { ranged: { attacks: 1 } } as unknown as CombatRequest
  before.save(older, answer)
  before.save(request, answer)
  await before.close()
  const line = `${JSON.stringify([request, answer])}\n`
  expect(await combatAnswerStore(directory, engine).load(line.length)).toEqual([[request, answer]])
})

it('skips a line another replica left half written', async () => {
  const before = combatAnswerStore(directory, engine)
  await before.load(1024)
  before.save(request, answer)
  await before.close()
  const [file] = fs.readdirSync(directory).filter((name) => name.endsWith('.jsonl'))
  fs.appendFileSync(path.join(directory, file!), '[{"ranged":')
  expect(await combatAnswerStore(directory, engine).load(1024)).toEqual([[request, answer]])
})

it('saves nothing until it has loaded, since loading may replace the file', async () => {
  const before = combatAnswerStore(directory, engine)
  before.save(request, answer)
  await before.close()
  expect(await combatAnswerStore(directory, engine).load(1024)).toEqual([])
})
