import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { centrifugoEnvironment, centrifugoImage, centrifugoPort } from '../realtime.ts'
import { valkeyArguments, valkeyImage, valkeyPort } from '../valkey.ts'
import { servedImages } from './imageMirror.ts'

// Docker Hub throttles anonymous pulls from shared CI runners, so the stack pulls the same digests from mirrors without
// that limit. Dokploy keeps the Docker Hub references in realtime.ts and valkey.ts; Centrifugo has no copy on public ECR.
// CI's `SERVICE_IMAGES` swaps in GHCR copies of the same digests, made by scripts/mirrorImages.ts.
export const serviceImages = {
  postgres: 'public.ecr.aws/docker/library/postgres:19.0-alpine@sha256:cac45fb483caee3668946088a1c0532db89d5285c28dbfeac889b4068296e06f',
  centrifugo: `mirror.gcr.io/${centrifugoImage}`,
  valkey: `public.ecr.aws/${valkeyImage}`,
}
const execute = promisify(execFile)

/** Labels every container and volume a stack starts, so teardown finds them by the directory that owns them. */
const STACK_LABEL = 'gg.praetorium.stack'

export type LocalServices = {
  /** Container name prefix; each service appends its own suffix. */
  name: string
  /** The worktree or test-stack directory that owns the containers. */
  owner: string
  /** A named volume that keeps Postgres data across restarts; without one the data lives in memory and dies with the container. */
  volume?: string
  /** Whether the data directory is new, so a volume left by an earlier one with the same path must go. */
  fresh?: boolean
  postgresPort: number
  centrifugoPort: number
  valkeyPort: number
  databasePassword: string
  realtimeSecret: string
  /** Browser origins Centrifugo accepts WebSockets from; it compares them exactly. */
  origins: string[]
}

const docker = (args: string[], signal?: AbortSignal) => execute('docker', args, { signal, maxBuffer: 4_000_000 })

const containers = (services: Pick<LocalServices, 'name'>) =>
  [`${services.name}-postgres`, `${services.name}-centrifugo`, `${services.name}-valkey`] as const

/** The variables the application reads to reach the stack's services. */
export function servicesEnvironment(services: LocalServices) {
  return {
    DATABASE_URL: `postgres://postgres:${services.databasePassword}@127.0.0.1:${services.postgresPort}/praetorium`,
    REALTIME_SECRET: services.realtimeSecret,
    REALTIME_API_URL: `http://127.0.0.1:${services.centrifugoPort}/api`,
    CENTRIFUGO_ORIGIN: `http://127.0.0.1:${services.centrifugoPort}`,
    VALKEY_URL: `redis://127.0.0.1:${services.valkeyPort}`,
  }
}

async function waitUntil(check: () => Promise<boolean>, what: string, signal: AbortSignal) {
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    if (await check().catch(() => false)) return
    await delay(250, undefined, { signal })
  }
  throw new Error(`${what} did not become ready`)
}

/**
 * Starts Postgres, Centrifugo and Valkey in Docker on loopback ports and waits until each answers, returning their container
 * names. A failed start stops whatever it started.
 */
export async function startServices(services: LocalServices, signal: AbortSignal) {
  try {
    await docker(['version', '--format', '{{.Server.Version}}'], signal)
  } catch (error) {
    throw new Error('Docker must be running to start the local Postgres, Centrifugo and Valkey', { cause: error })
  }
  await stopServices(services)
  if (services.volume && services.fresh) await docker(['volume', 'rm', '--force', services.volume], signal)
  try {
    await runServices(services, signal)
  } catch (error) {
    await stopServices(services)
    throw error
  }
  return containers(services)
}

