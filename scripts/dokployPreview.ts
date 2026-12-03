import { execFile as execFileCallback } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import {
  DokployClient,
  type DokployApplication,
  dokployPreviewFromEnvironment,
  loadPreviewAppSecrets,
  pullRequestNumber,
} from 'ras-stack/preview/dokploy'
import { CI_OUTPUTS_BASE_URL } from '../src/server/r2Client.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { requiredEnv } from './lib/requiredEnv.ts'
import { waitForWebRevision } from './lib/webReadiness.ts'
import { centrifugoEnvironment, centrifugoImage, centrifugoPort } from './realtime.ts'
import { ensureValkey } from './valkey.ts'

const execFile = promisify(execFileCallback)
// The catalogue bucket's read-only key, so a preview starts from the snapshot CI tested instead of building one from sources.
const snapshotKey = ['SNAPSHOT_R2_ACCOUNT_ID', 'SNAPSHOT_R2_ACCESS_KEY_ID', 'SNAPSHOT_R2_SECRET_ACCESS_KEY']
const allowedSecrets = ['DOKPLOY_STAGING_POSTGRES_ID', 'DOKPLOY_STAGING_VALKEY_ID', ...snapshotKey]

export function previewDatabase(number: string) {
  return `praetorium_pr_${pullRequestNumber(number)}`
}

export function previewImageRevision(image: string, number: string) {
  const match = /:preview-pr-([1-9][0-9]{0,7})-sha-([0-9a-f]{40})@sha256:[0-9a-f]{64}$/.exec(image)
  if (!match || match[1] !== pullRequestNumber(number)) throw new Error('Preview image must pin this PR and revision by digest')
  return match[2]!
}

/**
 * What staging's Postgres runs as its owner to drop a preview's database and role, then, given a password, to create them
 * again. Preview code is unreviewed, so its role owns its own database alone and may not connect to staging's or `postgres`.
 */
export function previewDatabaseStatements(number: string, password?: string) {
  const name = previewDatabase(number)
  const drop = [`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`, `DROP ROLE IF EXISTS ${name}`]
  if (password === undefined) return drop
  if (!/^[0-9a-f]{64}$/.test(password)) throw new Error('Invalid preview database password')
  return [
    ...drop,
    `CREATE ROLE ${name} LOGIN PASSWORD '${password}'`,
    `CREATE DATABASE ${name} OWNER ${name}`,
    `REVOKE ALL ON DATABASE ${name} FROM PUBLIC`,
    `DO $$ BEGIN EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', current_database()); END $$`,
    'REVOKE CONNECT ON DATABASE postgres FROM PUBLIC',
  ]
}

type StagingPostgres = { appName: string; databaseUser: string; databaseName: string }

/**
 * A host script that runs `statements` as the owner of staging's Postgres, inside its own container, since nothing outside
 * hera's network reaches it. Base64 keeps the statements clear of the shell's quoting.
 */
export function stagingDatabaseScript(statements: readonly string[], postgres: StagingPostgres) {
  const { appName, databaseUser, databaseName } = postgres
  for (const value of [appName, databaseUser, databaseName])
    if (!/^[a-z0-9_-]+$/.test(value)) throw new Error('Unexpected staging Postgres name')
  const sql = Buffer.from(statements.map((statement) => `${statement};\n`).join('')).toString('base64')
  return [
    'set -euo pipefail',
    `container=$(docker ps --quiet --filter name=^${appName}\\. | head -n 1)`,
    `printf %s ${sql} | base64 -d | docker exec -i "$container" psql -v ON_ERROR_STOP=1 --no-psqlrc --quiet -U ${databaseUser} -d ${databaseName}`,
  ].join('\n')
}

const stagingPostgres = (client: DokployClient) =>
  client.api<StagingPostgres>('postgres.one', { query: { postgresId: requiredEnv('DOKPLOY_STAGING_POSTGRES_ID') } })

/** Runs `statements` through a one-off Dokploy host schedule, which Dokploy runs and waits for. */
async function runOnStagingDatabase(client: DokployClient, postgres: StagingPostgres, number: string, statements: readonly string[]) {
  const name = `preview database pr-${pullRequestNumber(number)}`
  const schedule = await client.api<{ scheduleId?: string }>('schedule.create', {
    body: {
      name,
      scheduleType: 'dokploy-server',
      command: name,
      script: stagingDatabaseScript(statements, postgres),
      cronExpression: '0 0 1 1 *',
      shellType: 'bash',
      timezone: 'UTC',
      enabled: false,
    },
  })
  if (!schedule?.scheduleId) throw new Error('Dokploy did not create the preview database schedule')
  try {
    const ran = await client.api<{ status?: string }>('schedule.runManually', { body: { scheduleId: schedule.scheduleId } })
    if (ran?.status !== 'done') throw new Error('Staging Postgres refused the preview database change')
  } finally {
    await client.api('schedule.delete', { body: { scheduleId: schedule.scheduleId } })
  }
}

