import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { classifyAuthCallbackFailure } from '../../authFailures'
import { useAuthAction } from '../../useAuthAction'
import { posthog } from 'posthog-js'
import { useEffect, useRef, useState } from 'react'
import { peekGuestDraft, GUEST_PATH, requestGuestSave } from '../rosters/guestDraft'
import { listUnitCount } from '../../../core/attachedUnits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PASSWORD_MIN_LENGTH, SOCIAL_AUTH_PROVIDER_NAMES } from '../../../authConfig'
import { authClient, authRedirectUrl } from '../../authClient'
import { AuthMethodIcon } from './AuthMethodIcon'
import { captureAuthFailure } from './authFailureReason'
import { AuthAside } from './AuthAside'
import { AccountBenefits } from './AccountBenefits'
import { TwoFactorSignIn } from './TwoFactorSignIn'
import { requestNativeAuth, useGithubAuthAvailability, useNativeAuthRoute } from '../../nativeAuth'
import { signInOptionsQuery, verifiedNativeReader } from '../../queries'
import { useClientValue } from '../../useClientValue'
import { Problem } from '../../components/Problem'

const socialAuthErrorMessage = (error: string | undefined, passwordReset: boolean) => {
  if (!error) return undefined
  switch (classifyAuthCallbackFailure(error)) {
    case 'account_not_linked':
      // Nobody without a password could otherwise sign in with the "existing method". A reset gets them back in and
      // verifies the email; a provider that reports an unverified email still refuses to link until it is verified there.
      return passwordReset
        ? 'An account already uses this email. Sign in with its existing method, then link this provider from your profile. No password? Enter your email below and choose Forgot password? to set one.'
        : 'An account already uses this email. Sign in with its existing method, then link this provider from your profile.'
    default:
      return 'Could not sign in with this provider. Try again.'
  }
}

/**
 * An account is who you are here: battles, saved lists and every command in a log
 * point at it, and there is no other way to be anyone.
 */
