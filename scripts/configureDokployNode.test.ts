import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import {
  configureWebAssetRoute,
  ensureCentrifugo,
  ensureDatabaseBackup,
  ensureWebDomain,
  ensureWebHealthCheck,
  nodeEnvironment,
} from './configureDokployNode'
import { dokployApi } from './lib/dokployWeb'

const dokploy = (request: typeof fetch) => dokployApi('https://dokploy.example', 'test', 'environment', request)

const environment = {
  AUTH_SECRET: 's'.repeat(64),
  DATABASE_URL: 'postgres://praetorium:password@praetoriumgg-postgres-staging-abc123:5432/praetorium',
  REALTIME_SECRET: 'r'.repeat(64),
  REALTIME_API_URL: 'http://praetoriumgg-centrifugo-staging-abc123:8000/api',
  VALKEY_URL: 'redis://default:password@praetoriumgg-valkey-staging-abc123:6379',
  R2_ACCOUNT_ID: 'b'.repeat(32),
  R2_ACCESS_KEY_ID: 'r2-id',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  SNAPSHOT_R2_ACCESS_KEY_ID: 'snapshot-id',
  SNAPSHOT_R2_SECRET_ACCESS_KEY: 'snapshot-secret',
  ASSETS_R2_ACCESS_KEY_ID: 'assets-id',
  ASSETS_R2_SECRET_ACCESS_KEY: 'assets-secret',
}

it('allows the first catalogue download and compilation before declaring a cold server unhealthy', async () => {
  let saved: unknown
  const request: typeof fetch = async (_url, options) => {
    if (options?.method === 'POST') {
      saved = JSON.parse(options.body as string)
      return Response.json(true)
    }
    return Response.json(saved)
  }
  await ensureWebHealthCheck(dokploy(request), 'web-id')
  expect(saved).toEqual({
    applicationId: 'web-id',
    healthCheckSwarm: {
      Test: ['CMD', 'node', '/app/scripts/healthcheck.ts'],
      Interval: 10_000_000_000,
      Timeout: 10_000_000_000,
      StartPeriod: 1_800_000_000_000,
      Retries: 12,
    },
  })
})

it('rejects a health check update that Dokploy does not save', async () => {
  const request: typeof fetch = async (_url, options) =>
    options?.method === 'POST' ? Response.json(true) : Response.json({ applicationId: 'web-id', healthCheckSwarm: null })
  await expect(ensureWebHealthCheck(dokploy(request), 'web-id')).rejects.toThrow('Dokploy health check did not persist')
})

it('stops configuration when Dokploy rejects the health check', async () => {
  const request = vi.fn(async () => new Response(null, { status: 500 })) as typeof fetch
  await expect(ensureWebHealthCheck(dokploy(request), 'web-id')).rejects.toThrow('application.update failed with 500')
  expect(request).toHaveBeenCalledTimes(1)
})

it('keeps the private bucket key out of staging', () => {
  expect(nodeEnvironment(environment, 'staging')).not.toMatch(/^R2_ACCESS_KEY_ID=/m)
})

it('keeps private backup credentials only in production', () => {
  const config = nodeEnvironment(
    { ...environment, APPLE_CLIENT_ID: 'apple', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'key', APPLE_PRIVATE_KEY: 'private' },
    'production',
  )
  expect(config).toContain('R2_ACCESS_KEY_ID=r2-id')
})

it('gives production its own key to the catalogue bucket', () => {
  const config = nodeEnvironment({ ...environment, ...apple }, 'production')
  expect(config).toContain('SNAPSHOT_R2_ACCESS_KEY_ID=snapshot-id')
})

const github = { GITHUB_CLIENT_ID: 'github-id', GITHUB_CLIENT_SECRET: 'github-secret', GITHUB_SPONSORS_TOKEN: 'sponsors-token' }
const apple = { APPLE_CLIENT_ID: 'apple', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'key', APPLE_PRIVATE_KEY: 'private' }

it('names each deploy attempt, so the server can tell a redeploy from a restart', () => {
  const run = (attempt: string) => nodeEnvironment({ ...environment, GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: attempt }, 'staging')
  expect([run('1'), run('2')].map((config) => config.match(/^DEPLOY_RUN=.*$/m)?.[0])).toEqual(['DEPLOY_RUN=42.1', 'DEPLOY_RUN=42.2'])
})

