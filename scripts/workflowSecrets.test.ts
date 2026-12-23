import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parse } from 'yaml'

/** The secrets a branch's own workflows may read: narrow CI keys, and Dokploy's address and environment, which open nothing alone. */
const REPOSITORY_SECRETS = new Set([
  'R2_CATALOGUE_READ_ACCESS_KEY_ID',
  'R2_CATALOGUE_READ_SECRET_ACCESS_KEY',
  'R2_CI_OUTPUTS_ACCESS_KEY_ID',
  'R2_CI_OUTPUTS_SECRET_ACCESS_KEY',
  'DOKPLOY_URL',
  'DOKPLOY_ENVIRONMENT_ID',
])

type Job = { environment?: string; uses?: string; with?: Record<string, unknown>; secrets?: unknown }

const directory = new URL('../.github/workflows/', import.meta.url)
const workflows = readdirSync(directory)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => ({ file, ...(parse(readFileSync(new URL(file, directory), 'utf8')) as { env?: unknown; jobs: Record<string, Job> }) }))

function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : []
}

/** Every secret a value's expressions name, other than the repository's; `secrets` read whole counts as all of them. */
const mainOnlySecrets = (value: unknown) =>
  texts(value)
    // To the last braces, since a string inside an expression may hold braces of its own.
    .flatMap((text) => /\$\{\{.*\}\}/s.exec(text)?.[0] ?? [])
    .flatMap((text) => [...text.matchAll(/\bsecrets\b(?:\s*\.\s*(\w+)|\s*\[\s*'(\w+)'\s*\])?/gi)])
    .map(([, name, indexed]) => (name ?? indexed ?? 'all of them').toUpperCase())
    .filter((name) => !REPOSITORY_SECRETS.has(name))

const callsMainOnly = (job: Job) => [job.with?.environment, job.with?.['deploy-environment']].includes('main-only')

/**
 * What a job reads outside main-only. A calling job has no environment, so a secret it hands a workflow arrives only
 * under its own name, which the called job's environment fills.
 */
function readOutside(job: Job) {
  if (!job.uses) return job.environment === 'main-only' ? [] : mainOnlySecrets(job)
  const { secrets, ...call } = job
  const passed = Object.entries(typeof secrets === 'object' && secrets ? secrets : {}).flatMap(([name, value]) =>
    mainOnlySecrets(value).filter((secret) => secret !== name || !callsMainOnly(job)),
  )
  return [...mainOnlySecrets(call), ...passed]
}

it('names a main-only secret only where main-only fills it', () => {
  const outside = workflows.flatMap(({ file, env, jobs }) => [
    ...mainOnlySecrets(env).map((name) => `${file}: ${name}`),
    ...Object.entries(jobs).flatMap(([id, job]) => readOutside(job).map((name) => `${file} ${id}: ${name}`)),
  ])
  // Temporary, and goes with the workflow: comparing the repository's own copies with main-only's means reading them outside it.
  const compared = [
    'APPLE_CLIENT_ID',
    'APPLE_KEY_ID',
    'APPLE_PRIVATE_KEY',
    'DISCORD_BOT_TOKEN',
    'DISCORD_CLIENT_ID',
    'DISCORD_CLIENT_SECRET',
    'DISCORD_GUILD_ID',
    'DISCORD_SUPPORTER_ROLE_ID',
    'EXPO_PUSH_ACCESS_TOKEN',
    'KOFI_VERIFICATION_TOKEN',
    'POSTHOG_SUPPORT_API_KEY',
    'POSTHOG_SUPPORT_IDENTITY_SECRET',
    'PRAETORIUM_GITHUB_CLIENT_ID',
    'PRAETORIUM_GITHUB_CLIENT_SECRET',
    'STAGING_AUTH_SECRET',
    'SUPPORT_REPLY_WEBHOOK_SECRET',
    'TYPESAFE_API_KEY',
    'DOKPLOY_API_KEY',
  ]
  // Its value counts only until main-only holds PREVIEW_REGISTRY_PASSWORD, the name it is passed under.
  expect(outside).toEqual([
    ...compared.map((name) => `compare-secret-copies.yml repository: ${name}`),
    'dokploy-preview-deploy.yml deploy: GHCR_PULL_TOKEN',
  ])
})

it.each([
  ['another case', '${{ secrets.expo_token }}', ['EXPO_TOKEN']],
  ['an index', "${{ secrets['EXPO_TOKEN'] }}", ['EXPO_TOKEN']],
  ['the whole context', '${{ toJSON(secrets) }}', ['ALL OF THEM']],
  ['an expression after a string with braces', "${{ format('{{{0}}}', secrets.EXPO_TOKEN) }}", ['EXPO_TOKEN']],
  ["a repository secret's name", '${{ secrets.DOKPLOY_URL }}', []],
])('reads a secret named through %s', (_, expression, names) => {
  expect(readOutside({ with: { value: expression } })).toEqual(names)
})

// A workflow of this repository is read above; another repository's can change under its tag to name any secret it inherits.
it("hands another repository's workflow its secrets by name", () => {
  const inheriting = workflows.flatMap(({ file, jobs }) =>
    Object.entries(jobs)
      .filter(([, job]) => job.secrets === 'inherit' && !job.uses?.startsWith('./'))
      .map(([id]) => `${file} ${id}`),
  )
  expect(inheriting).toEqual([])
})
