import type { Page, WebSocketRoute } from '@playwright/test'
import { expect, test } from './test'
import { discoverableRoster, renameRoster, seededRoster, setRosterAccess, signIn, signUp, uniqueName } from './account'
import { listen } from './realtime'
import { productOperator, userIdFor } from './storage'

// Neither page polls while its connection is up, so each change below reaches the other page only as a publication.

test('a list leaves a visitor’s discovery page as its owner makes it private', async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage()
  await signUp(owner, uniqueName('Live publisher'))
  const name = uniqueName('Live list')
  await discoverableRoster(owner, name)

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

/**
 * Holds a page's realtime socket shut until `open`, and drops it again with `drop`, as a weak connection would. `heard`
 * is everything the server sent since the last `open`.
 */
async function heldSocket(page: Page) {
  let held = true
  let heard = ''
  let live: WebSocketRoute | undefined
  await page.routeWebSocket(/\/connection\/websocket/, (socket) => {
    if (held) return void socket.close()
    live = socket
    const server = socket.connectToServer()
    server.onMessage((message) => {
      heard += String(message)
      socket.send(message)
    })
  })
  return {
    heard: () => heard,
    open: () => {
      heard = ''
      held = false
    },
    drop: async () => {
      held = true
      await live?.close()
    },
  }
}

test('changes made before a page connects, and while its connection is down, show once it is up', async ({ browser }) => {
  const library = await (await browser.newContext()).newPage()
  const account = await signUp(library, uniqueName('Missed changes'))
  const operator = await productOperator()
  const userId = await userIdFor(account.email)
  const before = uniqueName('Before')
  await seededRoster(library, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: before })
  const [{ id }] = (await operator.rostersByUser(userId)) as [{ id: string }]
  const rename = async (name: string) => {
    await operator.saveRoster({ ...(await operator.roster(id))!, userId, name, automaticName: false, now: Date.now() })
    return library.getByText(name)
  }

  const socket = await heldSocket(library)
  await library.goto('/rosters')
  await expect(library.getByText(before)).toBeVisible()
  const early = await rename(uniqueName('Early'))
  socket.open()
  await expect(early).toBeVisible()
  // Told what it missed, rather than rereading everything for want of an answer, which would show the rename too.
  expect(socket.heard()).toMatch(/"history":\{"publications":\[[^\]]*"rosters"/)

  await socket.drop()
  const away = await rename(uniqueName('Away'))
  // A later change of another kind must not hide the rename: a reconnect replays every signal, not only the last.
  await operator.signalPlayer(userId, 'favourites')
  socket.open()
  await expect(away).toBeVisible()
  expect(socket.heard()).toMatch(/"rosters"[^]*"favourites"/)
})

test('a visitor’s page is told what it missed before it connected', async ({ page }) => {
  const socket = await heldSocket(page)
  await page.goto('/')
  socket.open()
  await expect.poll(() => socket.heard().match(/"history":/g)?.length).toBe(2)
  expect(socket.heard()).not.toContain('"error"')
})

/**
 * What the live server answers when a page, on the token the app gives it, asks for a channel's history and to follow it:
 * the scopes the history names, or the code each is refused with. Asked over a socket of its own, since the app asks only
 * for its own channels.
 */
async function liveAnswers(page: Page, channel: string) {
  return page.evaluate(async (asked) => {
    const { token } = (await (
      await fetch('/api/realtime/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    ).json()) as { token: string }
    const socket = new WebSocket(`ws://${location.host}/connection/websocket`)
    await new Promise((resolve) => (socket.onopen = resolve))
    type Reply = { id?: number; error?: { code: number }; history?: { publications?: { data: { scopes?: string[] } }[] } }
    const reply = (id: number, command: object) =>
      new Promise<Reply>((resolve) => {
        socket.addEventListener('message', ({ data }) => {
          for (const line of String(data).split('\n').filter(Boolean))
            if ((JSON.parse(line) as Reply).id === id) resolve(JSON.parse(line) as Reply)
        })
        socket.send(JSON.stringify({ id, ...command }))
      })
    await reply(1, { connect: { token } })
    const { error, history } = await reply(2, { history: { channel: asked, limit: 100 } })
    const followed = await reply(3, { subscribe: { channel: asked } })
    socket.close()
    return {
      history: error ? error.code : (history?.publications ?? []).flatMap(({ data }) => data.scopes ?? []),
      follow: followed.error?.code,
    }
  }, channel)
}
const PERMISSION_DENIED = 103

test('the live server tells nobody but the player what changed on their own channel', async ({ browser }) => {
  const [owner, stranger, visitor] = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage()))
  const account = await signUp(owner, uniqueName('Channel owner'))
  await signUp(stranger, uniqueName('Channel stranger'))
  const channel = `user:${await userIdFor(account.email)}`
  await (await productOperator()).signalPlayer(channel.slice(5), 'collection')
  await Promise.all([owner, stranger, visitor].map((page) => page.goto('/factions')))

  // The owner's answer shows there is something to read, so a refusal is not an empty channel.
  await expect.poll(async () => (await liveAnswers(owner, channel)).history).toContain('collection')
  for (const page of [stranger, visitor])
    for (const asked of [channel, 'admin:users', 'battle:any'])
      expect(await liveAnswers(page, asked)).toEqual({ history: PERMISSION_DENIED, follow: PERMISSION_DENIED })
})