it('publishes the live catalogue for releases from production only', () => {
  expect(
    [nodeEnvironment({ ...environment, ...apple }, 'production'), nodeEnvironment(environment, 'staging')].map((config) =>
      config.includes('CATALOGUE_LIVE_ARCHIVE=production'),
    ),
  ).toEqual([true, false])
})

it('passes GitHub sponsor linking to production', () => {
  expect(nodeEnvironment({ ...environment, ...apple, ...github }, 'production')).toContain(
    'GITHUB_CLIENT_ID=github-id\nGITHUB_CLIENT_SECRET=github-secret\nGITHUB_SPONSORS_TOKEN=sponsors-token',
  )
})

it('leaves GitHub sponsor linking out of staging, whose address the OAuth app does not answer', () => {
  expect(nodeEnvironment({ ...environment, ...github }, 'staging')).not.toContain('GITHUB_')
})

it('passes the Ko-fi webhook token to production only, whose address Ko-fi posts to', () => {
  const kofi = { KOFI_VERIFICATION_TOKEN: 'kofi-token' }
  expect(
    [nodeEnvironment({ ...environment, ...apple, ...kofi }, 'production'), nodeEnvironment({ ...environment, ...kofi }, 'staging')].map(
      (config) => config.includes('KOFI_VERIFICATION_TOKEN=kofi-token'),
    ),
  ).toEqual([true, false])
})

it('passes the Discord Supporter role bot to production only, so previews never change roles in the real server', () => {
  const bot = { DISCORD_BOT_TOKEN: 'bot', DISCORD_GUILD_ID: 'guild', DISCORD_SUPPORTER_ROLE_ID: 'role' }
  expect(
    [nodeEnvironment({ ...environment, ...apple, ...bot }, 'production'), nodeEnvironment({ ...environment, ...bot }, 'staging')].map(
      (config) => config.includes('DISCORD_BOT_TOKEN=bot\nDISCORD_GUILD_ID=guild\nDISCORD_SUPPORTER_ROLE_ID=role'),
    ),
  ).toEqual([true, false])
})

it('passes the Discord rules bot’s public key to production only, whose address Discord posts to', () => {
  const bot = { DISCORD_RULES_PUBLIC_KEY: 'public-key' }
  expect(
    [nodeEnvironment({ ...environment, ...apple, ...bot }, 'production'), nodeEnvironment({ ...environment, ...bot }, 'staging')].map(
      (config) => config.includes('DISCORD_RULES_PUBLIC_KEY=public-key'),
    ),
  ).toEqual([true, false])
  // The deploy job must hand it over too, from a variable, since it is no secret.
  expect(readFileSync('.github/workflows/dokploy-web.yml', 'utf8')).toContain(
    'DISCORD_RULES_PUBLIC_KEY: ${{ vars.DISCORD_RULES_PUBLIC_KEY }}',
  )
})

it('passes the IndexNow key to production', () => {
  expect(nodeEnvironment({ ...environment, ...apple, INDEXNOW_KEY: 'index-key' }, 'production')).toContain('INDEXNOW_KEY=index-key')
})

it('passes the photo screening key to production only', () => {
  expect(
    [
      nodeEnvironment({ ...environment, ...apple, TYPESAFE_API_KEY: 'screening-key' }, 'production'),
      nodeEnvironment({ ...environment, TYPESAFE_API_KEY: 'screening-key' }, 'staging'),
    ].map((config) => config.includes('TYPESAFE_API_KEY=screening-key')),
  ).toEqual([true, false])
})

it('passes the native sign-in switch to the server, which the deploy otherwise rewrites without it', () => {
  expect(nodeEnvironment({ ...environment, ...apple, NATIVE_SOCIAL_SIGN_IN_OFF: 'ios' }, 'production')).toMatch(
    /^NATIVE_SOCIAL_SIGN_IN_OFF=ios$/m,
  )
})

it.each(['NATIVE_APP_ATTEST_ENVIRONMENT', 'PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER', 'PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64'])(
  'passes the app attestation setting %s to production only, the host the store builds return to',
  (name) => {
    expect(
      [
        nodeEnvironment({ ...environment, ...apple, [name]: 'configured' }, 'production'),
        nodeEnvironment({ ...environment, [name]: 'configured' }, 'staging'),
      ].map((config) => config.includes(`${name}=configured`)),
    ).toEqual([true, false])
  },
)