async function runServices(services: LocalServices, signal: AbortSignal) {
  const [postgres, centrifugo, valkey] = containers(services)
  const images = servedImages(serviceImages, process.env.SERVICE_IMAGES)
  const label = ['--label', `${STACK_LABEL}=${services.owner}`]
  if (services.volume) await docker(['volume', 'create', ...label, services.volume], signal)
  await docker(
    [
      'run',
      '--detach',
      '--name',
      postgres,
      ...label,
      '--publish',
      `127.0.0.1:${services.postgresPort}:5432`,
      '--env',
      `POSTGRES_PASSWORD=${services.databasePassword}`,
      '--env',
      'POSTGRES_DB=praetorium',
      ...(services.volume ? ['--volume', `${services.volume}:/var/lib/postgresql`] : ['--tmpfs', '/var/lib/postgresql']),
      images.postgres,
    ],
    signal,
  )
  await docker(
    [
      'run',
      '--detach',
      '--name',
      centrifugo,
      ...label,
      '--publish',
      `127.0.0.1:${services.centrifugoPort}:${centrifugoPort}`,
      ...Object.entries(centrifugoEnvironment(services.realtimeSecret, services.origins.join(' '))).flatMap(([name, value]) => [
        '--env',
        `${name}=${value}`,
      ]),
      images.centrifugo,
      'centrifugo',
    ],
    signal,
  )
  await docker(
    [
      'run',
      '--detach',
      '--name',
      valkey,
      ...label,
      '--publish',
      `127.0.0.1:${services.valkeyPort}:${valkeyPort}`,
      images.valkey,
      ...valkeyArguments(),
    ],
    signal,
  )
  // Over TCP, so the entrypoint's first, socket-only server during initialisation does not count as ready.
  await waitUntil(
    async () => {
      await docker(['exec', postgres, 'pg_isready', '--host=127.0.0.1', '--username=postgres', '--dbname=praetorium'])
      return true
    },
    'Postgres',
    signal,
  )
  await waitUntil(
    async () => (await fetch(`http://127.0.0.1:${services.centrifugoPort}/health`, { signal: AbortSignal.timeout(1_000) })).ok,
    'Centrifugo',
    signal,
  )
  await waitUntil(async () => (await docker(['exec', valkey, 'valkey-cli', 'ping'])).stdout.trim() === 'PONG', 'Valkey', signal)
}

/** Writes the stack's database to `file`, without the signing keys, which only the secret that made them can read. */
export async function dumpDatabase(services: Pick<LocalServices, 'name'>, file: string) {
  const [postgres] = containers(services)
  const dump = spawn(
    'docker',
    ['exec', postgres, 'pg_dump', '--username=postgres', '--dbname=praetorium', '--format=custom', '--exclude-table-data=jwks'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const [[status]] = await Promise.all([once(dump, 'exit'), pipeline(dump.stdout, createWriteStream(file))])
  if (status !== 0) throw new Error(`pg_dump exited with status ${status}`)
}

/** Restores a `dumpDatabase` file into the stack's empty database, whole or not at all. */
export async function restoreDatabase(services: Pick<LocalServices, 'name'>, file: string) {
  const [postgres] = containers(services)
  const restore = spawn(
    'docker',
    [
      'exec',
      '--interactive',
      postgres,
      'pg_restore',
      '--username=postgres',
      '--dbname=praetorium',
      '--single-transaction',
      '--exit-on-error',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const [[status]] = await Promise.all([once(restore, 'exit'), pipeline(createReadStream(file), restore.stdin)])
  if (status !== 0) throw new Error(`pg_restore exited with status ${status}`)
}

/** Stops and removes the stack's containers; a named volume keeps the database for the next start. */
export async function stopServices(services: Pick<LocalServices, 'name'>) {
  const { stdout } = await docker(['ps', '--all', '--quiet', ...containers(services).flatMap((name) => ['--filter', `name=^${name}$`])])
  const ids = stdout.trim().split('\n').filter(Boolean)
  if (ids.length === 0) return
  // Postgres shuts down cleanly on the image's SIGINT stop signal, so the next start skips crash recovery.
  await docker(['stop', '--time', '30', ...ids])
  await docker(['rm', '--force', '--volumes', ...ids])
}

/** Removes every container and volume whose owning directory `owned` accepts. */
export async function removeServices(owned: (owner: string) => boolean) {
  const list = async (args: string[], field: string) =>
    (await docker([...args, '--filter', `label=${STACK_LABEL}`, '--format', `{{${field}}}\t{{.Label "${STACK_LABEL}"}}`])).stdout
      .split('\n')
      .map((line) => line.split('\t'))
      .filter(([id, owner]) => id && owner && owned(owner))
      .map(([id]) => id!)
  const ids = await list(['ps', '--all'], '.ID')
  if (ids.length) await docker(['rm', '--force', '--volumes', ...ids])
  const volumes = await list(['volume', 'ls'], '.Name')
  if (volumes.length) await docker(['volume', 'rm', '--force', ...volumes])
}
