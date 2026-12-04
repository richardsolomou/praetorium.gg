import { expect, test } from './test'
import { addUnit, chooseRosterAction, seededRoster, setRosterAccess, signUp } from './account'

test('asks before grading a private roster and grades it once made public', async ({ page }) => {
  await signUp(page, 'Private roster grades')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Private roster grades' })
  await addUnit(page, 'Immortals')
  await setRosterAccess(page, 'Private', 'private')
  await chooseRosterAction(page, 'Grade this roster')
  const dialog = page.getByRole('dialog', { name: 'Roster grades', exact: true })
  await expect(dialog.getByRole('heading', { name: 'Make this roster public to grade it?' })).toBeVisible()
  await expect(dialog.getByRole('region', { name: 'Scores' })).toHaveCount(0)

  // Browser tests run without the AI keys, so a roster that reaches the assessment says the pilot is off.
  await dialog.getByRole('button', { name: 'Make public and grade' }).click()
  await expect(dialog.getByText('Built-in AI assessment is turned off on this server.')).toBeVisible()
})
