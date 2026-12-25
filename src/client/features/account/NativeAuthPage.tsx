import { useEffect } from 'react'

/** What a browser shows at the verified return, which the app takes before it loads: nothing to collect, only a way back. */
export function NativeAuthReturnPage() {
  return (
    <main className="grid place-items-center p-6 text-center">
      <div className="max-w-sm part p-6">
        <h1 className="text-2xl">Return to Praetorium</h1>
        <p className="mt-3 text-sm text-dim">Close this window and go back to the app to finish signing in.</p>
      </div>
    </main>
  )
}

/**
 * What the browser shows when a shell from before the verified sign-in opens it, or an app copy saved before the cutover
 * does. The server answers that shell's provider sign-in no more, so the player updates or uses a password.
 *
 * A page from before the cutover can still arrive here with a one-time exchange token in the fragment, so it leaves the
 * address at once: copying this page's address then shares nothing.
 */
export function NativeAuthPage() {
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  }, [])
  return (
    <main className="grid place-items-center p-6 text-center">
      <div className="max-w-sm part p-6">
        <h1 className="text-2xl">Update Praetorium to continue</h1>
        <p className="mt-3 text-sm text-dim">
          Update the app from the App Store or Google Play to sign in with a provider. Until then, close this window and sign in with your
          password. If you have none, choose Forgot password? there to set one.
        </p>
      </div>
    </main>
  )
}
