import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { collectionDatasheets } from '../src/core/collection'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { collectionDatasheetsSchema } from '../src/server/collectionUnits'
import { holdsNoBsdataBooks } from '../src/shared/vsDataOffers'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'

// The freeze script reads the snapshot this suite already loaded, so refreezing it costs no second load.
vi.mock('./lib/catalogueSnapshotLoad', async (original) => {
  const actual = await original<typeof import('./lib/catalogueSnapshotLoad')>()
  return { ...actual, loadSnapshotWithRules: actual.sharedSnapshot }
})

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')

/** What a collection reads of a snapshot: its datasheets by book, as the add and wish pickers list them. */
function collectionOf(snapshot: string) {
  const { catalogue, rules } = loadSnapshotWithRules(snapshot)
  return {
    catalogue,
    shelves: catalogueEditionLoaders(
      snapshot,
      () => catalogue,
      () => rules,
    ).collectionUnits(),
  }
}

/**
 * The pinned snapshot as it reads once the BSData pin goes: every file it holds but the tree, and a revision that pins
 * none, so the catalogue loads from VS Data alone (`treelessCatalogue`).
 */
function withoutTree(snapshot: string) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'collection-treeless-'))
  for (const name of fs.readdirSync(snapshot))
    if (name !== 'definitions' && name !== 'revision.json') fs.symlinkSync(path.join(snapshot, name), path.join(copy, name))
  const { definitions: _definitions, ...revision } = JSON.parse(fs.readFileSync(path.join(snapshot, 'revision.json'), 'utf8'))
  fs.writeFileSync(path.join(copy, 'revision.json'), JSON.stringify(revision))
  return copy
}

let treeless: string
let tree: ReturnType<typeof collectionOf>
let vsOnly: ReturnType<typeof collectionOf>
beforeAll(() => {
  treeless = withoutTree(directory)
  tree = collectionOf(directory)
  vsOnly = collectionOf(treeless)
}, 300_000)
afterAll(() => fs.rmSync(treeless, { recursive: true, force: true }))

// A release or snapshot that lists another datasheet with the tree fails these until `scripts/freezeCollectionDatasheets.ts`
// files it (`catalogue/legacy-ids/collection-datasheets.json`).
it('files every datasheet a collection holds under the same army, by the same name, with or without the tree', () => {
  expect(holdsNoBsdataBooks(tree.catalogue)).toBe(false)
  expect(holdsNoBsdataBooks(vsOnly.catalogue)).toBe(true)
  const filed = (shelves: typeof tree.shelves) =>
    [...collectionDatasheets(shelves)].map(([id, { catalogueId, faction, name }]) => `${id} ${catalogueId} ${faction} ${name}`).toSorted()
  const treed = filed(tree.shelves)

  expect(treed.length).toBeGreaterThan(1_000)
  expect(filed(vsOnly.shelves)).toEqual(treed)
})

it('lists the same datasheets in each book’s pickers, in the same order, with or without the tree', () => {
  const listed = (shelves: typeof tree.shelves) => shelves.map(({ catalogueId, units }) => [catalogueId, units.map((unit) => unit.id)])

  expect(listed(vsOnly.shelves)).toEqual(listed(tree.shelves))
})

// Refreezing reads every default rules version of the tree again, as the script does.
it('refreezes the tree without dropping a datasheet the map files, adding the ones it lacks after it', { timeout: 300_000 }, async () => {
  const frozen = collectionDatasheetsSchema.parse(
    JSON.parse(fs.readFileSync('catalogue/legacy-ids/collection-datasheets.json', 'utf8')),
  ).books
  const [book, [lacking, ...kept]] = Object.entries(frozen).find(([, ids]) => ids.length > 1)!
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'collection-freeze-'))
  const file = path.join(root, 'catalogue', 'legacy-ids', 'collection-datasheets.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // A map that lost one datasheet of the book and still files one the tree no longer lists.
  const map = { format: 'praetorium.collection-datasheets.v1', books: { ...frozen, [book]: [...kept, 'retired-datasheet'] } }
  fs.writeFileSync(file, JSON.stringify(map))
  const argv = process.argv
  vi.spyOn(process, 'cwd').mockReturnValue(root)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  process.argv = [argv[0]!, 'scripts/freezeCollectionDatasheets.ts', directory]
  try {
    await import('./freezeCollectionDatasheets')
  } finally {
    process.argv = argv
    vi.restoreAllMocks()
  }
  const refrozen = collectionDatasheetsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).books
  fs.rmSync(root, { recursive: true, force: true })

  expect(refrozen[book]).toEqual([...kept, 'retired-datasheet', lacking])
})
