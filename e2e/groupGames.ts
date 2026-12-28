import { z } from 'zod'
import { GROUP_DOOR } from '../src/core/group'
import type { TableShape } from '../src/core/tableShape'
import { expect, type Locator, type Page } from './test'
import { retryUntilVisible, uniqueName } from './account'
import { productOperator } from './storage'

/** A group its owner made, with these members already in it. */
export async function groupFixture(ownerId: string, memberIds: readonly string[] = []) {
  const product = await productOperator()
  const token = crypto.randomUUID()
  await product.groupCommand(
    {
      op: 'create',
      id: crypto.randomUUID(),
      token,
      ownerId,
      name: uniqueName('Fixture group'),
      description: '',
      ...GROUP_DOOR,
      now: Date.now(),
    },
    z.unknown(),
  )
  for (const userId of memberIds) await product.groupCommand({ op: 'join', token, userId, now: Date.now() }, z.unknown())
  return token
}

/** A group's new hidden-list game, whose address is also its event's token. */
export async function hiddenListGameFixture(groupToken: string, ownerId: string, format: TableShape = '1v1') {
  const product = await productOperator()
  const [eventId, token] = [crypto.randomUUID(), crypto.randomUUID()]
  expect(
    await product.sealedEventCommand(
      {
        op: 'create-hidden-list-game',
        eventId,
        eventToken: token,
        groupToken,
        ownerId,
        format,
        rosterLimit: 2_000,
        now: Date.now(),
      },
      z.string().nullable(),
    ),
  ).toBeNull()
  return { eventId, token, path: `/groups/${groupToken}?game=${token}` }
}

/** Seals a saved roster from the group page's hidden-list game card, which also enters its player. */
export async function sealFromGroup(page: Page, game: Locator, rosterName: string) {
  await openSealChooser(page, game)
  const chooser = page.getByRole('dialog', { name: 'Seal a roster' })
  await chooser.locator(`[data-roster="${rosterName}"]`).click()
  await chooser.getByRole('button', { name: `Seal ${rosterName}` }).click()
  await expect(chooser).toBeHidden()
  await expect(game.getByRole('button', { name: 'Swap your list' })).toBeVisible()
}

export async function openSealChooser(page: Page, game: Locator) {
  await retryUntilVisible(page.getByRole('dialog', { name: 'Seal a roster' }), () =>
    game.getByRole('button', { name: /^(Seal|Swap) your list$/ }).click({ timeout: 1_000 }),
  )
}

export async function revealFromGroup(page: Page, game: Locator) {
  const confirm = page.getByRole('alertdialog', { name: 'Reveal every list?' })
  await retryUntilVisible(confirm, () => game.getByRole('button', { name: 'Reveal lists' }).click({ timeout: 1_000 }))
  await confirm.getByRole('button', { name: 'Reveal lists' }).click()
  await expect(confirm).toBeHidden()
}
