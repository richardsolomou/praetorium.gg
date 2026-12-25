import { isNativeAuthCallback } from '../../src/contracts/nativeAuth'

/** An ordinary page opens at once; the sign-in callback waits for its saved proof. */
export async function initialLaunch<T>(
  url: string | null,
  pendingAuth: Promise<T>,
  openPage: (url: string | null) => void,
  resumeAuth: (url: string | null, pendingAuth: T) => Promise<void>,
) {
  if (!url || !isNativeAuthCallback(url)) openPage(url)
  await resumeAuth(url, await pendingAuth)
}

export function incomingLink(url: string, openPage: (url: string) => void, finishSignIn: (url: string) => void) {
  if (isNativeAuthCallback(url)) finishSignIn(url)
  else openPage(url)
}
