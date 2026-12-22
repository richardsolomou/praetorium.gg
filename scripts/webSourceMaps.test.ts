import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { build, type Plugin } from 'vite'
import { postHogSourceMaps } from './posthogSourceMaps'
import applicationConfig from '../vite.config'

const dockerfile = readFileSync(new URL('../Dockerfile.node', import.meta.url), 'utf8')
const uploadCommand = dockerfile
  .split('--mount=type=secret,id=posthog_api_key,env=HOG_PERSONAL_API_KEY \\\n')[1]!
  .split('\n# Resolve sharp')[0]!
  .replaceAll('\\\n', ' ')
const directories: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

// The fake `pnpm build` fails, as a build whose upload dropped its connection does, until its last failing attempt.
function imageBuild(environment: Record<string, string>, buildAttemptsToFail = 99) {
  const directory = mkdtempSync(path.join(tmpdir(), 'praetorium-source-maps-test-'))
  directories.push(directory)
  mkdirSync(path.join(directory, '.output/public/assets'), { recursive: true })
  const map = path.join(directory, '.output/public/assets/app.js.map')
  writeFileSync(map, '{}')
  writeFileSync(
    path.join(directory, 'pnpm'),
    `#!/bin/sh\necho "$@" >> calls\n[ "$(wc -l < calls)" -gt ${buildAttemptsToFail} ] && exit 0\nexit 37\n`,
    { mode: 0o755 },
  )
  writeFileSync(path.join(directory, 'sleep'), '#!/bin/sh\n', { mode: 0o755 })
  const result = spawnSync('sh', ['-c', uploadCommand], {
    cwd: directory,
    env: { PATH: `${directory}:${process.env.PATH}`, ...environment },
    encoding: 'utf8',
  })
  const calls = existsSync(path.join(directory, 'calls')) ? readFileSync(path.join(directory, 'calls'), 'utf8') : ''
  return { result, map, calls: calls.split('\n').filter(Boolean) }
}

const uploadEnvironment = {
  POSTHOG_UPLOAD_SOURCEMAPS: 'true',
  HOG_PERSONAL_API_KEY: 'test-personal-key',
  HOG_HOST: 'https://us.posthog.com',
  HOG_PROJECT_ID: '548119',
  GITHUB_SHA: 'test-revision',
}

test('instruments the client environment alone, leaving inlined workers untouched', () => {
  for (const [name, value] of Object.entries(uploadEnvironment)) vi.stubEnv(name, value)
  const config = applicationConfig({ command: 'build', mode: 'production' })
  const client = ((config.plugins ?? []) as unknown[])
    .flat(Infinity)
    .find((plugin) => (plugin as Plugin)?.name === 'posthog-rollup-plugin') as Plugin
  if (typeof client?.applyToEnvironment !== 'function') throw new Error('Missing managed client instrumentation')
  expect({
    client: Reflect.apply(client.applyToEnvironment, undefined, [{ name: 'client' }]),
    server: Reflect.apply(client.applyToEnvironment, undefined, [{ name: 'ssr' }]),
    workers: config.worker?.plugins,
  }).toEqual({ client: true, server: false, workers: undefined })
})

test.each(['HOG_PERSONAL_API_KEY', 'HOG_HOST', 'HOG_PROJECT_ID', 'GITHUB_SHA'])(
  'stops an upload-enabled image build when %s is missing',
  (variable) => {
    const { result } = imageBuild({ ...uploadEnvironment, [variable]: '' })

    expect({ failed: result.status !== 0, error: result.stderr }).toEqual({
      failed: true,
      error: expect.stringContaining(`${variable}:`),
    })
  },
)

test('stops publication when the uploading build keeps failing, before source-map cleanup', () => {
  const { result, map, calls } = imageBuild(uploadEnvironment)

  expect({ status: result.status, mapRetained: existsSync(map), calls }).toEqual({
    status: 37,
    mapRetained: true,
    calls: ['build', 'build', 'build'],
  })
})

test('publishes when the uploading build succeeds after a dropped connection', () => {
  const { result, map, calls } = imageBuild(uploadEnvironment, 1)

  expect({ status: result.status, mapRetained: existsSync(map), calls }).toEqual({
    status: 0,
    mapRetained: false,
    calls: ['build', 'build'],
  })
})

test('removes served source maps from preview images without upload credentials', () => {
  const { result, map, calls } = imageBuild({ POSTHOG_UPLOAD_SOURCEMAPS: 'false' }, 0)

  expect({ status: result.status, mapRetained: existsSync(map), calls }).toEqual({
    status: 0,
    mapRetained: false,
    calls: ['build'],
  })
})

test('keeps content-hashed chunk URLs when only their injected PostHog IDs change', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'praetorium-source-maps-hash-'))
  directories.push(directory)
  const entry = path.join(directory, 'entry.js')
  writeFileSync(entry, 'export const fail = () => { throw new Error("verification") }')
  const bundle = async () => {
    const output = await build({
      configFile: false,
      logLevel: 'silent',
      plugins: [postHogSourceMaps(uploadEnvironment)],
      build: {
        write: false,
        minify: true,
        lib: { entry, formats: ['es'] },
        rolldownOptions: { output: { entryFileNames: '[name]-[hash].js' } },
      },
    })
    const result = Array.isArray(output) ? output[0]! : output
    if (!('output' in result)) throw new Error('Missing bundle output')
    const chunk = result.output.find((item) => item.type === 'chunk')!
    if (chunk.type !== 'chunk') throw new Error('Missing JavaScript chunk')
    return chunk
  }
  const first = await bundle()
  const second = await bundle()

  const chunkId = (code: string) => /\/\/# chunkId=(\S+)/.exec(code)?.[1]
  expect({
    sameUrl: first.fileName === second.fileName,
    differentIds: chunkId(first.code) !== chunkId(second.code),
    registeredIds: [first, second].map((chunk) => chunk.code.includes(`_posthogChunkIds[n]="${chunkId(chunk.code)}"`)),
  }).toEqual({ sameUrl: true, differentIds: true, registeredIds: [true, true] })
})
