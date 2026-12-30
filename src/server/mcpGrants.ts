import { getOAuthProviderApi, type OAuthClaimExtensionInput } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import { and, desc, eq, isNotNull, lt, or, sql } from 'drizzle-orm'
import type { JWTPayload } from 'jose'
import type { AppDatabase } from '../db/database'
import { mcpAuthorizationConsent, mcpClientUse, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '../db/oauthSchema'

type McpConnection = {
  id: string
  clientId: string
  name: string
  scopes: string[]
  createdAt: Date
  /** When the app last called the MCP server, to within five minutes; null when it has not since this was recorded. */
  lastUsedAt: Date | null
}

/** The consent that authorized an MCP call, which its use is recorded against. */
export type McpGrant = { consentId: string; userId: string; clientId: string }

/** The access-token claim naming the consent the token was issued under. */
export const MCP_CONSENT_CLAIM = 'consent_id'

const MCP_USE_PRECISION_MS = 5 * 60_000

export type McpConnectionEvent = 'mcp_connected' | 'mcp_disconnected'

type McpGrantHooks = {
  logFailure: (message: string, error: unknown) => Promise<void>
  captureConnection: (userId: string, event: McpConnectionEvent, clientId: string, scopes: string[]) => Promise<void>
}

/** The consents that let connected apps call the MCP server at `mcpResource`. */
export function mcpGrants(database: AppDatabase, mcpResource: string, { logFailure, captureConnection }: McpGrantHooks) {
  const grantedMcpResource = (resources: string[] | null) => Boolean(resources?.includes(mcpResource))

  const mcpConnectionsFor = async (userId: string): Promise<McpConnection[]> => {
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
      .filter(({ resources }) => grantedMcpResource(resources))
      .map(({ resources: _resources, name, ...row }) => ({ ...row, name: name || row.clientId }))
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
      await logFailure('MCP use record failed', error)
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
    await captureConnection(userId, 'mcp_disconnected', revoked.clientId, revoked.scopes)
  }

  return { mcpConnectionsFor, issuedMcpGrant, mcpGrant, mcpTokenGrant, recordMcpUse, revokeMcpConsent }
}
