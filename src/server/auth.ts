import { PLAYER_FIELDS } from '../core/playerFields'
import type { Account, GenericEndpointContext } from 'better-auth'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { decryptOAuthToken } from 'better-auth/oauth2'
import { admin, jwt, oneTimeToken, twoFactor } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { getOAuthProviderApi, type OAuthClaimExtensionInput } from '@better-auth/oauth-provider'
import type { JWTPayload } from 'jose'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { and, desc, eq, gt, isNotNull, lt, ne, or, sql } from 'drizzle-orm'
import type { AppDatabase } from '../db/database'
import { z } from 'zod'
import { authEmails, type EmailDelivery } from '../adapters/email'
import { PASSWORD_MIN_LENGTH, SOCIAL_PROVIDERS, type SocialAuthProvider } from '../authConfig'
import { account, deletedUser, schema, session as sessionTable, twoFactor as twoFactorTable, user } from '../db/authSchema'
import {
  mcpAuthorizationConsent,
  mcpClientUse,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  oauthSchema,
} from '../db/oauthSchema'
import type { AdminConnection, AdminSession } from '../admin'
import { APPLE_AUTH_ORIGIN, appleCredentials, revokeAppleToken } from './appleAuth'
import { configuredAuthProviderOptions } from './authProviders'
import { nativeSocialSignInOff } from './nativeSocialSignIn'
import { nativeAuthToken } from './nativeAuthToken'
import { databaseAppAttestKeys, nativeAttestation, type NativeAttestation } from './nativeAttestation'
import type { NativeSignInEvent } from './nativeSignInProgress'
import { trustedOrigins } from './origins'
import { MCP_ACCOUNT_SCOPES } from '../shared/mcpConsent'

type Environment = NodeJS.ProcessEnv

type AuthOptions = {
  environment: Environment
  email?: EmailDelivery
  deleteUserData: (userId: string) => Promise<void>
  /** Ends what an account's holder set up outside sign-in to keep reading it: its calendar link and notified devices. */
  endStandingAccess?: (userId: string) => Promise<void>
  /** Ends a player's live connections, so each reconnects only if a session still lets it; never throws. */
  disconnectUser?: (userId: string) => void
  /** Forgets what a session set up for its own device, such as push notifications, once the session has ended. */
  forgetSession?: (userId: string, sessionId: string) => Promise<void>
  storeSocialAvatar: (url: string) => Promise<string | null>
  updateProfile: (
    data: Record<string, unknown>,
  ) => Promise<{ ok: true; data: Record<string, unknown>; uploaded?: string } | { ok: false; error: string }>
  /** A picture a signed-in player has just uploaded for their own profile, as sent. */
  profilePictureUploaded?: (userId: string, image: string) => void
  /** Called after a player links GitHub, so their sponsorship shows before they leave the callback. */
  githubLinked?: () => Promise<void>
  /** Called after a player links Discord, so a supporter gets the Discord Supporter role without waiting for the hourly sync. */
  discordLinked?: () => void
  captureAuthentication?: (
    userId: string,
    event: 'account_created' | 'account_signed_in',
    properties: { method: string },
  ) => void | Promise<void>
  /** Called when a player adds a social sign-in to an account they already had. */
  captureSignInMethodAdded?: (userId: string, provider: SocialAuthProvider) => void | Promise<void>
  /** Called when a provider callback's state is gone; `answered` when it repeated a native callback whose answer was kept. */
  captureOAuthStateMissing?: (answered: boolean) => void | Promise<void>
  /** Called as a verified native sign-in moves on or is refused, with nothing that names the player or the device. */
  captureNativeSignIn?: (event: NativeSignInEvent) => void | Promise<void>
  /** Called when a player connects an MCP client to their account or a connection is revoked. */
  captureMcpConnection?: (userId: string, event: McpConnectionEvent, properties: { client: string; write: boolean }) => void | Promise<void>
  /** What proves a verified native start came from the real app; by default the App Attest and Play Integrity the environment configures. */
  nativeAttestation?: NativeAttestation
}

type McpConnectionEvent = 'mcp_connected' | 'mcp_disconnected'

