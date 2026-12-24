import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const events: string[] = []
vi.mock('./lib/compilerSources', () => ({ compilerFingerprint: async () => 'compiler', catalogueAuthoring: () => 'authoring' }))
vi.mock('./lib/catalogueOutputs', () => ({ prepareCatalogueOutputs: async () => undefined }))
vi.mock('./lib/liveCatalogue', () => ({
  refreshLiveCatalogue: async () => {
    events.push('prepared')
    return true
  },
}))
vi.mock('./lib/liveCatalogueRefresh', () => ({
  liveRevisionId: () => 'id',
  prepareLiveRevision: () => undefined,
  readLiveRevisionSources: () => ({ key: 'sources' }),
}))
vi.mock('../src/server/liveCatalogue', () => ({ liveCatalogueRevision: () => ({ directory: '/live' }) }))
vi.mock('../src/server/catalogueSnapshot', () => ({ catalogueBaseUrl: () => '', fetchPinnedSnapshot: async () => undefined }))
vi.mock('./lib/liveCatalogueArchive', () => ({
  fetchLiveCatalogue: async () => null,
  publishLiveCatalogue: async () => {
    events.push('published')
    return 'published'
  },
}))

const argv = process.argv
beforeEach(() => {
  events.length = 0
  vi.resetModules()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  process.argv = [argv[0]!, path.join(import.meta.dirname, 'prepareLiveCatalogue.ts'), 'production', '--publish']
  for (const name of ['GITHUB_API_URL', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'GH_TOKEN']) vi.stubEnv(name, 'https://api.test')
})
afterEach(() => {
  process.argv = argv
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Runs the script beside a release job that ended as `conclusion`, and returns what happened in order. */
async function runBeside(releaseJob: string, conclusion: string) {
  vi.stubEnv('RELEASE_JOB', releaseJob)
  vi.stubGlobal('fetch', async () => {
    events.push(`release ${conclusion}`)
    return Response.json({ jobs: [{ name: 'release / release', status: 'completed', conclusion }] })
  })
  await import('./prepareLiveCatalogue').catch((error: Error) => events.push(error.message))
  return events
}

it('publishes the live catalogue only once the release beside it has succeeded', async () => {
  expect(await runBeside('release / release', 'success')).toEqual(['prepared', 'release success', 'published'])
})

it('leaves the published catalogue alone when the release fails, since the running version still starts from it', async () => {
  expect(await runBeside('release / release', 'failure')).toEqual([
    'prepared',
    'release failure',
    'Nothing to do without the release: release / release ended as failure',
  ])
})

it('publishes at once for a dispatched deploy, which has no release beside it', async () => {
  expect(await runBeside('', 'success')).toEqual(['prepared', 'published'])
})
