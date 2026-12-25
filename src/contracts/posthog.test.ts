import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { defaultHost, hostVariable, postHogEnvironment, projectTokenVariable } from './posthog'

describe('bundledPostHog', () => {
  it('loads outside Vite, with PostHog off', () => {
    const module = JSON.stringify(new URL('posthog.ts', import.meta.url).href)
    const script = `const { bundledPostHog } = await import(${module}); process.stdout.write(String(bundledPostHog))`
    expect(execFileSync(process.execPath, ['--input-type=module', '--eval', script], { encoding: 'utf8' })).toBe('undefined')
  })
})

describe('postHogEnvironment', () => {
  it.each([{}, { projectToken: '  ', host: ' ' }])('stays off without a project token or host: %j', (environment) => {
    expect(postHogEnvironment(environment)).toBeUndefined()
  })

  it('refuses a host without a project token', () => {
    expect(() => postHogEnvironment({ host: 'https://eu.i.posthog.com' })).toThrow(
      `${projectTokenVariable} is required when ${hostVariable} is set`,
    )
  })

  it('uses the default host without a configured one', () => {
    expect(postHogEnvironment({ projectToken: ' phc_test ' })?.host).toBe(defaultHost)
  })

  it.each([
    ['US Cloud', 'https://us.i.posthog.com', 'https://us.posthog.com', 'https://us-assets.i.posthog.com'],
    ['EU Cloud', 'https://eu.i.posthog.com', 'https://eu.posthog.com', 'https://eu-assets.i.posthog.com'],
    ['a self-hosted instance', 'https://posthog.example.com', 'https://posthog.example.com', 'https://posthog.example.com'],
  ])('derives the hosts of %s, with or without a trailing slash', (_, host, uiHost, assetsHost) => {
    const derived = { projectToken: 'phc_test', host, uiHost, assetsHost }
    expect([host, `${host}/`].map((configured) => postHogEnvironment({ projectToken: 'phc_test', host: configured }))).toEqual([
      derived,
      derived,
    ])
  })

  it.each(['file:///tmp/posthog', 'https://user:secret@posthog.example.com', 'https://posthog.example.com/?token=1', 'posthog'])(
    'rejects %s as a host',
    (host) => {
      expect(() => postHogEnvironment({ projectToken: 'phc_test', host })).toThrow(
        `${hostVariable} must be an HTTP URL without credentials, query, or fragment`,
      )
    },
  )
})
