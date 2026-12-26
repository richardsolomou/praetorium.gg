import { expect, it } from 'vitest'
import { crawlerRequestEvent } from './crawlerRequests'

const GPTBOT = 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)'
const DAY = new Date('2026-10-02T12:00:00Z')

function recorded(path: string, { headers = {}, method = 'GET', status = 200, durationMs = 0, now = DAY } = {}) {
  const request = new Request(`https://praetorium.gg${path}`, {
    method,
    headers: { 'user-agent': GPTBOT, 'x-forwarded-for': '203.0.113.7', ...headers },
  })
  return crawlerRequestEvent(request, status, durationMs, now)
}

it('records a datasheet read with the crawler it came from and how long it took', () => {
  expect(recorded('/factions/necrons/datasheets/overlord', { durationMs: 812.4 })?.properties).toMatchObject({
    $raw_user_agent: GPTBOT,
    $pathname: '/factions/necrons/datasheets/overlord',
    status_code: 200,
    duration_ms: 812,
  })
})

it('leaves the query string out of the recorded address', () => {
  expect(recorded('/rules/core-rules?q=movement')?.properties.$current_url).toBe('https://praetorium.gg/rules/core-rules')
})

it.each(['/battles/secret-token', '/rosters/abc123', '/users/someone', '/tournaments/token', '/invite/token', '/sign-in', '/_serverFn/x'])(
  'records nothing for %s, whose address can name a player or their data',
  (path) => {
    expect(recorded(path)).toBeNull()
  },
)

it.each([
  ['the public army listing, whose address names nobody', '/rosters?view=public&faction=necrons', 'GET'],
  ['a file crawlers read', '/llms.txt', 'GET'],
  ['a HEAD request', '/factions', 'HEAD'],
])('records a read of %s', (_case, path, method) => {
  expect(recorded(path, { method })).not.toBeNull()
})

it('records a read that failed', () => {
  expect(recorded('/factions', { status: 503 })?.properties.status_code).toBe(503)
})

it('records nothing for a request that is not a read', () => {
  expect(recorded('/factions', { method: 'POST' })).toBeNull()
})

it('cuts the referrer to its origin', () => {
  expect(recorded('/factions', { headers: { referer: 'https://www.google.com/search?q=praetorium' } })?.properties.$referrer).toBe(
    'https://www.google.com',
  )
})

it('sends no address and no location, and creates no person profile', () => {
  const properties = recorded('/factions')!.properties
  expect(properties).not.toHaveProperty('$ip')
  expect(properties).toMatchObject({ $geoip_disable: true, $process_person_profile: false })
})

it('gives one client one id within a day, told apart by its address and the day', () => {
  const id = recorded('/factions')!.distinctId
  expect(recorded('/rules')?.distinctId).toBe(id)
  expect(recorded('/factions', { now: new Date('2026-10-03T12:00:00Z') })?.distinctId).not.toBe(id)
  expect(recorded('/factions', { headers: { 'x-forwarded-for': '198.51.100.1' } })?.distinctId).not.toBe(id)
})
