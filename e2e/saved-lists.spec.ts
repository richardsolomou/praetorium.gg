import { expect, test } from './test'
import { signUp } from './account'
import { productSql, userIdFor } from './storage'

test('removing a saved list from a full page keeps keyboard focus on the next list', async ({ page }) => {
  const { email } = await signUp(page, 'Saved focus')
  const userId = await userIdFor(email)
  const now = Date.now()
  // Lists whose source never existed come back as rows the player can only remove. There are more than a page holds, so
  // the refetch after a removal fills the first page back up and the row count stays the same.
  for (let index = 0; index < 30; index++) {
    const id = `gone-${String(index).padStart(2, '0')}`
    const listKey = `community:${id}`
    await productSql`
      INSERT INTO saved_lists (key, user_id, list_key, list, saved_at)
      VALUES (${JSON.stringify([userId, listKey])}, ${userId}, ${listKey}, ${JSON.stringify({ source: 'community', id })}, ${now - index})
    `
  }

  await page.goto('/rosters?view=saved')
  const rows = page.locator('[data-saved-unavailable]')
  const remove = (index: number) => rows.nth(index).getByRole('button', { name: 'Remove this list from Saved' })
  await expect(rows).toHaveCount(24)
  await expect(page.getByRole('button', { name: 'Show more saved lists' })).toBeVisible()

  await remove(2).focus()
  await page.keyboard.press('Enter')
  await expect
    .poll(
      async () => (await productSql`SELECT list_key FROM saved_lists WHERE user_id = ${userId} AND list_key = 'community:gone-02'`).length,
    )
    .toBe(0)
  await expect(rows).toHaveCount(24)
  await expect(remove(2)).toBeFocused()
})
