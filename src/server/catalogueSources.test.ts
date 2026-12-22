import { expect, it } from 'vitest'
import rawSources from '../../catalogue/sources.json' with { type: 'json' }
import { catalogueSources, catalogueSourcesSchema } from './catalogueSources'

it('rejects a branch name where an immutable source revision is required', () => {
  expect(() => catalogueSourcesSchema.parse({ ...catalogueSources, icons: { ...catalogueSources.icons, revision: 'main' } })).toThrow(
    'expected a full Git commit SHA',
  )
})

// A rollback re-pins `definitions` with the last revision before the cut; nothing else may.
it('pins no BSData tree, which the catalogue no longer reads', () => {
  expect(rawSources).not.toHaveProperty('definitions')
})

it('rejects a source path outside its repository', () => {
  expect(() => catalogueSourcesSchema.parse({ ...catalogueSources, icons: { ...catalogueSources.icons, path: '../src/svgs' } })).toThrow(
    'expected a relative source path',
  )
})

it('rejects an empty icon selection', () => {
  expect(() => catalogueSourcesSchema.parse({ ...catalogueSources, icons: { ...catalogueSources.icons, icons: {} } })).toThrow(
    'icon selection is empty',
  )
})

it('rejects an icon name outside the selected icon directory', () => {
  expect(() =>
    catalogueSourcesSchema.parse({ ...catalogueSources, icons: { ...catalogueSources.icons, icons: { '../outside': 'test.svg' } } }),
  ).toThrow()
})

it('rejects an unverified terrain catalogue revision', () => {
  expect(() =>
    catalogueSourcesSchema.parse({ ...catalogueSources, battlemaster: { ...catalogueSources.battlemaster, revision: 'latest' } }),
  ).toThrow('expected a SHA-256 catalogue hash')
})