const centrifugoName = (prefix: string, number: string) => `${prefix}-pr-${pullRequestNumber(number)}-centrifugo`
const centrifugoMemoryLimit = String(256 * 1024 ** 2)

/**
 * The preview's own Centrifugo, routed at `/connection` on the preview's host as production's is, restarted with the
 * secret the new web deploy holds. Returns the address the web server publishes to.
 */
async function deployCentrifugo(client: DokployClient, prefix: string, number: string, host: string, secret: string) {
  const name = centrifugoName(prefix, number)
  if (!(await client.application(name)))
    await client.api('application.create', { body: { name, appName: name, environmentId: client.environmentId } })
  const created = await client.application(name)
  if (!created) throw new Error(`Dokploy did not create ${name}`)
  const { applicationId } = created
  const details = await client.api<{ appName: string; domains?: { host: string; path: string | null }[]; memoryLimit?: string | null }>(
    'application.one',
    { query: { applicationId } },
  )
  if (details.memoryLimit !== centrifugoMemoryLimit)
    await client.api('application.update', { body: { applicationId, memoryLimit: centrifugoMemoryLimit } })
  if (!details.domains?.some((domain) => domain.host === host && domain.path === '/connection')) {
    await client.api('domain.create', {
      body: {
        applicationId,
        host,
        path: '/connection',
        port: centrifugoPort,
        https: true,
        certificateType: 'letsencrypt',
        domainType: 'application',
      },
    })
  }
  await client.api('application.saveDockerProvider', {
    body: { applicationId, dockerImage: centrifugoImage, username: null, password: null, registryUrl: null },
  })
  const env = Object.entries(centrifugoEnvironment(secret, `https://${host}`))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
  await client.api('application.saveEnvironment', {
    body: { applicationId, env, buildArgs: null, buildSecrets: null, createEnvFile: false },
  })
  await client.api('application.deploy', { body: { applicationId } })
  return `http://${details.appName}:${centrifugoPort}/api`
}

async function removeCentrifugo(client: DokployClient, prefix: string, number: string) {
  const application = await client.application(centrifugoName(prefix, number))
  if (application) await client.api('application.delete', { body: { applicationId: application.applicationId } })
}

async function removePreviewData(client: DokployClient, prefix: string, number: string) {
  await removeCentrifugo(client, prefix, number)
  await runOnStagingDatabase(client, await stagingPostgres(client), number, previewDatabaseStatements(number))
}

// Every image creates /data for the server user, so the volume is writable from whichever preview mounts it first.
const catalogueCache = { type: 'volume', volumeName: 'praetorium-preview-catalogues', mountPath: '/data' } as const

// Every preview shares hera with production, so a preview must hit its own limit before the host runs out.
const memoryLimit = String(3 * 1024 ** 3)

/**
 * Caps memory and mounts the catalogue cache every preview shares, before the application first
 * starts. Prepared catalogues are scoped by compiler, so a preview whose compiler another has
 * prepared starts in seconds instead of compiling for minutes.
 */
export async function prepareApplication(client: DokployClient, name: string) {
  let application = await client.application(name)
  if (!application) {
    await client.api('application.create', { body: { name, appName: name, environmentId: client.environmentId } })
    application = await client.application(name)
  }
  if (!application) throw new Error(`Dokploy did not create ${name}`)
  const { applicationId } = application
  const settings = await client.api<{ mounts?: { volumeName?: string | null; mountPath: string }[]; memoryLimit?: string | null }>(
    'application.one',
    { query: { applicationId } },
  )
  if (settings.memoryLimit !== memoryLimit) await client.api('application.update', { body: { applicationId, memoryLimit } })
  if (settings.mounts?.some((mount) => mount.volumeName === catalogueCache.volumeName && mount.mountPath === catalogueCache.mountPath))
    return
  await client.api('mounts.create', { body: { ...catalogueCache, serviceType: 'application', serviceId: applicationId } })
}

// Two capped previews and production's peak fit in hera's memory together.
const runningPreviewLimit = 2

/** Stops the longest-standing other previews, so this one runs as at most the second. Its next deploy starts a stopped preview again. */
export async function makeRoomForPreview(client: DokployClient, prefix: string, name: string) {
  const preview = new RegExp(`^${prefix}-pr-[1-9][0-9]{0,7}$`)
  const running = ((await client.applications()) as (DokployApplication & { createdAt: string; applicationStatus: string })[])
    .filter((application) => application.name !== name && preview.test(application.name) && application.applicationStatus !== 'idle')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  for (const application of running.slice(0, Math.max(0, running.length - runningPreviewLimit + 1))) {
    await client.api('application.stop', { body: { applicationId: application.applicationId } })
    console.log(`Stopped ${application.name} to keep at most ${runningPreviewLimit} previews running`)
  }
}

