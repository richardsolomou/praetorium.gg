import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { preparedCatalogue } from './cataloguePin'

let worktree: string
let authoring: string
const write = (file: string, text: string) => fs.writeFileSync(path.join(worktree, file), text)
const pinning = (id: string) => JSON.stringify({ pointer: { id } })
const prepared = () => preparedCatalogue(worktree, path.join(worktree, 'catalogue-data'), async () => authoring)

beforeEach(async () => {
  worktree = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-pin-'))
  for (const name of ['catalogue-data', 'data-dev']) fs.mkdirSync(path.join(worktree, name))
  authoring = 'pins and readers'
  write('catalogue.json', pinning('one'))
  write('catalogue-data/revision.json', 'built from public sources')
  await prepared().remember()
})
afterEach(() => fs.rmSync(worktree, { recursive: true, force: true }))

it('calls data current until the checkout moves to another snapshot, pin or reader', async () => {
  expect(await prepared().state()).toBe('current')
  write('catalogue.json', pinning('two'))
  expect(await prepared().state()).toBe('outdated')
  write('catalogue.json', pinning('one'))
  authoring = 'a changed reader'
  expect(await prepared().state()).toBe('outdated')
})

it('leaves data somebody else put there alone', async () => {
  write('catalogue-data/revision.json', 'the newest published')
  write('catalogue.json', pinning('two'))
  expect(await prepared().state()).toBe('unknown')
  prepared().forget()
  write('catalogue-data/revision.json', 'built from public sources')
  expect(await prepared().state()).toBe('unknown')
})

it('does not say a snapshot has taken up a changed reader', async () => {
  write('catalogue-data/.snapshot.json', JSON.stringify({ id: 'one' }))
  await prepared().remember()
  authoring = 'a changed reader'
  expect(await prepared().state()).toBe('snapshot')
  write('catalogue.json', pinning('two'))
  expect(await prepared().state()).toBe('outdated')
})

it('calls data outdated while the readers do not bundle', async () => {
  const broken = preparedCatalogue(worktree, path.join(worktree, 'catalogue-data'), () => Promise.reject(new Error('a syntax error')))
  expect(await broken.state()).toBe('outdated')
})