export function createAuth(database: AppDatabase, secret: string, options: AuthOptions) {
  // Better Auth falls back to a public default secret unless NODE_ENV is production, which a build does not guarantee.
  if (import.meta.env?.PROD && !secret.trim())
    throw new Error('AUTH_SECRET is required in production; generate one with `openssl rand -base64 32`')
  // Recorded only once the product data is gone, so a restore never replays a deletion that did not happen.
  const deleteUserData = async (userId: string) => {
    await options.deleteUserData(userId)
    await database.insert(deletedUser).values({ id: userId, deletedAt: Date.now() }).onConflictDoNothing()
  }
  const environment = options.environment
  const authUrl = new URL('/api/auth', environment.APP_URL)
  const mcpResource = new URL('/mcp', environment.APP_URL).toString()
  const issuer = authUrl.toString()
  const alternateLoopbackOrigin =
    authUrl.hostname === '127.0.0.1' || authUrl.hostname === 'localhost'
      ? `${authUrl.protocol}//${authUrl.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}${authUrl.port ? `:${authUrl.port}` : ''}`
      : undefined
  const configuredApple = appleCredentials(environment)
  const emails = options.email ? authEmails(options.email) : undefined

  const createdAccounts = new WeakSet<GenericEndpointContext['context']>()
  const authenticationMethod = (context: Partial<Pick<GenericEndpointContext, 'path' | 'params' | 'body'>> | null) => {
    if (!context?.path) return null
    if (context.path === '/sign-up/email' || context.path === '/sign-in/email') return 'email'
    if (context.path.startsWith('/two-factor/verify-')) return 'two_factor'
    const provider = context.path.startsWith('/callback/')
      ? context.params?.id
      : context.path === '/sign-in/social'
        ? context.body?.provider
        : undefined
    return SOCIAL_PROVIDERS.find((method) => method === provider) ?? null
  }
  const captureAuthentication = async (
    userId: string,
    event: 'account_created' | 'account_signed_in',
    context: GenericEndpointContext | null,
  ) => {
    const method = authenticationMethod(context)
    if (!method || !options.captureAuthentication) return
    try {
      await options.captureAuthentication(userId, event, { method })
    } catch (error) {
      ;(await auth.$context).logger.error('Authentication analytics capture failed', error)
    }
  }

  const captureMcpConnection = async (userId: string, event: McpConnectionEvent, clientId: string, scopes: string[]) => {
    if (!options.captureMcpConnection) return
    try {
      const [client] = await database
        .select({ name: oauthClient.name })
        .from(oauthClient)
        .where(eq(oauthClient.clientId, clientId))
        .limit(1)
      await options.captureMcpConnection(userId, event, {
        client: (client?.name || clientId).slice(0, MCP_CLIENT_NAME_MAX),
        write: scopes.includes('mcp:write') || scopes.includes('mcp:manage'),
      })
    } catch (error) {
      ;(await auth.$context).logger.error('MCP connection analytics capture failed', error)
    }
  }

  // An administrator viewing as the player is not the player being active.
  const recordSeen = async (row: { userId?: string; updatedAt?: Date; impersonatedBy?: unknown }) => {
    if (!row.userId || !row.updatedAt || row.impersonatedBy) return
    await database.update(user).set({ lastSeenAt: row.updatedAt }).where(eq(user.id, row.userId))
  }

  const revokeAppleTokens = async (linked: { accessToken: string | null; refreshToken: string | null }) => {
    if (!configuredApple) return
    try {
      const context = (await auth.$context) as unknown as GenericEndpointContext['context']
      const refreshToken = linked.refreshToken ? await decryptOAuthToken(linked.refreshToken, context) : undefined
      const accessToken = linked.accessToken ? await decryptOAuthToken(linked.accessToken, context) : undefined
      const token = refreshToken
        ? { token: refreshToken, type: 'refresh_token' as const }
        : accessToken
          ? { token: accessToken, type: 'access_token' as const }
          : undefined
      if (token) await revokeAppleToken(configuredApple, token)
    } catch (error) {
      ;(await auth.$context).logger.error('Apple token revocation failed before account removal', error)
    }
  }

  const revokeAppleUser = async (userId: string) => {
    const [linked] = await database
      .select({ accessToken: account.accessToken, refreshToken: account.refreshToken })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'apple')))
      .limit(1)
    if (linked) await revokeAppleTokens(linked)
  }

  /**
   * A verification link proves only who reads the mailbox. Anyone can sign up with somebody else's address, so the link
   * counts only in a browser signed in to that account: otherwise its reader would bless a password they never chose.
   */
  const requireOwnSession = async (userId: string, request: Request | undefined) => {
    const session = request ? await auth.api.getSession({ headers: request.headers }) : null
    if (session?.user.id === userId) return
    if (!request || session)
      throw new APIError('FORBIDDEN', { message: 'Sign in to the account this link was sent to, then open it again.' })
    const link = new URL(request.url)
    throw new APIError('FOUND', undefined, { location: `/sign-in?${new URLSearchParams({ next: link.pathname + link.search })}` })
  }

  /**
   * Resetting a password proves who reads the mailbox, so it verifies the address. Whoever signed up with it before
   * that may have been somebody else, so every other way they left into the account goes: linked sign-ins, two-factor,
   * connected apps, the calendar link and notified devices. Sessions end with the reset itself.
   */
  const claimUnverifiedAccount = async (reset: { id: string; emailVerified: boolean }) => {
    if (reset.emailVerified) return
    await database.transaction(async (transaction) => {
      await transaction.delete(account).where(and(eq(account.userId, reset.id), ne(account.providerId, 'credential')))
      await transaction.delete(twoFactorTable).where(eq(twoFactorTable.userId, reset.id))
      await transaction.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, reset.id))
      await transaction.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, reset.id))
      await transaction.delete(oauthConsent).where(eq(oauthConsent.userId, reset.id))
      await transaction.update(user).set({ emailVerified: true, twoFactorEnabled: false }).where(eq(user.id, reset.id))
    })
    await options.endStandingAccess?.(reset.id)
  }

  const rehostSocialAvatarOnSignUp = async (data: { image?: string | null }) => {
    if (!data.image) return
    const stored = await options.storeSocialAvatar(data.image)
    return { data: { ...data, image: stored } }
  }

  const applySocialAvatarIfMissing = async (created: Account, context: GenericEndpointContext | null) => {
    if (!SOCIAL_PROVIDERS.includes(created.providerId as (typeof SOCIAL_PROVIDERS)[number]) || !context) return
    const [existing] = await database.select({ image: user.image }).from(user).where(eq(user.id, created.userId)).limit(1)
    if (!existing || existing.image) return
    const provider = context.context.socialProviders.find((candidate) => candidate.id === created.providerId)
    if (!provider) return
    const info = await provider
      .getUserInfo({
        accessToken: created.accessToken ? await decryptOAuthToken(created.accessToken, context.context) : undefined,
        refreshToken: created.refreshToken ? await decryptOAuthToken(created.refreshToken, context.context) : undefined,
        idToken: created.idToken ?? undefined,
      })
      .catch(async (error: unknown) => {
        ;(await auth.$context).logger.error('Social profile lookup failed for avatar', error)
        return null
      })
    if (!info?.user.image) return
    const stored = await options.storeSocialAvatar(info.user.image)
    if (!stored) return
    const [updated] = await database.update(user).set({ image: stored }).where(eq(user.id, created.userId)).returning()
    if (updated) await (await auth.$context).internalAdapter.refreshUserSessions(updated)
  }

  const auth = betterAuth({
    database: drizzleAdapter(database, { provider: 'pg', schema: { ...schema, ...oauthSchema } }),
    secret,
    baseURL: environment.APP_URL?.trim() || undefined,
    emailAndPassword: {
      enabled: true,
      revokeSessionsOnPasswordReset: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      autoSignIn: true,
      requireEmailVerification: false,
      ...(emails ? { sendResetPassword: emails.sendResetPassword } : {}),
      onPasswordReset: ({ user: reset }) => claimUnverifiedAccount(reset),
    },
    emailVerification: {
      ...(emails ? { sendOnSignUp: true, sendVerificationEmail: emails.sendVerificationEmail } : {}),
      beforeEmailVerification: (unverified, request) => requireOwnSession(unverified.id, request),
    },
    socialProviders: configuredAuthProviderOptions(environment),
    account: {
      encryptOAuthTokens: true,
      accountLinking: { enabled: true, allowDifferentEmails: true },
    },
    user: {
      additionalFields: PLAYER_FIELDS,
      deleteUser: {
        enabled: true,
        beforeDelete: async (deleted) => {
          await revokeAppleUser(deleted.id)
          await deleteUserData(deleted.id)
        },
      },
    },
    disabledPaths: [
      // Nothing here reads a provider's tokens back, and whoever a sign-in was linked to by mistake could.
      '/get-access-token',
      '/refresh-token',
      '/unlink-account',
      '/admin/create-user',
      '/admin/set-user-password',
      '/admin/list-user-sessions',
      '/admin/revoke-user-session',
      '/admin/revoke-user-sessions',
      '/admin/set-role',
      '/admin/update-user',
      '/admin/remove-user',
      '/admin/ban-user',
      '/admin/unban-user',
      // These end or change a consent without the app's tokens; Connected apps revokes through `revokeMcpConsent` instead.
      '/oauth2/delete-consent',
      '/oauth2/update-consent',
    ],
    databaseHooks: {
      user: {
        create: {
          after: async (created, context) => {
            if (context) createdAccounts.add(context.context)
            await captureAuthentication(created.id, 'account_created', context)
          },
          before: async (data, context) => {
            // A player's name is public, so an email sign-up never falls back to part of the address.
            if (context?.path === '/sign-up/email' && !data.name?.trim()) throw new APIError('BAD_REQUEST', { message: 'Enter your name.' })
            return context?.path === '/sign-up/email' ? { data: { ...data, image: null } } : rehostSocialAvatarOnSignUp(data)
          },
        },
        update: {
          before: async (data, context) => {
            if (context?.path !== '/update-user') return
            const result = await options.updateProfile(data)
            if (!result.ok) throw new APIError('BAD_REQUEST', { message: result.error })
            const userId = context.context.session?.user.id
            if (result.uploaded && userId) options.profilePictureUploaded?.(userId, result.uploaded)
            return { data: result.data }
          },
        },
      },
      account: {
        create: {
          after: async (created, context) => {
            await applySocialAvatarIfMissing(created, context)
            const provider = SOCIAL_PROVIDERS.find((method) => method === created.providerId)
            // An account made in the same request as its player is how they signed up, not a method added later.
            if (provider && !(context && createdAccounts.has(context.context)))
              await Promise.resolve(options.captureSignInMethodAdded?.(created.userId, provider)).catch(async (error: unknown) =>
                (await auth.$context).logger.error('Authentication analytics capture failed', error),
              )
            if (created.providerId === 'github')
              await options
                .githubLinked?.()
                .catch(async (error: unknown) => (await auth.$context).logger.error('GitHub sponsor refresh failed after linking', error))
            if (created.providerId === 'discord') options.discordLinked?.()
          },
        },
      },
      session: {
        create: { after: async (created) => recordSeen(created) },
        update: { after: async (updated) => recordSeen(updated) },
        // Sign-out, revocation, a password reset and account deletion all end sessions through here.
        delete: {
          after: async (deleted) => {
            options.disconnectUser?.(deleted.userId)
            // Push targets already skip an ended session's device, so a failure here only leaves its row for later.
            await options
              .forgetSession?.(deleted.userId, deleted.id)
              .catch(async (error: unknown) => (await auth.$context).logger.error('Forgetting an ended session failed', error))
          },
        },
      },
    },
    rateLimit: {
      enabled: environment.AUTH_RATE_LIMIT !== 'off',
      storage: 'database',
      window: 60,
      max: 120,
      customRules: {
        '/sign-in/email': { window: 60, max: 20 },
        '/sign-up/email': { window: 60, max: 15 },
        '/request-password-reset': { window: 60, max: 5 },
        '/send-verification-email': { window: 60, max: 5 },
        '/admin/set-user-password': { window: 60, max: 10 },
        // Each Android start costs a call against Play Integrity's daily decode quota, so one address spends at most
        // 1,440 a day; a sign-in takes one start and at most two nonces.
        '/native-auth-token/verified/nonce': { window: 600, max: 20 },
        '/native-auth-token/verified/start': { window: 600, max: 10 },
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    advanced: {
      disableOriginCheck: false,
      useSecureCookies: (environment.APP_URL ?? '').startsWith('https://'),
      cookies: { state: { attributes: { sameSite: 'none' } } },
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'] },
    },
    trustedOrigins: (request) => [
      ...trustedOrigins(request),
      ...(request && configuredApple ? [APPLE_AUTH_ORIGIN] : []),
      ...(alternateLoopbackOrigin ? [alternateLoopbackOrigin] : []),
    ],
    plugins: [
      admin({ adminRoles: ['admin'], defaultRole: 'user', allowImpersonatingAdmins: false, impersonationSessionDuration: 60 * 60 }),
      oneTimeToken({ expiresIn: 3, storeToken: 'hashed' }),
      nativeAuthToken({
        signedIn: async (context, userId) => {
          if (!createdAccounts.has(context.context)) await captureAuthentication(userId, 'account_signed_in', context)
        },
        stateMissing: options.captureOAuthStateMissing,
        progressed: options.captureNativeSignIn,
        off: nativeSocialSignInOff(environment.NATIVE_SOCIAL_SIGN_IN_OFF),
        attestation: options.nativeAttestation ?? nativeAttestation(environment, databaseAppAttestKeys(database)),
      }),
      twoFactor({ issuer: 'Praetorium' }),
      // The OAuth provider signs its tokens with these keys and reads only the issuer from here.
      jwt({ jwks: { keyPairConfig: { alg: 'ES256' } }, jwt: { issuer } }),
      mcp({
        resource: mcpResource,
        loginPage: '/sign-in',
        consentPage: '/mcp-consent',
        scopes: ['openid', 'profile', 'offline_access', ...MCP_ACCOUNT_SCOPES],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Each access token names the consent it was issued under, which `mcpTokenGrant` then requires on every call.
        extensions: [
          {
            claims: {
              accessToken: async (issuance) => {
                const { user: holder, client, scopes } = issuance
                const mcpScopes = scopes.filter((scope) => MCP_ACCOUNT_SCOPES.some((granted) => granted === scope))
                const grant = holder ? await issuedMcpGrant(issuance, holder.id, client.clientId, mcpScopes) : null
                return grant ? { [MCP_CONSENT_CLAIM]: grant.consentId } : {}
              },
            },
          },
        ],
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
      {
        id: 'authentication-analytics',
        hooks: {
          after: [
            {
              matcher: (context) => Boolean(authenticationMethod(context)),
              handler: createAuthMiddleware(async (context) => {
                // Two-factor removes the password session while a challenge is pending.
                const confirmed = context.context.newSession
                if (!confirmed || createdAccounts.has(context.context)) return
                if (context.path.startsWith('/two-factor/') && context.context.session) return
                await captureAuthentication(confirmed.user.id, 'account_signed_in', context)
              }),
            },
            {
              matcher: (context) => context.path === '/oauth2/consent',
              handler: createAuthMiddleware(async (context) => {
                const body = consentBody.safeParse(context.body)
                const userId = context.context.session?.user.id
                if (!body.success || !body.data.accept || !userId || context.context.returned instanceof APIError) return
                const query = new URLSearchParams(body.data.oauth_query)
                const clientId = query.get('client_id')
                // An accepted consent can still redirect to sign in again without storing a grant.
                if (clientId && (await mcpGrant(userId, clientId)))
                  await captureMcpConnection(userId, 'mcp_connected', clientId, scopeList(body.data.scope ?? query.get('scope')))
              }),
            },
          ],
        },
      },
    ],
  })

  const roleOf = async (userId: string) =>
    (await database.select({ role: user.role }).from(user).where(eq(user.id, userId)).limit(1))[0]?.role

  const changeUserRole = async (actorId: string, targetId: string, role: 'admin' | 'user') => {
    if (actorId === targetId) return 'self' as const
    // Role changes take one lock, so two administrators demoting each other cannot both see the other still in place.
    const changed = await database.transaction(async (transaction) => {
      await transaction.execute(sql`select pg_advisory_xact_lock(hashtext('user-roles'))`)
      const [row] = await transaction
        .update(user)
        .set({ role })
        .where(
          and(
            eq(user.id, targetId),
            sql`exists (select 1 from "user" as actor where actor.id = ${actorId} and actor.role = 'admin')`,
            role === 'admin' ? undefined : sql`(${user.role} <> 'admin' or (select count(*) from "user" where role = 'admin') > 1)`,
          ),
        )
        .returning()
      return row
    })
    if (changed) {
      await (await auth.$context).internalAdapter.refreshUserSessions(changed)
      // The admin channel is granted per connection, so a changed role takes effect on reconnect.
      options.disconnectUser?.(changed.id)
      return 'changed' as const
    }
    if ((await roleOf(actorId)) !== 'admin') return 'forbidden' as const
    if (!(await roleOf(targetId))) return 'missing' as const
    return 'last-admin' as const
  }

  // Better Auth's own removal skips `beforeDelete`, which would leave the player's product data behind.
  const deleteUserAsAdmin = async (actorId: string, targetId: string) => {
    if (actorId === targetId) return 'self' as const
    if ((await roleOf(actorId)) !== 'admin') return 'forbidden' as const
    const target = await roleOf(targetId)
    if (!target) return 'missing' as const
    if (target === 'admin') return 'admin' as const
    await revokeAppleUser(targetId)
    await deleteUserData(targetId)
    await (await auth.$context).internalAdapter.deleteUser(targetId)
    return 'deleted' as const
  }

  // Tokens stay on the server: the admin page names a session by its id.
  const userSessions = async (userId: string): Promise<AdminSession[]> =>
    database
      .select({
        id: sessionTable.id,
        userAgent: sessionTable.userAgent,
        ipAddress: sessionTable.ipAddress,
        createdAt: sessionTable.createdAt,
        updatedAt: sessionTable.updatedAt,
        impersonatedBy: sessionTable.impersonatedBy,
      })
      .from(sessionTable)
      .where(and(eq(sessionTable.userId, userId), gt(sessionTable.expiresAt, new Date())))
      .orderBy(desc(sessionTable.updatedAt))
      .limit(50)

  const revokeUserSession = async (userId: string, sessionId: string) => {
    const [found] = await database
      .select({ token: sessionTable.token })
      .from(sessionTable)
      .where(and(eq(sessionTable.id, sessionId), eq(sessionTable.userId, userId)))
      .limit(1)
    if (!found) return false
    await (await auth.$context).internalAdapter.deleteSession(found.token)
    return true
  }

  const revokeAllUserSessions = async (userId: string) => (await auth.$context).internalAdapter.deleteUserSessions(userId)

  /** A rename goes through the same checks as a player's own; a picture can only be taken away. */
  const moderateProfile = async (userId: string, change: { name: string } | { image: null }) => {
    const checked = await options.updateProfile(change)
    if (!checked.ok) return checked
    const updated = await (await auth.$context).internalAdapter.updateUser(userId, checked.data)
    if (!updated) return { ok: false as const, error: 'The user does not exist.' }
    return { ok: true as const }
  }

  const markEmailVerified = async (userId: string) => {
    const [updated] = await database.update(user).set({ emailVerified: true }).where(eq(user.id, userId)).returning({ id: user.id })
    return Boolean(updated)
  }

  const emailOf = async (userId: string) =>
    (await database.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1))[0]?.email

  const sendVerificationEmailTo = async (userId: string) => {
    const email = await emailOf(userId)
    if (!email) return false
    await auth.api.sendVerificationEmail({ body: { email, callbackURL: '/profile?verified=true' } })
    return true
  }

  const sendPasswordResetTo = async (userId: string) => {
    const email = await emailOf(userId)
    if (!email) return false
    await auth.api.requestPasswordReset({ body: { email, redirectTo: '/reset-password' } })
    return true
  }

  const grantedMcpResource = (resources: string[] | null) => Boolean(resources?.includes(mcpResource))

  const mcpConnectionsFor = async (userId: string): Promise<AdminConnection[]> => {
    const rows = await database
      .select({
        id: oauthConsent.id,
        clientId: oauthConsent.clientId,
        name: oauthClient.name,
        scopes: oauthConsent.scopes,
        resources: oauthConsent.resources,
        createdAt: oauthConsent.createdAt,
        lastUsedAt: mcpClientUse.lastUsedAt,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      // A use row lives only as long as the consent that made the call, so it shows for the app under every consent the
      // player still holds for it, as two approvals at once can leave two. A row an older server wrote names no consent.
      .leftJoin(
        mcpClientUse,
        and(
          eq(mcpClientUse.userId, oauthConsent.userId),
          eq(mcpClientUse.clientId, oauthConsent.clientId),
          isNotNull(mcpClientUse.consentId),
        ),
      )
      .where(eq(oauthConsent.userId, userId))
      .orderBy(desc(oauthConsent.createdAt))
      .limit(100)
    return rows
      .filter((row) => grantedMcpResource(row.resources))
      .map(({ id, clientId, name, scopes, createdAt, lastUsedAt }) => ({
        id,
        clientId,
        name: name || clientId,
        scopes,
        createdAt,
        lastUsedAt,
      }))
  }

  const deleteAppleAccount = async (subject: string) => {
    const [linked] = await database
      .select({ userId: account.userId })
      .from(account)
      .where(and(eq(account.providerId, 'apple'), eq(account.accountId, subject)))
      .limit(1)
    if (!linked) return
    await deleteUserData(linked.userId)
    const context = await auth.$context
    await context.internalAdapter.deleteUser(linked.userId)
    await context.internalAdapter.deleteUserSessions(linked.userId)
  }

  /** The newest of the player's consents for the app that lets it call MCP with every one of `scopes`, or null. */
  const findMcpGrant = async (
    userId: string,
    clientId: string,
    scopes: readonly string[],
    consentId?: string,
  ): Promise<McpGrant | null> => {
    const rows = await database
      .select({ id: oauthConsent.id, resources: oauthConsent.resources, scopes: oauthConsent.scopes })
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.userId, userId),
          eq(oauthConsent.clientId, clientId),
          consentId === undefined ? undefined : eq(oauthConsent.id, consentId),
        ),
      )
      .orderBy(desc(oauthConsent.createdAt))
    const granted = rows.find((row) => grantedMcpResource(row.resources) && scopes.every((scope) => row.scopes.includes(scope)))
    return granted ? { consentId: granted.id, userId, clientId } : null
  }

  /**
   * The consent an access token being issued names, or null. Redeeming a code takes the newest of the player's consents
   * for the app that covers the token's scopes, as two approvals at once can leave two, and records it against the code.
   * Each refresh of that authorization's tokens names the same consent while it stands, still covers them and still lets
   * the app refresh, or fails, whatever other consent the app holds by then.
   */
  const issuedMcpGrant = async (
    { ctx, opts, grantType }: OAuthClaimExtensionInput,
    userId: string,
    clientId: string,
    scopes: readonly string[],
  ): Promise<McpGrant | null> => {
    const presented = (field: string) => {
      const value = (ctx.body as Record<string, unknown> | null | undefined)?.[field]
      return typeof value === 'string' ? value : undefined
    }
    // Better Auth stores codes and refresh tokens hashed, so a presented one is found by the key it was stored under.
    const storedKey = async (value: string, type: 'authorization_code' | 'refresh_token') =>
      getOAuthProviderApi(ctx, opts).hashToken(value, type)
    if (grantType === 'authorization_code') {
      const code = presented('code')
      const grant = code ? await findMcpGrant(userId, clientId, scopes) : null
      // The consent's foreign key refuses the row once the consent is gone, which fails the redemption.
      if (code && grant)
        await database
          .insert(mcpAuthorizationConsent)
          .values({ authorizationCodeId: await storedKey(code, 'authorization_code'), consentId: grant.consentId })
      return grant
    }
    if (grantType !== 'refresh_token') return null
    const token = presented('refresh_token')
    const [authorization] = token
      ? await database
          .select({ consentId: mcpAuthorizationConsent.consentId })
          .from(oauthRefreshToken)
          .innerJoin(mcpAuthorizationConsent, eq(mcpAuthorizationConsent.authorizationCodeId, oauthRefreshToken.authorizationCodeId))
          .where(
            and(
              eq(oauthRefreshToken.token, await storedKey(token, 'refresh_token')),
              eq(oauthRefreshToken.userId, userId),
              eq(oauthRefreshToken.clientId, clientId),
            ),
          )
          .limit(1)
      : []
    // Approving the app again without offline access updates its consent in place, which ends the refreshes it allowed.
    const grant = authorization ? await findMcpGrant(userId, clientId, [...scopes, 'offline_access'], authorization.consentId) : null
    if (!grant) throw new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'invalid refresh token' })
    return grant
  }

  /** The player's consent that lets the app call MCP, with `scope` when given, or null. */
  const mcpGrant = (userId: string, clientId: string, scope?: string) => findMcpGrant(userId, clientId, scope ? [scope] : [])

  /**
   * The consent an MCP access token was issued under, while it still lets the app call MCP with `scope`, or null. A
   * signed token outlives its consent, so every call checks that one consent: once it is revoked or an account recovery
   * removes it, the token fails even though the app may be approved again. A token that names no consent fails too, and
   * its app refreshes it or signs in again.
   */
  const mcpTokenGrant = (claims: JWTPayload, scope?: string) => {
    const { sub, client_id: clientId, [MCP_CONSENT_CLAIM]: consentId } = claims
    if (typeof sub !== 'string' || typeof clientId !== 'string' || typeof consentId !== 'string') return Promise.resolve(null)
    return findMcpGrant(sub, clientId, scope ? [scope] : [], consentId)
  }

  /**
   * Records that a connected app just called the MCP server under the given grant. A busy assistant calls many times a
   * minute, so the row moves only once its stored time is `MCP_USE_PRECISION_MS` old. Never throws: a lost record must
   * not fail the call.
   */
  const recordMcpUse = async ({ consentId, userId, clientId }: McpGrant, at = new Date()) => {
    try {
      // A row of another consent (an older server's write, before rows named theirs) moves at once. Writing a consent
      // that is gone, from a call that passed its check before a revoke or recovery, fails on its foreign key.
      await database
        .insert(mcpClientUse)
        .values({ userId, clientId, consentId, lastUsedAt: at })
        .onConflictDoUpdate({
          target: [mcpClientUse.userId, mcpClientUse.clientId],
          set: { consentId, lastUsedAt: at },
          setWhere: or(
            lt(mcpClientUse.lastUsedAt, new Date(at.getTime() - MCP_USE_PRECISION_MS)),
            sql`${mcpClientUse.consentId} is distinct from ${consentId}`,
          ),
        })
    } catch (error) {
      ;(await auth.$context).logger.error('MCP use record failed', error)
    }
  }

  // Ends every consent the player holds for the app with all its tokens; Better Auth's own consent endpoints are disabled.
  const revokeMcpConsent = async (userId: string, id: string) => {
    const revoked = await database.transaction(async (transaction) => {
      const [consent] = await transaction
        .select({ clientId: oauthConsent.clientId, scopes: oauthConsent.scopes })
        .from(oauthConsent)
        .where(and(eq(oauthConsent.id, id), eq(oauthConsent.userId, userId)))
        .limit(1)
      if (!consent) throw new Response('Connection not found.', { status: 404 })
      await transaction
        .delete(oauthRefreshToken)
        .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, consent.clientId)))
      await transaction
        .delete(oauthAccessToken)
        .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, consent.clientId)))
      await transaction.delete(oauthConsent).where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, consent.clientId)))
      await transaction.delete(mcpClientUse).where(and(eq(mcpClientUse.userId, userId), eq(mcpClientUse.clientId, consent.clientId)))
      return consent
    })
    await captureMcpConnection(userId, 'mcp_disconnected', revoked.clientId, revoked.scopes)
  }

  return Object.assign(auth, {
    mcpResource,
    issuer,
    changeUserRole,
    deleteUserAsAdmin,
    userSessions,
    revokeUserSession,
    revokeAllUserSessions,
    moderateProfile,
    markEmailVerified,
    sendVerificationEmailTo,
    sendPasswordResetTo,
    mcpConnectionsFor,
    deleteAppleAccount,
    revokeAppleTokens,
    mcpGrant,
    mcpTokenGrant,
    recordMcpUse,
    revokeMcpConsent,
  })
}

/** The consent that authorized an MCP call, which its use is recorded against. */
export type McpGrant = { consentId: string; userId: string; clientId: string }

/** The access-token claim naming the consent the token was issued under. */
const MCP_CONSENT_CLAIM = 'consent_id'

const MCP_CLIENT_NAME_MAX = 64
const MCP_USE_PRECISION_MS = 5 * 60_000

const consentBody = z.object({ accept: z.boolean(), scope: z.string().optional(), oauth_query: z.string().default('') })

const scopeList = (scope: string | null | undefined) => (scope ?? '').split(' ').filter(Boolean)
