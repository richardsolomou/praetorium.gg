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
  .filter((file) => file.endsWith('.yml'))
  .map((file) => ({ file, ...(parse(readFileSync(new URL(file, directory), 'utf8')) as { env?: unknown; jobs: Record<string, Job> }) }))

const mainOnlySecrets = (value: unknown) =>
  [...JSON.stringify(value ?? null).matchAll(/secrets\.([A-Z0-9_]+)/g)]
    .map((match) => match[1]!)
    .filter((name) => !REPOSITORY_SECRETS.has(name))

const inMainOnly = (job: Job) => [job.environment, job.with?.environment, job.with?.['deploy-environment']].includes('main-only')

it('names a main-only secret only in a job that runs in main-only', () => {
  const outside = workflows.flatMap(({ file, env, jobs }) => [
    ...mainOnlySecrets(env).map((name) => `${file}: ${name}`),
    ...Object.entries(jobs)
      .filter(([, job]) => !inMainOnly(job))
      .flatMap(([id, job]) => mainOnlySecrets(job).map((name) => `${file} ${id}: ${name}`)),
  ])
  expect(outside).toEqual([])
})

// A workflow of this repository is read above; another repository's hides which secrets its jobs name.
it("runs another repository's workflow that inherits every secret in main-only", () => {
  const outside = workflows.flatMap(({ file, jobs }) =>
    Object.entries(jobs)
      .filter(([, job]) => job.secrets === 'inherit' && !job.uses?.startsWith('./') && !inMainOnly(job))
      .map(([id]) => `${file} ${id}`),
  )
  expect(outside).toEqual([])
})
