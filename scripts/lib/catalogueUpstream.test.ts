import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { catalogueSources } from '../../src/server/catalogueSources'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { resolveCatalogueUpstream } from './catalogueUpstream'

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }))

const latest = 'b'.repeat(40)
const composition = () => readCatalogueComposition('catalogue')!
/** The repositories a resolve asked upstream for a branch head. */
const queried = () => vi.mocked(execFileSync).mock.calls.map(([, args]) => (args as string[]).find((arg) => arg.startsWith('https://')))

beforeEach(() => {
  vi.mocked(execFileSync)
    .mockReset()
    .mockImplementation((_command, args) => `${latest}\t${(args as string[]).at(-1)}`)
})
afterEach(() => vi.unstubAllEnvs())

// The BSData tree no longer updates upstream, so a live refresh that followed it would move a pin the catalogue never reads.
it('follows only the icons and the translations, holding the releases at their pins', async () => {
  const next = await resolveCatalogueUpstream(catalogueSources, composition(), undefined, new Set())

  expect({
    queried: queried(),
    icons: next.sources.icons.revision,
    translations: next.sources.translations?.revision,
    summaries: next.sources.summaries,
    composition: next.composition,
    changed: next.changed,
  }).toEqual({
    queried: [
      `https://github.com/${catalogueSources.icons.repository}.git`,
      `https://github.com/${catalogueSources.translations!.repository}.git`,
    ],
    icons: latest,
    translations: latest,
    summaries: catalogueSources.summaries,
    composition: composition(),
    changed: true,
  })
  expect(next.sources).not.toHaveProperty('definitions')
})

it('rejects branch names returned instead of commit identities', async () => {
  vi.mocked(execFileSync).mockReturnValue('main')

  await expect(resolveCatalogueUpstream(catalogueSources, composition(), undefined, new Set())).rejects.toThrow('invalid upstream commit')
})

it('leaves its input manifests unchanged when a later source fails', async () => {
  const before = composition()
  const expected = structuredClone(before)
  vi.mocked(execFileSync).mockImplementation((_command, args) => {
    const ref = (args as string[]).at(-1)
    if ((args as string[]).some((arg) => arg.includes(catalogueSources.translations!.repository)))
      throw new Error('translations unavailable')
    return `${latest}\t${ref}`
  })

  await expect(resolveCatalogueUpstream(catalogueSources, before, undefined, new Set())).rejects.toThrow('translations unavailable')

  expect(before).toEqual(expected)
})

it('keeps a source the build leaves out at its pin without asking upstream', async () => {
  const next = await resolveCatalogueUpstream(catalogueSources, composition(), undefined, new Set(['icons']))

  expect({ queried: queried(), icons: next.sources.icons.revision }).toEqual({
    queried: [`https://github.com/${catalogueSources.translations!.repository}.git`],
    icons: catalogueSources.icons.revision,
  })
})
