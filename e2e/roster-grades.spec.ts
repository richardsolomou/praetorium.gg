import { expect, test } from './test'
import { addUnit, chooseRosterAction, seededRoster, setRosterAccess, signUp } from './account'

test('keeps private rosters out of the AI assessment pilot', async ({ page }) => {
  await signUp(page, 'Private roster grades')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Private roster grades' })
  await addUnit(page, 'Immortals')
  await setRosterAccess(page, 'Private', 'private')
  await chooseRosterAction(page, 'Grade this roster')
  const dialog = page.getByRole('dialog', { name: 'Roster grades', exact: true })
  await expect(dialog.getByText('Built-in AI grades are available for public rosters and tournament examples.')).toBeVisible()
  await expect(dialog.getByRole('region', { name: 'Scores' })).toHaveCount(0)
})
