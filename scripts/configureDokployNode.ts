import { setTimeout as delay } from 'node:timers/promises'
import { verifyWebAssetRoute } from './publishWebAssets.ts'
import { withoutBucketAssetRoute } from './lib/webAssetRouting.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { type DokployApi, dokployWebApplication } from './lib/dokployWeb.ts'
import { requiredEnv } from './lib/requiredEnv.ts'
import { STARTUP_BUDGET_MS } from './lib/startupBudget.ts'
import { centrifugoEnvironment, centrifugoImage, centrifugoPort } from './realtime.ts'
import { ensureValkey } from './valkey.ts'

type Application = {
  env: string | null
  buildArgs: string | null
  buildSecrets: string | null
  dockerImage: string | null
}

const webHost = (target: 'staging' | 'production') => (target === 'production' ? 'praetorium.gg' : 'staging.praetorium.gg')

export function nodeEnvironment(environment: NodeJS.ProcessEnv, target: 'staging' | 'production') {
  const url = `https://${webHost(target)}`
  const database = new URL(requiredEnv('DATABASE_URL', environment))
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new Error('DATABASE_URL must be a Postgres URL')
  const entries: Record<string, string> = {
    APP_URL: url,
    AUTH_SECRET: requiredEnv('AUTH_SECRET', environment),
    DATABASE_URL: database.href,
    REALTIME_SECRET: requiredEnv('REALTIME_SECRET', environment),
    REALTIME_API_URL: requiredEnv('REALTIME_API_URL', environment),
    VALKEY_URL: requiredEnv('VALKEY_URL', environment),
    R2_ACCOUNT_ID: requiredEnv('R2_ACCOUNT_ID', environment),
    ASSETS_R2_ACCESS_KEY_ID: requiredEnv('ASSETS_R2_ACCESS_KEY_ID', environment),
    ASSETS_R2_SECRET_ACCESS_KEY: requiredEnv('ASSETS_R2_SECRET_ACCESS_KEY', environment),
    PUBLIC_ASSETS_BASE_URL: 'https://s3.praetorium.gg',
  }
  for (const name of [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'DISCORD_CLIENT_ID',
    'DISCORD_CLIENT_SECRET',
    'POSTHOG_EMAIL_API_KEY',
    'EXPO_PUSH_ACCESS_TOKEN',
    'WEB_PUSH_PUBLIC_KEY',
    'WEB_PUSH_PRIVATE_KEY',
    'POSTHOG_HOST',
    'POSTHOG_API_KEY',
    'POSTHOG_PROJECT_ID',
    'VITE_POSTHOG_HOST',
    'VITE_POSTHOG_PROJECT_TOKEN',
    // Switches native provider sign-in off per app, for as long as the repository variable says so.
    'NATIVE_SOCIAL_SIGN_IN_OFF',
  ]) {
    if (environment[name]) entries[name] = requiredEnv(name, environment)
  }
  // Tells the server a redeploy of the revision it runs from a restart (`serverStartRecord.ts`); a re-run keeps its run's ID.
  if (environment.GITHUB_RUN_ID) entries.DEPLOY_RUN = `${environment.GITHUB_RUN_ID}.${environment.GITHUB_RUN_ATTEMPT ?? 1}`
  if (target === 'production') {
    entries.R2_ACCESS_KEY_ID = requiredEnv('R2_ACCESS_KEY_ID', environment)
    entries.R2_SECRET_ACCESS_KEY = requiredEnv('R2_SECRET_ACCESS_KEY', environment)
    // The private bucket's key reaches nothing else, so snapshots and the live archive it publishes need their own.
    entries.SNAPSHOT_R2_ACCOUNT_ID = requiredEnv('R2_ACCOUNT_ID', environment)
    entries.SNAPSHOT_R2_ACCESS_KEY_ID = requiredEnv('SNAPSHOT_R2_ACCESS_KEY_ID', environment)
    entries.SNAPSHOT_R2_SECRET_ACCESS_KEY = requiredEnv('SNAPSHOT_R2_SECRET_ACCESS_KEY', environment)
    // Releases prepare this catalogue for their compiler before replicas change.
    entries.CATALOGUE_LIVE_ARCHIVE = 'production'
    entries.APPLE_CLIENT_ID = requiredEnv('APPLE_CLIENT_ID', environment)
    entries.APPLE_TEAM_ID = requiredEnv('APPLE_TEAM_ID', environment)
    entries.APPLE_KEY_ID = requiredEnv('APPLE_KEY_ID', environment)
    entries.APPLE_PRIVATE_KEY_BASE64 = Buffer.from(environment.APPLE_PRIVATE_KEY ?? '', 'utf8').toString('base64')
    if (!entries.APPLE_PRIVATE_KEY_BASE64) throw new Error('APPLE_PRIVATE_KEY is required')
    // A GitHub OAuth app answers one callback URL, which is production's.
    for (const name of ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_SPONSORS_TOKEN']) {
      if (environment[name]) entries[name] = requiredEnv(name, environment)
    }
    // Ko-fi posts payments to one webhook URL, which is production's.
    if (environment.KOFI_VERIFICATION_TOKEN) entries.KOFI_VERIFICATION_TOKEN = requiredEnv('KOFI_VERIFICATION_TOKEN', environment)
    // Previews' seeded players must not hand out roles in the real server.
    for (const name of ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_SUPPORTER_ROLE_ID']) {
      if (environment[name]) entries[name] = requiredEnv(name, environment)
    }
    // The rules bot's application posts to one address, which is production's.
    if (environment.DISCORD_RULES_PUBLIC_KEY) entries.DISCORD_RULES_PUBLIC_KEY = requiredEnv('DISCORD_RULES_PUBLIC_KEY', environment)
    // Android verifies app links only on production's domain.
    if (environment.ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS)
      entries.ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS = requiredEnv('ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS', environment)
    // Only the store builds attest themselves, and only to production, the host their https return belongs to.
    for (const name of ['NATIVE_APP_ATTEST_ENVIRONMENT', 'PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER', 'PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64']) {
      if (environment[name]) entries[name] = requiredEnv(name, environment)
    }
    // Only production's pages belong in search results.
    if (environment.INDEXNOW_KEY) entries.INDEXNOW_KEY = requiredEnv('INDEXNOW_KEY', environment)
    // Only real uploads are worth screening.
    if (environment.TYPESAFE_API_KEY) entries.TYPESAFE_API_KEY = requiredEnv('TYPESAFE_API_KEY', environment)
    // Previews' seeded accounts must not prove themselves to the production Support inbox, email its players, or post
    // as them.
    for (const name of [
      'POSTHOG_SUPPORT_IDENTITY_SECRET',
      'POSTHOG_SUPPORT_API_KEY',
      'SUPPORT_REPLY_WEBHOOK_SECRET',
      'SUPPORT_EMAIL_REPLY_SECRET',
      'SUPPORT_EMAIL_WORKER_SECRET',
    ]) {
      if (environment[name]) entries[name] = requiredEnv(name, environment)
    }
  }
  return Object.entries(entries)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')
}

