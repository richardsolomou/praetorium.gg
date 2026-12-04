import { expect, test } from './test'
import { signUp, waitForRosterSave } from './account'
import { seedRoster } from './storage'

test('resets a saved choice the current rules no longer offer', async ({ page }) => {
  const { email } = await signUp(page, 'Stale choice')
  const { id, operator } = await seedRoster(email, {
    name: 'Stale Scouts',
    catalogueId: 'mfm-1-6~470a-6daa-9014-12df',
    detachmentId: JSON.stringify(['9d23-833a-17cb-2d7d']),
    disposition: 'priority-assets',
    limit: 1000,
    picks: JSON.stringify([{ entryId: '3c0a-10a9-8f84-26a3', models: 5, choices: { 'retired-group': 'retired-option' } }]),
  })
  // Opened straight from its address, so the edit can land before this device has downloaded the roster.
  await page.goto(`/rosters/${id}`)
  const error = page.getByRole('listitem').filter({ hasText: 'Scout Squad: a saved choice is no longer available' })
  await expect(error).toBeVisible()
  await waitForRosterSave(page, () => error.getByRole('button', { name: 'Reset options', exact: true }).click())
  await expect(error).toHaveCount(0)
  await page.reload()
  await expect(error).toHaveCount(0)
  const [saved] = JSON.parse((await operator.roster(id))?.picks ?? '[]') as { models?: number; choices?: Record<string, string> }[]
  expect(saved?.choices?.['retired-group']).toBeUndefined()
  expect(saved?.models).toBe(5)
})