/** The pull requests that own a preview application or its Centrifugo. */
export function previewNumbers(applications: readonly { name: string }[], prefix: string) {
  const preview = new RegExp(`^${prefix}-pr-([1-9][0-9]{0,7})(?:-centrifugo)?$`)
  return new Set(applications.flatMap((application) => preview.exec(application.name)?.[1] ?? []))
}

async function deploy() {
  const number = pullRequestNumber(requiredEnv('PR_NUMBER'))
  const image = requiredEnv('PREVIEW_IMAGE')
  const revision = previewImageRevision(image, number)
  const { config } = dokployPreviewFromEnvironment()
  if (!config.domain) throw new Error('Preview requires a protected HTTPS domain')
  const client = new DokployClient({ url: config.url, apiKey: config.apiKey, environmentId: config.environmentId })
  const application = `${config.applicationPrefix}-pr-${number}`
  await prepareApplication(client, application)
  await makeRoomForPreview(client, config.applicationPrefix, application)
  const host = `${config.subdomainPrefix}-${number}.${config.domain}`
  const name = previewDatabase(number)
  const password = randomBytes(32).toString('hex')
  // Each deploy starts from an empty database, which the server migrates and seeds before it serves.
  const postgres = await stagingPostgres(client)
  await runOnStagingDatabase(client, postgres, number, previewDatabaseStatements(number, password))
  const realtimeSecret = randomBytes(32).toString('hex')
  const realtimeApi = await deployCentrifugo(client, config.applicationPrefix, number, host, realtimeSecret)
  const valkey = await ensureValkey(
    (procedure, options) => client.api(procedure, options),
    requiredEnv('DOKPLOY_STAGING_VALKEY_ID'),
    client.environmentId,
  )
  process.env.PREVIEW_ENVIRONMENT = [
    'APP_URL={{PREVIEW_URL}}',
    `AUTH_SECRET=${randomBytes(32).toString('hex')}`,
    'PRAETORIUM_SEED_PREVIEW=true',
    // Fixed rather than derived from the container limit (about 1.7 GiB at 3 GiB): main's server holds about 1 GiB after four
    // reference pages, and the remaining GiB covers native memory.
    'NODE_OPTIONS=--max-old-space-size=2048',
    `DATABASE_URL=postgres://${name}:${password}@${postgres.appName}:5432/${name}`,
    `REALTIME_SECRET=${realtimeSecret}`,
    `REALTIME_API_URL=${realtimeApi}`,
    // Previews share staging's Valkey, each deploy under keys of its own, since its database starts over.
    `VALKEY_URL=${valkey}`,
    `VALKEY_PREFIX=pr-${number}-${randomBytes(6).toString('hex')}:`,
    // Where its pull request's CI shared the server projections and browser downloads for this snapshot and compiler.
    `CATALOGUE_RUNTIME_STORE=${CI_OUTPUTS_BASE_URL}`,
    ...snapshotKey.map((variable) => `${variable}=${requiredEnv(variable)}`),
  ].join('\n')
  const previewUrl = `https://${host}`
  try {
    await execFile('pnpm', ['exec', 'ras', 'preview', 'dokploy', 'deploy'], { env: process.env, timeout: 900_000, maxBuffer: 4_000_000 })
  } catch (error) {
    if (!(error as { stderr?: string }).stderr?.includes(`Timed out waiting for ${previewUrl}/api/health`)) throw error
    console.log('The preview is still preparing its catalogue')
  }
  await waitForWebRevision(previewUrl, revision)
}

async function run() {
  loadPreviewAppSecrets(allowedSecrets)
  const command = process.argv[2]
  if (command === 'deploy') return deploy()
  const { config } = dokployPreviewFromEnvironment()
  const client = new DokployClient({ url: config.url, apiKey: config.apiKey, environmentId: config.environmentId })
  if (command === 'delete') {
    await removePreviewData(client, config.applicationPrefix, pullRequestNumber(requiredEnv('PR_NUMBER')))
    await execFile('pnpm', ['exec', 'ras', 'preview', 'dokploy', 'delete'], { env: process.env, timeout: 120_000 })
    return
  }
  if (command === 'prune') {
    const open = new Set((process.env.OPEN_PR_NUMBERS ?? '').split(/\s+/).filter(Boolean).map(pullRequestNumber))
    for (const number of previewNumbers(await client.applications(), config.applicationPrefix))
      if (!open.has(number)) await removePreviewData(client, config.applicationPrefix, number)
    await execFile('pnpm', ['exec', 'ras', 'preview', 'dokploy', 'prune'], { env: process.env, timeout: 900_000, maxBuffer: 4_000_000 })
    return
  }
  throw new Error('Usage: dokployPreview.ts deploy|delete|prune')
}

if (isEntryPoint(import.meta.url)) await run()
