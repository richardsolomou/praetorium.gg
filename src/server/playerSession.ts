import { getRequest } from '@tanstack/react-start/server'
import { app } from './app'
import { SIGN_IN_REQUIRED } from '../core/session'

type Player = {
  id: string
  name: string
  image: string | null
  colour: string | null
  email: string
  emailVerified: boolean
  role: 'admin' | 'user'
  twoFactorEnabled: boolean
  impersonatedBy: string | null
}

/**
 * Who is asking, resolved once per request: every owned read on a page asks, and the answer cannot
 * change inside one request. Keyed weakly by the request, so no answer outlives or leaks across requests.
 */
const resolved = new WeakMap<Request, Promise<{ player: Player; sessionId: string } | null>>()

function signedIn(request: Request) {
  const held = resolved.get(request)
  if (held) return held
  const asking = app()
    .auth.api.getSession({ headers: request.headers })
    .then((session) =>
      session
        ? {
            player: {
              id: session.user.id,
              name: session.user.name,
              image: session.user.image ?? null,
              colour: session.user.colour ?? null,
              email: session.user.email,
              emailVerified: session.user.emailVerified,
              role: session.user.role === 'admin' ? ('admin' as const) : ('user' as const),
              twoFactorEnabled: session.user.twoFactorEnabled ?? false,
              impersonatedBy: session.session.impersonatedBy ?? null,
            },
            sessionId: session.session.id,
          }
        : null,
    )
    // A failed lookup must not be remembered as the answer for the rest of the request.
    .catch((error: unknown) => {
      resolved.delete(request)
      throw error
    })
  resolved.set(request, asking)
  return asking
}

export async function currentUser(request = getRequest()): Promise<Player | null> {
  return (await signedIn(request))?.player ?? null
}

/** The signed-in player and the id of the session the request signed in with, for what must end with that session. */
export async function requireSession(request = getRequest()) {
  const session = await signedIn(request)
  if (!session) throw new Response(SIGN_IN_REQUIRED, { status: 401 })
  return session
}

export async function currentUserId(request = getRequest()) {
  return (await currentUser(request))?.id ?? null
}

export async function requireUserId(request = getRequest()) {
  return (await requireUser(request)).id
}

/** Runs `work` for the signed-in player; a signed-out request gets `signedOut` instead. */
export async function forSignedIn<T>(signedOut: NoInfer<T>, work: (userId: string) => T | Promise<T>): Promise<T> {
  const userId = await currentUserId()
  return userId ? work(userId) : signedOut
}

export async function requireUser(request = getRequest()) {
  const user = await currentUser(request)
  if (!user) throw new Response(SIGN_IN_REQUIRED, { status: 401 })
  return user
}

export async function requireAdmin(request = getRequest()) {
  const session = await app().auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
  if (!session) throw new Response(SIGN_IN_REQUIRED, { status: 401 })
  const authoritative = await app().service.userById(session.user.id)
  if (authoritative?.role !== 'admin' || session.session.impersonatedBy) throw new Response('admin access required', { status: 403 })
  return authoritative.id
}