it('passes the Android app-signing fingerprints to production only, the domain the app verifies', () => {
  const fingerprints = Array(32).fill('AB').join(':')
  expect(
    [
      nodeEnvironment({ ...environment, ...apple, ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS: fingerprints }, 'production'),
      nodeEnvironment({ ...environment, ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS: fingerprints }, 'staging'),
    ].map((config) => config.includes(`ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS=${fingerprints}`)),
  ).toEqual([true, false])
})

it.each([
  'POSTHOG_SUPPORT_IDENTITY_SECRET',
  'POSTHOG_SUPPORT_API_KEY',
  'SUPPORT_REPLY_WEBHOOK_SECRET',
  'SUPPORT_EMAIL_REPLY_SECRET',
  'SUPPORT_EMAIL_WORKER_SECRET',
])('passes %s to production only, so previews never reach the Support inbox or its players', (name) => {
  expect(
    [
      nodeEnvironment({ ...environment, ...apple, [name]: 'support-secret' }, 'production'),
      nodeEnvironment({ ...environment, [name]: 'support-secret' }, 'staging'),
    ].map((config) => config.includes(`${name}=support-secret`)),
  ).toEqual([true, false])
})

it('leaves the IndexNow key out of staging, whose pages search engines should not be told about', () => {
  expect(nodeEnvironment({ ...environment, INDEXNOW_KEY: 'index-key' }, 'staging')).not.toContain('INDEXNOW_KEY')
})

it('refuses a database URL that is not Postgres', () => {
  expect(() => nodeEnvironment({ ...environment, DATABASE_URL: 'file:/data/auth.sqlite' }, 'staging')).toThrow(
    'DATABASE_URL must be a Postgres URL',
  )
})

/** A Dokploy API that answers reads from `state` and records each mutation. */
function recorded(state: Record<string, unknown>) {
  const calls: { procedure: string; body: unknown }[] = []
  const request: typeof fetch = async (url, options) => {
    const procedure = new URL(url as string).pathname.replace('/api/', '')
    if (options?.method !== 'POST') return Response.json(state[procedure] ?? null)
    const body = JSON.parse(options.body as string)
    calls.push({ procedure, body })
    if (procedure === 'application.saveEnvironment') (state['application.one'] as { env: string }).env = body.env
    if (procedure === 'application.saveDockerProvider') (state['application.one'] as { dockerImage: string }).dockerImage = body.dockerImage
    return Response.json(true)
  }
  return { api: dokploy(request), calls }
}

const centrifugo = {
  applicationId: 'centrifugo-id',
  environmentId: 'environment',
  name: 'centrifugo',
  appName: 'praetoriumgg-centrifugo-abc123',
}
const connection = { host: 'praetorium.gg', path: '/connection', port: 8000, https: true }

it('restarts Centrifugo when its secret changes', async () => {
  const { api, calls } = recorded({
    'application.one': { ...centrifugo, env: 'CENTRIFUGO_HTTP_API_KEY=old', dockerImage: null },
    'domain.byApplicationId': [connection],
  })
  await ensureCentrifugo(api, 'centrifugo-id', 'environment', 'secret', 'praetorium.gg')
  expect(calls.map((call) => call.procedure)).toContain('application.deploy')
})

it('leaves an unchanged Centrifugo running through a web deploy', async () => {
  const state = { 'application.one': { ...centrifugo, env: null, dockerImage: null }, 'domain.byApplicationId': [connection] }
  await ensureCentrifugo(recorded(state).api, 'centrifugo-id', 'environment', 'secret', 'praetorium.gg')
  const { api, calls } = recorded(state)
  expect(await ensureCentrifugo(api, 'centrifugo-id', 'environment', 'secret', 'praetorium.gg')).toBe(
    'http://praetoriumgg-centrifugo-abc123:8000/api',
  )
  expect(calls).toEqual([])
})

it('routes /connection on the web host to Centrifugo', async () => {
  const { api, calls } = recorded({ 'application.one': { ...centrifugo, env: null, dockerImage: null }, 'domain.byApplicationId': [] })
  await ensureCentrifugo(api, 'centrifugo-id', 'environment', 'secret', 'praetorium.gg')
  expect(calls.find((call) => call.procedure === 'domain.create')?.body).toMatchObject(connection)
})

const destinations = [{ destinationId: 'private', bucket: 'praetorium-private' }]

