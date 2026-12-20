import { hash, randomBytes, randomUUID } from 'node:crypto'
import { expect, test } from './test'
import { nativeAuthCompletionScript, nativeAuthConsumeScript, nativeAuthExchangeScript } from '../mobile/src/nativeAuth'
import { signUpThroughForm, uniqueName } from './account'
import { baseURL } from './stackEnv'
import { nativeSignInProof, productSql, userIdNamed } from './storage'

test('a native proof signs the WebView in and survives its final reload', async ({ browser }) => {
  const systemPage = await (await browser.newContext()).newPage()
  const name = uniqueName('Native auth')
  await signUpThroughForm(systemPage, name)

  const playerId = await userIdNamed(name)
  await productSql`INSERT INTO account (id, "accountId", issuer, "providerId", "userId", "createdAt", "updatedAt") VALUES (${randomUUID()}, ${randomUUID()}, 'https://accounts.google.com', 'google', ${playerId}, now(), now())`

  const verifier = randomBytes(32).toString('base64url')
  const challenge = hash('sha256', verifier, 'base64url')
  const exchange = await nativeSignInProof(playerId, { challenge, next: '/rosters', provider: 'google' })
  await systemPage.context().close()

  const callback = {
    kind: 'success' as const,
    action: 'sign-in' as const,
    provider: 'google' as const,
    next: '/rosters',
    challenge,
    verifier,
    ...exchange,
  }
  const messages: string[] = []
  const webViewContext = await browser.newContext({ bypassCSP: true })
  await webViewContext.exposeBinding('postNativeMessage', (_source, message: string) => {
    messages.push(message)
  })
  await webViewContext.addInitScript({
    content: `window.PraetoriumNative = { bridgeVersion: 3 };
window.ReactNativeWebView = { postMessage: (message) => window.postNativeMessage(message) };
${nativeAuthCompletionScript(baseURL)}`,
  })
  const webView = await webViewContext.newPage()
  await webView.goto('/sign-in')
  await expect(webView.getByRole('heading', { name: 'Welcome back' })).toBeVisible()

  await webView.evaluate((script) => {
    window.eval(script)
  }, nativeAuthExchangeScript(callback))

  await webView.waitForURL(`${baseURL}/rosters`)
  await expect(webView.getByRole('button', { name: `Account menu for ${name}` })).toBeVisible()
  await expect
    .poll(() => messages.map((message) => JSON.parse(message) as unknown))
    .toContainEqual({ version: 2, type: 'native-auth-result', id: exchange.id, ok: true, retryable: false })

  const consumed = webView.waitForResponse((response) => response.url().endsWith('/api/auth/native-auth-token/consume'))
  await webView.evaluate((script) => {
    window.eval(script)
  }, nativeAuthConsumeScript(callback))
  expect((await consumed).status()).toBe(200)
  await expect(webView.getByRole('button', { name: `Account menu for ${name}` })).toBeVisible()
  await webViewContext.close()
})

test('the page an older shell opens asks the player to update, and hands nothing to the custom scheme', async ({ page }) => {
  const asked = { action: 'sign-in', bridge: '3', challenge: 'c'.repeat(43), next: '/rosters', provider: 'google' }
  const answer = { id: 'i'.repeat(32), token: 't'.repeat(43) }
  // No app answers the scheme here, so any address the page asks to go to is read from the browser itself.
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Page.enable')
  const sent: string[] = []
  devtools.on('Page.frameRequestedNavigation', (event) => sent.push(event.url))
  for (const address of [
    `/native-auth?${new URLSearchParams(asked)}`,
    `/native-auth?${new URLSearchParams({ ...asked, complete: 'true' })}#${new URLSearchParams(answer)}`,
  ]) {
    await page.goto(address)
    await expect(page.getByRole('heading', { name: 'Update Praetorium to continue' })).toBeVisible()
  }
  expect(sent.filter((url) => !url.startsWith(baseURL))).toEqual([])
})
