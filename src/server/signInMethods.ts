import type { SocialAuthProvider } from '../authConfig'
import { app } from './app'
import { configuredAuthProviders } from './authProviders'

/**
 * Refuses the last usable method and a password that two-factor depends on; removing an Apple link also revokes Apple's
 * tokens, as Apple requires.
 */
export async function unlinkSignInMethod(userId: string, provider: 'credential' | SocialAuthProvider) {
  const instance = app()
  const result = await instance.repository.unlinkAccount(userId, provider, ['credential', ...configuredAuthProviders()])
  if (result.status === 'removed' && provider === 'apple') await instance.auth.revokeAppleTokens(result.account)
  return result.status
}
