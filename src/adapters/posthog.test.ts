import { expect, it } from 'vitest'
import { deploymentHost, serverEventContext } from './posthog'

it.each([
  ['https://praetorium.gg', 'praetorium.gg'],
  ['https://pr-722.praetorium.gg/', 'pr-722.praetorium.gg'],
  ['http://127.0.0.1:4173', '127.0.0.1:4173'],
])('names the deployment at %s by its host', (url, host) => {
  expect(deploymentHost(url)).toBe(host)
})

it.each([undefined, '', 'not a url'])('names no deployment for %j', (url) => {
  expect(deploymentHost(url)).toBeUndefined()
})

it.each([
  ['with the deployment host', 'pr-722.praetorium.gg', { outcome: 'appended' }, { outcome: 'appended', $host: 'pr-722.praetorium.gg' }],
  ['that has no properties', 'praetorium.gg', undefined, { $host: 'praetorium.gg' }],
  ['not at all when the deployment is unknown', undefined, { outcome: 'appended' }, { outcome: 'appended' }],
])('labels a server event %s', (_case, host, properties, labelled) => {
  expect(serverEventContext(host)({ distinctId: 'player', event: 'roster_created', properties })?.properties).toEqual(labelled)
})