type Domain = {
  domainId: string
  applicationId: string
  host: string
  path: string
  port: number
  https: boolean
  certificateType: string
  domainType: string
  enabled: boolean
}

export async function ensureWebHealthCheck(api: DokployApi, applicationId: string) {
  // A replica busy with a burst of page renders misses probes while still serving, and with one replica a replacement
  // is an outage until the new one warms its catalogue, so it is replaced only after about three minutes without an answer.
  const healthCheckSwarm = {
    Test: ['CMD', 'node', '/app/scripts/healthcheck.ts'],
    Interval: 10_000_000_000,
    Timeout: 10_000_000_000,
    StartPeriod: STARTUP_BUDGET_MS * 1_000_000,
    Retries: 12,
  }
  await api('application.update', { body: { applicationId, healthCheckSwarm } })
  const saved = await api<{ applicationId: string; healthCheckSwarm: typeof healthCheckSwarm | null }>('application.one', {
    query: { applicationId },
  })
  if (
    saved.applicationId !== applicationId ||
    !saved.healthCheckSwarm ||
    Object.entries(healthCheckSwarm).some(
      ([key, value]) => JSON.stringify(saved.healthCheckSwarm![key as keyof typeof healthCheckSwarm]) !== JSON.stringify(value),
    )
  )
    throw new Error('Dokploy health check did not persist')
}