export function SignInPage({ error, next, reset, join }: { error?: string; next?: string; reset?: boolean; join?: boolean }) {
  const { data: options } = useQuery(signInOptionsQuery())
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const guest = useClientValue(peekGuestDraft, null)
  const savingRoster = next === GUEST_PATH && Boolean(guest)
  const gateViewed = useRef(false)
  useEffect(() => {
    if (!savingRoster || gateViewed.current) return
    gateViewed.current = true
    posthog.capture('guest_roster_save_gate_viewed', {
      action: join ? 'create' : 'sign_in',
      unit_count: listUnitCount(guest!.draft.picks),
    })
  }, [savingRoster, guest, join])
  // An account already holds this email, so its way back in starts from the sign-in form, where Forgot password? is.
  const [joining, setJoining] = useState(Boolean(join) && classifyAuthCallbackFailure(error) !== 'account_not_linked')
  const [twoFactorPending, setTwoFactorPending] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [resetNeedsEmail, setResetNeedsEmail] = useState(false)
  const submit = useAuthAction()
  // Its own action, so a provider start that stalls leaves the email form and password reset usable. Using either one
  // abandons the pending start: its answer would redirect the page away from the email sign-in.
  const providerStart = useAuthAction()
  const pendingProviderStart = useRef<AbortController | null>(null)
  const abandonProviderStart = () => {
    pendingProviderStart.current?.abort()
    pendingProviderStart.current = null
    providerStart.clearError()
  }
  // The sign-up form has no Forgot password?, so the message only points there from the sign-in form.
  const callbackError = socialAuthErrorMessage(error, Boolean(options?.passwordReset) && !joining)
  // The callback does not say which provider failed, so it counts as social.
  useEffect(() => {
    if (error) captureAuthFailure(error, { method: 'social', action: join ? 'create' : 'sign_in' })
  }, [error, join])
  const githubAuthAvailable = useGithubAuthAvailability()
  const nativeRoute = useNativeAuthRoute()
  const providersHere = nativeRoute === 'browser' || nativeRoute === 'verified'
  const providers = providersHere ? (options?.providers.filter((provider) => provider !== 'github' || githubAuthAvailable) ?? []) : []
  // An app the server can't answer offers passwords alone, and says why. A player who only ever used a provider has no
  // password, and may not know the email their provider gave, so the note also names the website, where both are shown.
  const providerNote =
    !providersHere && options?.providers.length
      ? [
          nativeRoute === 'update' ? 'Update the app to continue with a provider.' : 'Provider sign-in isn’t available in this app.',
          joining
            ? 'You can create an account with your email.'
            : `Sign in with your password. No password? ${options.passwordReset ? 'Choose Forgot password?, or create one' : 'Create one'} in your account on praetorium.gg in a browser.`,
        ].join(' ')
      : null

  // Arriving signed in then saves the list without asking whose it is.
  const keepRoster = () => {
    if (savingRoster) requestGuestSave()
  }

  const authenticate = async () => {
    keepRoster()
    posthog.capture('account_authentication_started', {
      method: 'email',
      action: joining ? 'create' : 'sign_in',
      redirected: Boolean(next),
      ...(savingRoster ? { purpose: 'guest_roster' } : {}),
    })
    abandonProviderStart()
    const result = await submit.run(() =>
      joining
        ? authClient.signUp.email({
            email,
            password,
            name: name.trim(),
            callbackURL: '/profile?verified=true',
          })
        : authClient.signIn.email({ email, password }),
    )
    if (
      !result.error &&
      !joining &&
      'data' in result &&
      result.data &&
      'twoFactorRedirect' in result.data &&
      result.data.twoFactorRedirect
    ) {
      setTwoFactorPending(true)
      return
    }
    if (!result.error) {
      // A fresh load rather than a route change: the visitor's cache is still being read as the page leaves, and
      // refetching it under a route change cancels the reads the next page's loader waits on, looping its error boundary.
      window.location.replace(authRedirectUrl('data' in result ? result.data : null) || next || '/')
    } else {
      captureAuthFailure(result.error, { method: 'email', action: joining ? 'create' : 'sign_in' })
    }
  }

  const showBenefits = joining && !savingRoster
  return (
    <main className="grid w-full flex-1 md:grid-cols-2">
      <AuthAside heading="Your armies and battles, ready when you are." caption="Build. Plan. Play." />
      <section className="grid md:items-center">
        <div className="mr-auto w-full max-w-lg px-5 py-8 sm:p-8 lg:p-12">
          <h1 className="text-4xl leading-none">{savingRoster ? 'Save your roster' : joining ? 'Join Praetorium' : 'Welcome back'}</h1>
          {savingRoster || joining ? (
            <p className="mt-3 text-sm text-dim">
              {savingRoster
                ? 'Create a free account or sign in. Your roster will be saved to that account, then you will return to your army. Until saving succeeds, the draft stays on this device.'
                : 'Free, and you get:'}
            </p>
          ) : null}
          {showBenefits ? <AccountBenefits className="mt-2" /> : null}
          {savingRoster && guest ? (
            <Link
              to="/rosters/$id"
              params={{ id: guest.id }}
              className="mt-3 inline-block text-sm text-info underline underline-offset-2"
              onClick={() => posthog.capture('guest_roster_save_gate_interacted', { action: 'return_to_draft' })}
            >
              Back to your roster
            </Link>
          ) : null}
          {callbackError ? (
            <Problem className="mt-6 rounded-lg border border-destructive/40 bg-destructive/10 p-3">{callbackError}</Problem>
          ) : null}
          {reset ? (
            <output className="mt-6 block rounded-lg border border-achieved/40 bg-achieved/10 p-3 text-sm text-achieved">
              Sign in with your new password.
            </output>
          ) : null}
          {twoFactorPending ? (
            <TwoFactorSignIn
              onBack={() => setTwoFactorPending(false)}
              onSuccess={(redirectUrl) => window.location.replace(redirectUrl || next || '/')}
            />
          ) : (
            <>
              <form
                className="mt-8 space-y-4"
                onInvalidCapture={(event) => {
                  if (!savingRoster) return
                  const field = (event.target as HTMLInputElement).id
                  if (field === 'name' || field === 'email' || field === 'password')
                    posthog.capture('guest_roster_save_validation_failed', { field, action: joining ? 'create' : 'sign_in' })
                }}
                onSubmit={(event) => {
                  event.preventDefault()
                  void authenticate()
                }}
              >
                {joining ? (
                  <div className="space-y-2">
                    <Label htmlFor="name">Your name</Label>
                    <Input id="name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="nickname" required />
                  </div>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete={joining ? 'new-password' : 'current-password'}
                    minLength={PASSWORD_MIN_LENGTH}
                    required
                  />
                  {joining ? <p className="text-xs text-dim">At least {PASSWORD_MIN_LENGTH} characters.</p> : null}
                </div>
                <Button type="submit" className="h-11 w-full text-base" disabled={submit.busy}>
                  {savingRoster
                    ? joining
                      ? 'Create account and save roster'
                      : 'Sign in and save roster'
                    : joining
                      ? 'Create account'
                      : 'Sign in'}
                </Button>
                {submit.error || providerStart.error ? <Problem>{submit.error ?? providerStart.error}</Problem> : null}
                {!joining && options?.passwordReset ? (
                  <Button
                    variant="link"
                    className="h-auto p-0"
                    disabled={submit.busy}
                    onClick={async () => {
                      setResetSent(false)
                      submit.clearError()
                      abandonProviderStart()
                      if (!email) {
                        setResetNeedsEmail(true)
                        document.getElementById('email')?.focus()
                        return
                      }
                      const redirectTo = next ? `/reset-password?${new URLSearchParams({ next })}` : '/reset-password'
                      const result = await submit.run(() => authClient.requestPasswordReset({ email, redirectTo }))
                      if (!result.error) {
                        setResetSent(true)
                        posthog.capture('password_reset_requested')
                      }
                    }}
                  >
                    Forgot password?
                  </Button>
                ) : null}
                {resetSent ? <output className="block text-sm text-dim">If that account exists, a reset link has been sent.</output> : null}
                {resetNeedsEmail && !email ? <output className="block text-sm text-dim">Enter your email first.</output> : null}
              </form>

              <Button
                variant="outline"
                className="mt-4 h-11 text-base"
                onClick={() => {
                  if (savingRoster)
                    posthog.capture('guest_roster_save_gate_interacted', { action: joining ? 'switch_to_sign_in' : 'switch_to_create' })
                  setJoining((current) => !current)
                  setResetSent(false)
                  submit.clearError()
                  providerStart.clearError()
                }}
              >
                {joining ? 'I already have an account' : 'I need an account'}
              </Button>

              {providers.length ? (
                <div className="mt-6 space-y-2 border-t-2 border-runner pt-6">
                  {providers.map((provider) => (
                    <Button
                      key={provider}
                      variant="outline"
                      className="h-11 w-full text-base"
                      disabled={providerStart.busy || submit.busy}
                      onClick={async () => {
                        keepRoster()
                        posthog.capture('account_authentication_started', {
                          method: provider,
                          action: joining ? 'create' : 'sign_in',
                          redirected: Boolean(next),
                          ...(savingRoster ? { purpose: 'guest_roster' } : {}),
                        })
                        // A second click can land before the buttons disable; only the newest start may answer. The
                        // email form abandons it too, including while the shell's read below is still pending.
                        pendingProviderStart.current?.abort()
                        const start = new AbortController()
                        pendingProviderStart.current = start
                        // A read of whether the server verifies this app that fails, or that says it doesn't now, shows
                        // its message here, for a retry.
                        const native = await providerStart.run(async () => ({
                          data: await requestNativeAuth(
                            { action: 'sign-in', provider, next: next ?? '/', requestSignUp: joining },
                            verifiedNativeReader(queryClient),
                            start.signal,
                          ),
                        }))
                        if (start.signal.aborted) {
                          providerStart.clearError()
                          return
                        }
                        if (native.error || native.data) {
                          pendingProviderStart.current = null
                          return
                        }
                        const errorSearch = new URLSearchParams()
                        if (next) errorSearch.set('next', next)
                        if (joining) errorSearch.set('join', 'true')
                        const errorCallbackURL = errorSearch.size ? `/sign-in?${errorSearch}` : '/sign-in'
                        // Through an auth action so a request that never reaches the server shows a message instead of nothing.
                        submit.clearError()
                        const result = await providerStart.run(() =>
                          authClient.signIn.social({
                            provider,
                            callbackURL: next ?? '/',
                            errorCallbackURL,
                            requestSignUp: joining,
                            fetchOptions: { signal: start.signal },
                          }),
                        )
                        if (start.signal.aborted) {
                          providerStart.clearError()
                          return
                        }
                        pendingProviderStart.current = null
                        if (result.error) captureAuthFailure(result.error, { method: provider, action: joining ? 'create' : 'sign_in' })
                      }}
                    >
                      <AuthMethodIcon method={provider} />
                      Continue with {SOCIAL_AUTH_PROVIDER_NAMES[provider]}
                    </Button>
                  ))}
                </div>
              ) : providerNote ? (
                <p className="mt-6 border-t-2 border-runner pt-6 text-sm text-dim">{providerNote}</p>
              ) : null}
            </>
          )}
        </div>
      </section>
    </main>
  )
}
