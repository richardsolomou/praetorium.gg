/**
 * The package's `build` script. Nitro empties the server directory partway through, so the bundles and the catalogue runtime
 * that go beside its own are made in a directory of their own meanwhile and copied in after it.
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const vite = 'node_modules/vite/bin/vite.js'
const output = path.resolve(process.env.LOCAL_BUILD_DIR ?? '.output')
const beside = await mkdtemp(path.join(os.tmpdir(), 'praetorium-build-'))
const failed = new AbortController()

async function run(args: string[], environment: NodeJS.ProcessEnv = process.env) {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: environment, signal: failed.signal })
  const [status, signal] = (await once(child, 'exit')) as [number | null, NodeJS.Signals | null]
  if (status !== 0) throw new Error(`node ${args.join(' ')} ended with ${signal ?? `status ${status}`}`)
}

async function buildBeside() {
  const environment = { ...process.env, LOCAL_BUILD_DIR: beside }
  await run([vite, 'build', '--config', 'vite.seed.config.ts'], environment)
  // Reads the compiler key the seed build records.
  await run(['--import', 'tsx', 'scripts/compileCatalogueRuntime.ts'], environment)
}

const builds = [run([vite, 'build']), buildBeside()]
try {
  await Promise.all(builds)
  await cp(path.join(beside, 'server'), path.join(output, 'server'), { recursive: true })
} catch (error) {
  failed.abort()
  await Promise.allSettled(builds)
  console.error(error)
  process.exitCode = 1
} finally {
  await rm(beside, { recursive: true, force: true })
}
