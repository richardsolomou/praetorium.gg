import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { open, readFile, realpath, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  assertPreviewOverrides,
  assertSavedDevData,
  inspectLocalDevPreview,
  localControlPort,
  localDevPreviewFile,
  readLocalDevPreview,
  type LocalDevPreview,
} from './localDevPreview.ts'
import { CATALOGUE_STATES, preparedCatalogue } from './lib/cataloguePin.ts'

const worktree = await realpath(process.cwd())
const recordFile = localDevPreviewFile(worktree)
const logFile = path.join(worktree, 'data-dev/dev.log')
const saved = readLocalDevPreview(recordFile)
if (saved && saved.worktree !== worktree) throw new Error('Preview record belongs to another worktree')
const command = process.argv[2] ?? 'start'
if (!['start', 'status', 'stop', 'restart'].includes(command)) throw new Error('Usage: pnpm dev [start|status|stop|restart]')
const environment: NodeJS.ProcessEnv = { ...process.env, LOCAL_TEST_MODE: 'false' }
for (const name of ['LOCAL_DATA_DIR', 'CATALOGUE_DIR']) if (environment[name]) environment[name] = path.resolve(environment[name])
const controlPort = saved?.controlPort ?? Number(environment.LOCAL_CONTROL_PORT ?? localControlPort(worktree))
let launched: ReturnType<typeof spawn> | undefined
let failedSince = 0
let observedOwner = false
let existing = await inspectLocalDevPreview(worktree, controlPort, saved?.token)

async function stop(preview: LocalDevPreview) {
  const response = await fetch(`http://127.0.0.1:${preview.controlPort}/stop`, {
    method: 'POST',
    headers: { authorization: `Bearer ${preview.token}` },
    signal: AbortSignal.timeout(2_000),
  })
  if (!response.ok) throw new Error('Development runner refused to stop')
  // Its processes get 10 seconds to end, then its containers 30.
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (!(await inspectLocalDevPreview(worktree, preview.controlPort, preview.token))) return
    await delay(250)
  }
  throw new Error(`Development runner is still shutting down after a minute. Read ${logFile}`)
}

/**
 * A checkout can change the lockfile under a running preview, whose dependency scan then fails and leaves pages loading forever.
 * pnpm's own copy can't show that: pnpm installs a changed lockfile before it runs any script, this one included.
 *
 * @returns whether the lockfile differs from the one the last start recorded, and that record, to write once no older stack runs
 */
async function installPackages() {
  const record = path.join(worktree, 'node_modules/.praetorium-lockfile')
  const lockfile = hash('sha256', await readFile(path.join(worktree, 'pnpm-lock.yaml')))
  const before = await readFile(record, 'utf8').catch(() => undefined)
  const remember = () => writeFile(record, lockfile)
  if (before === lockfile) return { reinstalled: false, remember }
  console.log(before ? 'The lockfile changed; installing packages' : 'Installing packages')
  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: worktree, stdio: 'inherit' })
  return { reinstalled: before !== undefined, remember }
}

async function print(preview: LocalDevPreview) {
  console.log(`${preview.ready ? 'Ready' : 'Starting'}: http://127.0.0.1:${preview.appPort} (Vite, PID ${preview.pid})`)
  console.log(`Data: ${preview.dataDir}\nLog: ${logFile}`)
  console.log(`Catalogue: ${preview.catalogueDir} (${CATALOGUE_STATES[await preparedCatalogue(worktree, preview.catalogueDir).state()]})`)
}

function prepareCatalogue(directory: string) {
  execFileSync(process.execPath, ['--import', 'tsx', path.join(worktree, 'scripts/syncCatalogue.ts'), '--prepare'], {
    cwd: worktree,
    env: { ...environment, CATALOGUE_DIR: directory },
    stdio: 'inherit',
  })
}

/** Old data keeps serving when it can't be replaced; `print` then says it is old. */
async function prepareCurrentCatalogue(directory: string) {
  if (!existsSync(directory)) prepareCatalogue(directory)
  else if ((await preparedCatalogue(worktree, directory).state()) === 'outdated') {
    console.log('The checkout has other catalogue pins or readers than this data; preparing it again')
    try {
      prepareCatalogue(directory)
    } catch (error) {
      console.error(`Could not prepare the catalogue: ${(error as Error).message}`)
    }
  }
}

/**
 * Agents and SSH sessions run in a systemd scope whose processes end with it, detached ones too, so where systemd runs, the
 * stack gets a scope of its own.
 */
function ownScope(): string[] {
  if (process.platform !== 'linux') return []
  const options = ['--user', '--scope', '--quiet', '--collect']
  const works = spawnSync('systemd-run', [...options, 'true'], { stdio: 'ignore', timeout: 5_000 }).status === 0
  return works ? ['systemd-run', ...options] : []
}

if (command === 'status') {
  if (existing) await print(existing)
  else console.log('No development server is running for this worktree')
} else if (command === 'stop') {
  if (existing) await stop(existing)
  console.log('Development server stopped for this worktree')
} else {
  const { reinstalled, remember } = await installPackages()
  if ((command === 'restart' || reinstalled) && existing) {
    assertSavedDevData(existing, {
      dataDir: environment.LOCAL_DATA_DIR ?? existing.dataDir,
      appPort: Number(environment.LOCAL_APP_PORT ?? existing.appPort),
      publicUrl:
        environment.LOCAL_PUBLIC_URL ??
        (environment.LOCAL_APP_PORT ? `http://127.0.0.1:${environment.LOCAL_APP_PORT}` : existing.publicUrl),
    })
    await stop(existing)
    existing = undefined
  }
  await remember()
  if (existing) assertPreviewOverrides(existing, environment)
  else {
    const catalogueDirectory = environment.CATALOGUE_DIR ?? saved?.catalogueDir ?? path.join(worktree, 'catalogue-data')
    await prepareCurrentCatalogue(catalogueDirectory)
    await mkdir(path.dirname(logFile), { recursive: true })
    const log = await open(logFile, 'a', 0o600)
    try {
      const scope = ownScope()
      const runner = ['--import', 'tsx', path.join(worktree, 'scripts/localDev.ts')]
      const child = spawn(scope[0] ?? process.execPath, scope.length ? [...scope.slice(1), process.execPath, ...runner] : runner, {
        cwd: worktree,
        env: environment,
        detached: true,
        stdio: ['ignore', log.fd, log.fd],
      })
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })
      launched = child
      child.unref()
    } finally {
      await log.close()
    }
  }
  const desiredControlPort = command === 'restart' ? Number(environment.LOCAL_CONTROL_PORT ?? controlPort) : controlPort
  for (let attempt = 0; attempt < 600; attempt++) {
    const preview = await inspectLocalDevPreview(worktree, desiredControlPort)
    if (preview) {
      observedOwner = true
      failedSince = 0
      assertPreviewOverrides(preview, environment)
      if (preview.ready) {
        await print(preview)
        process.exit(0)
      }
    }
    if (!preview && (observedOwner || (launched && (launched.exitCode !== null || launched.signalCode !== null)))) {
      failedSince ||= Date.now()
      if (Date.now() - failedSince > 3_000) throw new Error(`Development runner exited. Read ${logFile}`)
    }
    await delay(500)
  }
  throw new Error(`Development server did not become ready. Read ${logFile}; the owner is left running for inspection.`)
}
