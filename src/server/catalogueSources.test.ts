import { expect, it } from 'vitest'
import rawSources from '../../catalogue/sources.json' with { type: 'json' }
import { catalogueSources, catalogueSourcesSchema, disabledCatalogueSources, publishedSourcesSchema, revisionsOf } from './catalogueSources'

it.each([
  ['a branch name where an immutable source revision is required', { revision: 'main' }, 'expected a full Git commit SHA'],
  ['a source path outside its repository', { path: '../src/svgs' }, 'expected a relative source path'],
  ['an empty icon selection', { icons: {} }, 'icon selection is empty'],
  ['an icon name outside the selected icon directory', { icons: { '../outside': 'test.svg' } }, undefined],
])('rejects %s', (_case, icons, message) => {
  expect(() => catalogueSourcesSchema.parse({ ...catalogueSources, icons: { ...catalogueSources.icons, ...icons } })).toThrow(message)
})

// A rollback re-pins `definitions` with the last revision before the cut; nothing else may.
it('pins no BSData tree, which the catalogue no longer reads', () => {
  expect(rawSources).not.toHaveProperty('definitions')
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