it('creates the production database backup to the private bucket', async () => {
  const { api, calls } = recorded({ 'destination.all': destinations, 'postgres.one': { postgresId: 'pg', backups: [] } })
  await ensureDatabaseBackup(api, 'pg', 'praetorium')
  expect(calls).toEqual([
    {
      procedure: 'backup.create',
      body: {
        schedule: '0 */6 * * *',
        enabled: true,
        database: 'praetorium',
        prefix: 'backups',
        customName: 'praetorium',
        destinationId: 'private',
        databaseType: 'postgres',
        postgresId: 'pg',
        backupType: 'database',
      },
    },
  ])
})

it('refuses a backup that keeps only the latest dumps, which would prune the weekly recovery points', async () => {
  const backup = {
    schedule: '0 */6 * * *',
    enabled: true,
    database: 'praetorium',
    prefix: 'backups',
    customName: 'praetorium',
    destinationId: 'private',
    databaseType: 'postgres',
    keepLatestCount: 5,
  }
  const { api } = recorded({ 'destination.all': destinations, 'postgres.one': { postgresId: 'pg', backups: [backup] } })
  await expect(ensureDatabaseBackup(api, 'pg', 'praetorium')).rejects.toThrow('differs from the verified configuration')
})

it('keeps a multiline Apple key on one environment line', () => {
  const privateKey = '-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----'
  const config = nodeEnvironment(
    {
      ...environment,
      APPLE_CLIENT_ID: 'gg.praetorium.web',
      APPLE_TEAM_ID: 'team',
      APPLE_KEY_ID: 'key-id',
      APPLE_PRIVATE_KEY: privateKey,
    },
    'production',
  )
  const encoded = config.match(/^APPLE_PRIVATE_KEY_BASE64=(.*)$/m)?.[1]
  expect(Buffer.from(encoded ?? '', 'base64').toString('utf8')).toBe(privateKey)
})

it('creates one HTTPS domain for the selected web application', async () => {
  let domains: unknown[] = []
  const request = vi.fn(async (url: URL, init?: RequestInit) => {
    if (url.pathname.endsWith('domain.create')) {
      if (typeof init?.body !== 'string') throw new Error('Expected a JSON body')
      expect(JSON.parse(init.body)).toEqual({
        applicationId: 'web-id',
        host: 'staging.praetorium.gg',
        path: '/',
        port: 3000,
        https: true,
        certificateType: 'letsencrypt',
        domainType: 'application',
      })
      domains = [{ ...JSON.parse(init.body), domainId: 'domain-id', enabled: true }]
    }
    return Response.json(domains)
  }) as typeof fetch
  await ensureWebDomain(dokploy(request), 'web-id', 'staging.praetorium.gg')
  expect(request).toHaveBeenCalledTimes(3)
})

it('rejects a web domain with TLS disabled', async () => {
  const request = vi.fn(async () =>
    Response.json([
      {
        domainId: 'domain-id',
        applicationId: 'web-id',
        host: 'praetorium.gg',
        path: '/',
        port: 3000,
        https: false,
        certificateType: 'none',
        domainType: 'application',
        enabled: true,
      },
    ]),
  ) as typeof fetch
  await expect(ensureWebDomain(dokploy(request), 'web-id', 'praetorium.gg')).rejects.toThrow('differs from the verified configuration')
})

it('restores the previous asset route if hosted verification fails', async () => {
  const original =
    'http:\n  routers:\n    web:\n      rule: Host(`praetorium.gg`)\n      service: app\n      entryPoints: [websecure]\n      tls: {certResolver: letsencrypt}\n    web-assets:\n      rule: Host(`praetorium.gg`) && PathPrefix(`/assets/`)\n      service: web-assets\n      entryPoints: [websecure]\n  services:\n    app: {loadBalancer: {servers: [{url: "http://app:3000"}]}}\n    web-assets: {loadBalancer: {servers: [{url: "https://s3.praetorium.gg"}]}}\n'
  let current = original
  const writes: string[] = []
  const request: typeof fetch = async (_url, options) => {
    if (options?.method === 'POST') {
      current = JSON.parse(options.body as string).traefikConfig
      writes.push(current)
      return Response.json(true)
    }
    return Response.json(current)
  }
  await expect(
    configureWebAssetRoute(dokploy(request), 'web', 'praetorium.gg', ['/assets'], {
      wait: async () => {},
      verify: async () => {
        throw new Error('CDN unavailable')
      },
    }),
  ).rejects.toThrow('CDN unavailable')
  expect(writes.at(-1)).toBe(original)
  expect(writes[0]).not.toContain('web-assets')
})
