import { expect, it } from 'vitest'
import rawSources from '../../catalogue/sources.json' with { type: 'json' }
import { catalogueSources, catalogueSourcesSchema, disabledCatalogueSources, publishedSourcesSchema, revisionsOf } from './catalogueSources'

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

// Snapshots published before VS Data drew the battlefields still name Battlemaster; they must read as history.
it('reads the Battlemaster pin of an older snapshot as history', () => {
  const battlemaster = {
    baseUrl: 'https://battlemaster.online',
    owner: 'superwutz',
    missionPack: 'chapter-approved-2026',
    combatPatrolPack: 'combat-patrol',
    license: null,
    attribution: 'Terrain geometry provided by Battlemaster',
    revision: 'a'.repeat(64),
  }
  expect(publishedSourcesSchema.parse({ ...catalogueSources, battlemaster }).battlemaster).toEqual(battlemaster)
  expect(() => publishedSourcesSchema.parse({ ...catalogueSources, battlemaster: { ...battlemaster, revision: 'latest' } })).toThrow(
    'expected a SHA-256 catalogue hash',
  )
  expect(revisionsOf({ battlemaster: 'a'.repeat(64) }, true)).toEqual({ battlemaster: 'a'.repeat(64) })
})

// A server that disabled Battlemaster before it was retired still starts with that setting.
it('still reads a disabled source that has since been retired', () => {
  expect(disabledCatalogueSources('battlemaster, icons')).toEqual(new Set(['battlemaster', 'icons']))
})