export async function ensureWebDomain(api: DokployApi, applicationId: string, host: string) {
  const list = async () => {
    const domains = await api<Domain[]>('domain.byApplicationId', { query: { applicationId } })
    if (!Array.isArray(domains)) throw new Error('Dokploy returned invalid domains')
    return domains.filter((domain) => domain.host === host)
  }
  let domains = await list()
  if (domains.length === 0) {
    await api('domain.create', {
      body: {
        applicationId,
        host,
        path: '/',
        port: 3000,
        https: true,
        certificateType: 'letsencrypt',
        domainType: 'application',
      },
    })
    domains = await list()
  }
  if (
    domains.length !== 1 ||
    domains[0]?.applicationId !== applicationId ||
    domains[0].path !== '/' ||
    domains[0].port !== 3000 ||
    !domains[0].https ||
    domains[0].certificateType !== 'letsencrypt' ||
    domains[0].domainType !== 'application' ||
    !domains[0].enabled
  ) {
    throw new Error('Dokploy web domain differs from the verified configuration')
  }
}

export async function configureWebAssetRoute(
  api: DokployApi,
  applicationId: string,
  host: string,
  directories: string[],
  { wait = (milliseconds: number) => delay(milliseconds), verify = verifyWebAssetRoute } = {},
) {
  const read = async () => {
    const source = await api('application.readTraefikConfig', { query: { applicationId } })
    if (typeof source !== 'string') throw new Error('Missing Dokploy Traefik configuration')
    return source
  }
  const previous = await read()
  if (!directories.length) throw new Error('Asset directories are required for route verification')
  const traefikConfig = withoutBucketAssetRoute(previous, host)
  if (traefikConfig === previous) return verify(directories, `https://${host}`)
  const save = async (config: string) => {
    await api('application.updateTraefikConfig', { body: { applicationId, traefikConfig: config } })
    if ((await read()) !== config) throw new Error('Dokploy asset routing did not persist')
  }
  try {
    await save(traefikConfig)
    // Traefik's file provider debounces configuration reloads.
    await wait(5_000)
    await verify(directories, `https://${host}`)
  } catch (error) {
    const current = await read()
    if (current !== previous && current !== traefikConfig)
      throw new Error('Dokploy routing changed during asset verification', { cause: error })
    await save(previous)
    throw error
  }
}

type Centrifugo = {
  applicationId: string
  environmentId: string
  name: string
  appName: string
  env: string | null
  dockerImage: string | null
}

/**
 * Keeps the Centrifugo service on the pinned image with the web server's secret and origin, and returns the address the web
 * server publishes to. It restarts only when either changed, so a web deploy leaves live connections alone.
 */
