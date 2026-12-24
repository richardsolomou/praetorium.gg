import * as AppIntegrity from '@expo/app-integrity'
import { requireOptionalNativeModule } from 'expo'
import * as Crypto from 'expo-crypto'
import * as WebBrowser from 'expo-web-browser'
import { Platform } from 'react-native'
import { APP_URL } from './navigation'
import { deleteSecureValue, getSecureValue, setSecureValue } from './secureStorage'
import { NATIVE_USER_AGENT } from './version'
import { verifiedAuthCapability, verifiedReturnUrl, type VerifiedAuthDevice } from './verifiedAuth'

const APP_ATTEST_KEY = 'praetorium.native-auth.app-attest-key'

const authTab = requireOptionalNativeModule<{
  isSupported(): boolean
  openAsync(url: string, host: string, path: string): Promise<string | null>
}>('PraetoriumAuthTab')

function authTabSupported() {
  try {
    return authTab?.isSupported() ?? false
  } catch {
    return false
  }
}

/** This shell's verified sign-in capability, fixed for the life of the process. */
export const VERIFIED_AUTH_CAPABILITY = verifiedAuthCapability({
  platform: Platform.OS,
  version: Platform.Version,
  appAttest: Platform.OS === 'ios' && AppIntegrity.isSupported,
  authTab: Platform.OS === 'android' && authTabSupported(),
})

export const verifiedAuthDevice: VerifiedAuthDevice = {
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  randomBytes: (count) => Crypto.getRandomBytes(count),
  sha256: async (data) => new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(data))),
  // No cookies and an explicit origin: the start is the app's own request, never the WebView's session.
  post: (path, body) =>
    fetch(new URL(path, APP_URL).toString(), {
      method: 'POST',
      credentials: 'omit',
      // The web view's own product token, so the server's events name the app version.
      headers: { 'content-type': 'application/json', origin: new URL(APP_URL).origin, 'user-agent': NATIVE_USER_AGENT },
      body: JSON.stringify(body),
    }),
  ...(Platform.OS === 'ios'
    ? {
        appAttest: {
          storedKey: () => getSecureValue(APP_ATTEST_KEY),
          storeKey: (keyId) => (keyId ? setSecureValue(APP_ATTEST_KEY, keyId) : deleteSecureValue(APP_ATTEST_KEY)),
          generateKey: () => AppIntegrity.generateKeyAsync(),
          attestKey: (keyId, challenge) => AppIntegrity.attestKeyAsync(keyId, challenge),
          generateAssertion: (keyId, clientData) => AppIntegrity.generateAssertionAsync(keyId, clientData),
        },
      }
    : {
        playIntegrity: {
          prepare: (cloudProjectNumber) => AppIntegrity.prepareIntegrityTokenProviderAsync(cloudProjectNumber),
          request: (requestHash) => AppIntegrity.requestIntegrityCheckAsync(requestHash),
        },
      }),
}

/**
 * Opens the provider and waits for the verified return: iOS's authentication session on its https callback, or Android's
 * Auth Tab. Null when the person closed it; never a custom-scheme fallback.
 */
export async function openVerifiedAuth(url: string): Promise<string | null> {
  const returned = verifiedReturnUrl()
  if (Platform.OS === 'android') {
    if (!authTab) throw new Error('Auth Tab is unavailable')
    return authTab.openAsync(url, returned.host, returned.pathname)
  }
  const result = await WebBrowser.openAuthSessionAsync(url, returned.toString(), { preferUniversalLinks: true })
  return 'url' in result ? result.url : null
}
