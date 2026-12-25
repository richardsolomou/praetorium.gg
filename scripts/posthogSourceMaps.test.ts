import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { postHogSourceMaps } from './posthogSourceMaps'

const credentials = { HOG_PERSONAL_API_KEY: 'phx_test', HOG_PROJECT_ID: '1' }
let directory: string
let hog: string

// A stand-in for `hog` that records its arguments, the credentials it reads from the environment, and the paths on stdin.
beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'posthog-source-maps-'))
  hog = path.join(directory, 'hog')
  const log = path.join(directory, 'cli.log')
  await writeFile(
    hog,
    `#!/bin/sh\n[ "$1" = --version ] && { echo hog; exit 0; }\necho "$@" >> "${log}"\necho "key=$HOG_PERSONAL_API_KEY project=$HOG_PROJECT_ID" >> "${log}"\ncat >> "${log}"\n`,
  )
  await chmod(hog, 0o755)
})
afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('postHogSourceMaps', () => {
  it.each([
    ['a local build that has credentials', credentials],
    ['CI without credentials', { CI: 'true' }],
    ['CI when uploads are turned off', { ...credentials, CI: 'true', POSTHOG_UPLOAD_SOURCEMAPS: 'false' }],
  ])('skips %s', (_, environment) => {
    expect(postHogSourceMaps(environment)).toBeUndefined()
  })

  it.each([
    ['CI with credentials', { ...credentials, CI: 'true' }],
    ['anywhere when uploads are turned on', { ...credentials, POSTHOG_UPLOAD_SOURCEMAPS: 'true' }],
  ])('uploads from %s', (_, environment) => {
    expect(postHogSourceMaps(environment)).toBeDefined()
  })

  it('fails a build that must upload without credentials', () => {
    expect(() => postHogSourceMaps({ POSTHOG_UPLOAD_SOURCEMAPS: 'true' })).toThrow(
      'Uploading source maps needs HOG_PERSONAL_API_KEY and HOG_PROJECT_ID',
    )
  })
})

describe('an uploading build', () => {
  async function uploadingBuild() {
    await writeFile(path.join(directory, 'entry.js'), 'export const answer = () => 42\n')
    const client = postHogSourceMaps({ ...credentials, CI: 'true', GITHUB_SHA: 'test-revision' }, hog)!
    await build({
      root: directory,
      configFile: false,
      logLevel: 'silent',
      plugins: [client],
      build: {
        outDir: path.join(directory, 'dist'),
        lib: { entry: path.join(directory, 'entry.js'), formats: ['es'], fileName: () => 'entry.js' },
      },
    })
    return { dist: path.join(directory, 'dist'), log: await readFile(path.join(directory, 'cli.log'), 'utf8') }
  }

  it('uploads the built chunk as a symbol set of the release', async () => {
    const { dist, log } = await uploadingBuild()
    expect(log.split('\n')).toEqual([
      'error-tracking upload - --kind js --release-name praetorium-web --release-version test-revision --release-mode symbol-set',
      'key=phx_test project=1',
      path.join(dist, 'entry.js'),
      '',
    ])
  })

  // The image build relies on this to stop publication: it runs no upload of its own after the build.
  it('fails the build when the upload fails', async () => {
    await writeFile(hog, '#!/bin/sh\n[ "$1" = --version ] && { echo hog; exit 0; }\ncat > /dev/null\nexit 7\n')
    await expect(uploadingBuild()).rejects.toThrow('Command failed with code 7')
  })

  it('leaves no source map, nor a reference to one, in the output', async () => {
    const { dist } = await uploadingBuild()
    expect((await readdir(dist)).filter((file) => file.endsWith('.map'))).toEqual([])
    expect(await readFile(path.join(dist, 'entry.js'), 'utf8')).not.toContain('sourceMappingURL')
  })
})
