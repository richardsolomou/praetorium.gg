import { expect, type Page } from '@playwright/test'
import { NECRON_UNITS, seededRoster, signUp, startRoster } from '../../../e2e/account'
import { add } from '../../../e2e/builder.harness'
import { baseURL } from '../../../e2e/stackEnv'
import { guestDraft, productOperator, userIdFor } from '../../../e2e/storage'
import { PREVIEW_EMAIL, PREVIEW_PASSWORD, PREVIEW_USERS } from '../seedPreview/accounts'
import type { Viewer } from './options'

const newPlayer = (page: Page) => signUp(page, 'Aurelia')

/** Everyone but `player` is made anew for each size, so one size's walk leaves nothing behind for the next. */
export const viewers: Record<Viewer, (page: Page) => Promise<unknown>> = {
  /** The seeded player: games being set up, under way and finished, friends, groups and a library. */
  player: async (page) => {
    const data = { email: PREVIEW_EMAIL, password: PREVIEW_PASSWORD }
    const response = await page.request.post('/api/auth/sign-in/email', { data, headers: { origin: baseURL } })
    if (response.status() === 429) throw new Error('Too many sign-ins in the last minute; wait for one to pass')
    expect(response.ok(), 'the seeded player signed in').toBe(true)
  },
  new: newPlayer,
  /** One saved list and nothing else. */
  roster: async (page) => {
    await newPlayer(page)
    await seededRoster(page, {
      faction: 'Necrons',
      detachment: 'Awakened Dynasty',
      picks: [NECRON_UNITS.Immortals, NECRON_UNITS['Lokhust Destroyers']],
    })
  },
  /** One friend request to answer, one notice still unread and one already read. */
  notices: async (page) => {
    const { email } = await newPlayer(page)
    const operator = await productOperator()
    const userId = await userIdFor(email)
    const [asking, read, unread] = await Promise.all(
      [PREVIEW_USERS.rival, PREVIEW_USERS.ally, PREVIEW_USERS.opponent].map((address) => userIdFor(address)),
    )
    const now = Date.now()
    await operator.requestFriend(asking!, userId, now)
    const [stored] = await operator.storeNotices([{ kind: 'friend-accepted', actorId: read!, recipientIds: [userId] }], now - 86_400_000)
    await operator.markNoticesRead(userId, [stored![userId]!], now)
    await operator.storeNotices([{ kind: 'friend-accepted', actorId: unread!, recipientIds: [userId] }], now - 3_600_000)
  },
  /** A visitor whose browser holds a list they started. */
  draft: async (page) => {
    await startRoster(page, { disposition: 'Take and Hold' })
    const picker = page.getByLabel('Add a unit')
    if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await add(page, 'Necron Warriors')
    await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  },
}
