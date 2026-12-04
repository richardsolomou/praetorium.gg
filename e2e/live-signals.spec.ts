import { expect, test } from './test'
import { renameRoster, seededRoster, setRosterAccess, signIn, signUp, uniqueName } from './account'
import { listen } from './realtime'

// Neither page polls while its connection is up, so each change below reaches the other page only as a publication.

test('a list leaves a visitor’s discovery page as its owner makes it private', async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage()
  await signUp(owner, uniqueName('Live publisher'))
  const name = uniqueName('Live list')
  await seededRoster(owner, { faction: 'Necrons', detachment: 'Awakened Dynasty', name })

  const visitor = await (await browser.newContext()).newPage()
  const socket = listen(visitor)
  await visitor.goto(`/rosters?view=discover&q=${encodeURIComponent(name)}`)
  const card = visitor.locator(`[data-discovered-roster="${name}"]`)
  await expect(card).toBeVisible()
  await socket.connected

  await setRosterAccess(owner, 'Private', 'private')
  await expect(card).toHaveCount(0)
  expect(socket.heard(/^public:signals$/).map(({ data }) => data.scope)).toContain('rosters')
})

test('a list renamed on one device is renamed in the library open on another', async ({ browser }) => {
  const builder = await (await browser.newContext()).newPage()
  const account = await signUp(builder, uniqueName('Two devices'))
  const name = uniqueName('Before')
  await seededRoster(builder, { faction: 'Necrons', detachment: 'Awakened Dynasty', name })

  const library = await (await browser.newContext()).newPage()
  await signIn(library, account.email, account.password)
  await library.waitForURL('/')
  // Signing in reconnects with the account's token, and the library opens a socket of its own.
  const socket = listen(library)
  await library.goto('/rosters')
  await expect(library.getByText(name)).toBeVisible()
  await socket.connected

  const renamed = uniqueName('After')
  await renameRoster(builder, renamed)
  await expect(library.getByText(renamed)).toBeVisible()
  expect(socket.heard(/^user:/).flatMap(({ data }) => data.scopes as string[])).toContain('rosters')
})