export async function ensureCentrifugo(api: DokployApi, applicationId: string, environmentId: string, secret: string, host: string) {
  const read = () => api<Centrifugo>('application.one', { query: { applicationId } })
  const current = await read()
  if (current?.applicationId !== applicationId || current.environmentId !== environmentId || current.name !== 'centrifugo')
    throw new Error('Unexpected Dokploy Centrifugo application')
  const env = Object.entries(centrifugoEnvironment(secret, `https://${host}`))
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')
  if (current.dockerImage !== centrifugoImage || current.env !== env) {
    await api('application.saveDockerProvider', {
      body: { applicationId, dockerImage: centrifugoImage, username: null, password: null, registryUrl: null },
    })
    // The client's error quotes Dokploy's answer, which may echo the secret sent.
    await api('application.saveEnvironment', {
      body: { applicationId, env, buildArgs: null, buildSecrets: null, createEnvFile: false },
    }).catch(() => {
      throw new Error('Dokploy Centrifugo environment save failed')
    })
    const saved = await read()
    if (saved.dockerImage !== centrifugoImage || saved.env !== env) throw new Error('Dokploy Centrifugo configuration did not persist')
    await api('application.deploy', { body: { applicationId } })
  }
  const domains = await api<Domain[]>('domain.byApplicationId', { query: { applicationId } })
  if (!Array.isArray(domains)) throw new Error('Dokploy returned invalid domains')
  // Traefik ranks the longer path first, so `/connection` reaches Centrifugo on the web server's own origin.
  if (!domains.some((domain) => domain.host === host && domain.path === '/connection' && domain.port === centrifugoPort && domain.https))
    await api('domain.create', {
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
  return `http://${current.appName}:${centrifugoPort}/api`
}

// Every six hours, as the retention in `scripts/databaseBackupRetention.ts` expects; Dokploy keeps every dump it makes.
export const DATABASE_BACKUP = { schedule: '0 */6 * * *', prefix: 'backups', customName: 'praetorium', bucket: 'praetorium-private' }

type Backup = {
  backupId: string
  schedule: string
  enabled: boolean | null
  database: string
  prefix: string
  customName: string | null
  destinationId: string
  keepLatestCount: number | null
  databaseType: string
}

/** Creates production's Dokploy Postgres backup to the private bucket, or refuses one that differs from it. */
export async function ensureDatabaseBackup(api: DokployApi, postgresId: string, database: string) {
  const destinations = await api<{ destinationId: string; bucket: string }[]>('destination.all')
  const matching = Array.isArray(destinations) ? destinations.filter((destination) => destination.bucket === DATABASE_BACKUP.bucket) : []
  if (matching.length !== 1) throw new Error(`Expected one Dokploy backup destination for ${DATABASE_BACKUP.bucket}`)
  const { destinationId } = matching[0]!
  const postgres = await api<{ postgresId: string; backups?: Backup[] }>('postgres.one', { query: { postgresId } })
  if (postgres?.postgresId !== postgresId) throw new Error('Unexpected Dokploy Postgres service')
  const expected = {
    schedule: DATABASE_BACKUP.schedule,
    enabled: true,
    database,
    prefix: DATABASE_BACKUP.prefix,
    customName: DATABASE_BACKUP.customName,
    destinationId,
    databaseType: 'postgres',
  }
  const backups = postgres.backups ?? []
  if (backups.length === 0) {
    await api('backup.create', { body: { ...expected, postgresId, backupType: 'database' } })
    return
  }
  if (
    backups.length !== 1 ||
    Object.entries(expected).some(([key, value]) => backups[0]![key as keyof Backup] !== value) ||
    backups[0]!.keepLatestCount
  )
    throw new Error('Dokploy Postgres backup differs from the verified configuration')
}

async function run() {
  const [command, target] = process.argv.slice(2)
  if (!['configure', 'image', 'assets'].includes(command ?? '') || (target !== 'staging' && target !== 'production')) {
    throw new Error('Usage: configureDokployNode.ts configure|image|assets staging|production')
  }
  const { api, applicationId, inspect } = dokployWebApplication<Application>(process.env)
  const application = await inspect()
  if (command === 'image') {
    if (!/^ghcr\.io\/richardsolomou\/praetorium\.gg(?::[a-zA-Z0-9_.-]+)?@sha256:[a-f0-9]{64}$/.test(application.dockerImage ?? ''))
      throw new Error('Expected an immutable installed web image')
    console.log(application.dockerImage)
    return
  }
  if (command === 'assets') {
    await configureWebAssetRoute(api, applicationId, webHost(target), process.argv.slice(4))
    console.log(`Configured ${target} shared web assets`)
    return
  }
  process.env.REALTIME_API_URL = await ensureCentrifugo(
    api,
    requiredEnv('DOKPLOY_CENTRIFUGO_APP_ID'),
    requiredEnv('DOKPLOY_ENVIRONMENT_ID'),
    requiredEnv('REALTIME_SECRET'),
    webHost(target),
  )
  process.env.VALKEY_URL = await ensureValkey(api, requiredEnv('DOKPLOY_VALKEY_ID'), requiredEnv('DOKPLOY_ENVIRONMENT_ID'))
  const env = nodeEnvironment(process.env, target)
  // The client's error quotes Dokploy's answer, which may echo the secrets sent.
  await api('application.saveEnvironment', {
    body: { applicationId, env, buildArgs: application.buildArgs, buildSecrets: application.buildSecrets, createEnvFile: false },
  }).catch(() => {
    throw new Error('Dokploy environment save failed')
  })
  if ((await inspect()).env !== env) throw new Error('Dokploy environment did not persist')
  await ensureWebHealthCheck(api, applicationId)
  await ensureWebDomain(api, applicationId, webHost(target))
  if (target === 'production')
    await ensureDatabaseBackup(api, requiredEnv('DOKPLOY_POSTGRES_ID'), new URL(requiredEnv('DATABASE_URL')).pathname.slice(1))
  console.log(`Configured ${target} web environment`)
}

if (isEntryPoint(import.meta.url)) await run()
