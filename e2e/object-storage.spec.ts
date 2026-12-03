import { expect, test } from './test'
import { signUp, uniqueName, uploadAvatar } from './account'
import { baseURL } from './stackEnv'
import { productSql } from './storage'

test('a local profile upload is readable through the Node object route', async ({ page, request }) => {
  const name = uniqueName('R2 avatar')
  await signUp(page, name)
  await uploadAvatar(page)
  const [player] = await productSql<{ image: string | null }>`SELECT image FROM "user" WHERE name = ${name} LIMIT 1`
  if (!player?.image) throw new Error('Uploaded profile image is missing')
  expect(player?.image).toMatch(new RegExp(`^${baseURL}/avatars/[0-9a-f]{64}\\.jpg$`))
  const response = await request.get(player.image)
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('image/jpeg')
})
