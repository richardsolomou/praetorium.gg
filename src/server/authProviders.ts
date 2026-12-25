import type { BetterAuthOptions } from 'better-auth'
import { SOCIAL_PROVIDERS } from '../authConfig'
import { appleCredentials } from './appleAuth'
import { verifiedNativePlatforms } from './nativeAttestation'
import { nativePlatform } from '../contracts/nativeBridge'
import { isNativeShellRequest, nativeSocialSignInOff } from './nativeSocialSignIn'

type AuthEnvironment = NodeJS.ProcessEnv

export function configuredAuthProviderOptions(
  environment: AuthEnvironment = process.env,
): NonNullable<BetterAuthOptions['socialProviders']> {
  const options: NonNullable<BetterAuthOptions['socialProviders']> = {}
  // A provider with only one of its pair throws, so a typo cannot hide its button.
  for (const provider of ['google', 'discord', 'github'] as const) {
    const name = provider.toUpperCase()
    const clientId = environment[`${name}_CLIENT_ID`]?.trim()
    const clientSecret = environment[`${name}_CLIENT_SECRET`]?.trim()
    if (Boolean(clientId) !== Boolean(clientSecret)) throw new Error(`${name}_CLIENT_ID and ${name}_CLIENT_SECRET must be set together`)
    if (clientId && clientSecret) options[provider] = { clientId, clientSecret }
  }
  const apple = appleCredentials(environment)
  if (apple) options.apple = async () => ({ clientId: apple.clientId, clientSecret: await apple.clientSecret() })
  return options
}

export function configuredAuthProviders(environment: AuthEnvironment = process.env) {
  const options = configuredAuthProviderOptions(environment)
  return SOCIAL_PROVIDERS.filter((provider) => Boolean(options[provider]))
}

/** The providers a sign-in page offers: none in a native app whose provider sign-in is switched off. */
export function offeredAuthProviders(userAgent: string | null, environment: AuthEnvironment = process.env) {
  const off = isNativeShellRequest(userAgent) && nativeSocialSignInOff(environment.NATIVE_SOCIAL_SIGN_IN_OFF).has(nativePlatform(userAgent))
  return off ? [] : configuredAuthProviders(environment)
}

/**
 * Whether the app this request came from can start a verified provider sign-in here: its attestation is configured and its
 * switch is not off. A shell that signs in only that way offers no providers otherwise.
 */
export function verifiedNativeSignIn(userAgent: string | null, environment: AuthEnvironment = process.env) {
  if (!isNativeShellRequest(userAgent)) return false
  const platform = nativePlatform(userAgent)
  return verifiedNativePlatforms(environment).has(platform) && !nativeSocialSignInOff(environment.NATIVE_SOCIAL_SIGN_IN_OFF).has(platform)
}

export function githubLinkConfigured(environment: AuthEnvironment = process.env) {
  return Boolean(configuredAuthProviderOptions(environment).github)
}
