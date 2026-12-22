import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { catalogueSources } from './catalogueSources'
import type { CatalogueComposition } from './catalogueComposition'
import { publishedTexts, sourceTexts, textFileId, textSourcePaths, upstreamUrl } from './sourceTexts'
import { resolvedText, textTokensIn } from '../core/sourceText'

// The BSData pin a snapshot from before the VS-only cut records, which these tests read as history.
const definitions = { repository: 'owner/definitions', branch: 'main', revision: 'd'.repeat(40), license: null }
const base = { ...catalogueSources, definitions }
const fork = { repository: 'owner/fork', branch: 'codex', revision: 'f'.repeat(40), license: null }
const composition = {
  format: 'praetorium.catalogue-composition.v1',
  baseSources: base,
  overlays: [{ source: 'definitions', ...fork, files: ['Custodes.json'] }],
  editions: [
    {
      edition: { id: 'codex', name: 'Codex', status: 'released', default: false, catalogueIds: ['a'], releases: [] },
      sources: { definitions: { ...fork, revision: 'e'.repeat(40) } },
      overlays: [],
    },
    {
      edition: { id: 'dataslate', name: 'Dataslate', status: 'released', default: false, catalogueIds: ['c'], releases: [] },
      sources: {},
      overlays: [],
    },
    {
      edition: { id: 'retained', name: 'Retained', status: 'retired', default: false, catalogueIds: ['b'], releases: [] },
      snapshot: { format: 'praetorium.catalogue-pointer.v1', id: '1'.repeat(64), archiveSha256: '2'.repeat(64) },
      sources: {},
      overlays: [],
    },
  ],
} as unknown as CatalogueComposition

const raw = (repository: string, revision: string, file: string) => `https://raw.githubusercontent.com/${repository}/${revision}/${file}`

describe('where a snapshot file lives upstream', () => {
  it('reads a root file from the root source', () => {
    expect(upstreamUrl('definitions/Necrons.json', composition)).toBe(raw('owner/definitions', 'd'.repeat(40), 'Necrons.json'))
  })

  it('reads an overlaid file from the overlay', () => {
    expect(upstreamUrl('definitions/Custodes.json', composition)).toBe(raw('owner/fork', 'f'.repeat(40), 'Custodes.json'))
  })

  it('reads an edition file from the source that edition replaces', () => {
    expect(upstreamUrl('editions/codex/definitions/Necrons.json', composition)).toBe(raw('owner/fork', 'e'.repeat(40), 'Necrons.json'))
  })

  it('reads an edition file it does not replace from the root', () => {
    expect(upstreamUrl('editions/dataslate/definitions/Custodes.json', composition)).toBe(
      raw('owner/fork', 'f'.repeat(40), 'Custodes.json'),
    )
  })

  it('finds no upstream for an edition kept whole from an older snapshot', () => {
    expect(upstreamUrl('editions/retained/definitions/Necrons.json', composition)).toBeNull()
  })

  // A retained snapshot that kept no composition named only its BSData commit, and no package carries that tree now.
  it('finds no upstream for an edition kept whole from a snapshot that recorded no composition', () => {
    expect(upstreamUrl('editions/retained/definitions/Necrons.json', composition, () => ({ composition: null }))).toBeNull()
  })

  it('finds no upstream for a file outside the text sources', () => {
    expect(upstreamUrl('battlemaster/layouts.json', composition)).toBeNull()
  })
})

describe('the tokens a parser publishes', () => {
  const upstream = raw('owner/definitions', 'd'.repeat(40), 'Necrons.json')
  const texts = sourceTexts(upstream)
  const token = texts('Re-roll a Hit roll of 1.', 'prose')

  it('carries no words of the source', () => {
    expect(token).not.toContain('Hit roll')
  })

  it('names the file it came from', () => {
    expect(textTokensIn(token)[0]?.file).toBe(textFileId(upstream))
  })

  it('names the hash of the exact source string', () => {
    expect(textTokensIn(token)[0]?.hash).toBe(createHash('sha256').update('Re-roll a Hit roll of 1.').digest('hex').slice(0, 16))
  })

  it('resolves to the string a lookup finds for its hash', () => {
    expect(
      resolvedText(
        `**Effect:** ${token}`,
        () => 'Re-roll a Hit roll of 1.',
        () => '',
      ),
    ).toBe('**Effect:** Re-roll a Hit roll of 1.')
  })
})

describe('the files a reader can load', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-text-files-'))
  for (const file of ['definitions/Necrons.json', 'editions/codex/definitions/Necrons.json', 'battlemaster/layouts.json']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), '{}')
  }
  const files = Object.fromEntries(textSourcePaths(root, composition).map(({ url, source }) => [textFileId(url), { url, source }]))

  it('lists a root file at its upstream address', () => {
    const url = raw('owner/definitions', 'd'.repeat(40), 'Necrons.json')
    expect(files[textFileId(url)]).toEqual({ url, source: 'bsdata' })
  })

  it('lists a rules version’s own file', () => {
    const url = raw('owner/fork', 'e'.repeat(40), 'Necrons.json')
    expect(files[textFileId(url)]).toEqual({ url, source: 'bsdata' })
  })

  it('lists nothing outside the text sources', () => {
    expect(Object.keys(files)).toHaveLength(2)
  })
})

describe('the tokens a snapshot file publishes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-published-texts-'))
  fs.writeFileSync(
    path.join(root, 'composition.json'),
    JSON.stringify({
      format: 'praetorium.catalogue-composition.v1',
      baseSources: base,
      overlays: [],
      editions: [
        {
          edition: {
            id: 'codex',
            name: 'Codex',
            status: 'released',
            default: false,
            catalogueIds: ['a'],
            releases: [{ at: 1, status: 'released' }],
          },
          sources: {},
          overlays: [],
        },
      ],
    }),
  )
  const token = (file: string) => publishedTexts(path.join(root, file))('Re-roll a Hit roll of 1.', 'prose')

  it('is the same for a rules version’s unchanged copy of a file, so the copies share one text', () => {
    expect(token('editions/codex/definitions/Necrons.json')).toBe(token('definitions/Necrons.json'))
  })

  it('names the file by its upstream address', () => {
    expect(textTokensIn(token('definitions/Necrons.json'))[0]?.file).toBe(
      textFileId(raw(definitions.repository, definitions.revision, 'Necrons.json')),
    )
  })
})
