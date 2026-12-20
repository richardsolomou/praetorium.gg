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
 * What the browser a shell from before the verified sign-in opens shows. That shell's provider sign-in handed its answer
 * to the `praetorium://auth` scheme, which another app could claim, so the server refuses it and the player updates.
 */
export function NativeAuthPage() {
  return (
    <main className="grid place-items-center p-6 text-center">
      <div className="max-w-sm part p-6">
        <h1 className="text-2xl">Update Praetorium to continue</h1>
        <p className="mt-3 text-sm text-dim">
          Update the app from the App Store or Google Play to sign in with a provider. Until then, close this window and sign in with your
          password, or reset it to set one.
        </p>
      </div>
    </main>
  )
}
