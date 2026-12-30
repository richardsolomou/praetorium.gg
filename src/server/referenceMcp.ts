import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { requireMcpAuth } from '@better-auth/mcp'
import { DPOP_SIGNING_ALGORITHMS, parseAccessTokenAuthorization } from 'better-auth/oauth2'
import { instrumentReferenceMcp } from '../adapters/mcpAnalytics'
import { app } from './app'
import { referenceRateLimit } from './referenceApi'
import { PRAETORIUM_MCP_INSTRUCTIONS } from './referenceGuide'
import { ACCOUNT_MCP_SCOPES } from './accountMcp'
import { createAgentTools } from './createAgentTools'
import { ROSTER_READ_SCOPES, type PrivateRosterReader } from './rosterSources'
import { boundedBody } from './boundedBody'
import { agentInputMaxBytes, AGENT_INPUT_MAX_BYTES } from '../contracts/agentTools'
import { publicOrigin } from './origins'
import { absoluteAgentText } from './agentLinks'
import {
  referenceResources,
  rulesQuestionPrompt,
  rulesQuestionText,
  missionMatchupPrompt,
  missionMatchupText,
  promptMessages,
} from './referenceAgentContext'
import { agentSkills } from './agentSkills'
import { MCP_ACCOUNT_SCOPES } from '../shared/mcpConsent'

const RPC_OVERHEAD_BYTES = 8 * 1024

export async function handleReferenceMcp(request: Request) {
  if (request.method !== 'POST') return referenceMcpResponse(mcpError(405, -32000, 'Method not allowed.', { Allow: 'POST' }))
  const limited = referenceRateLimit(request)
  if (limited) return referenceMcpResponse(limited)
  // Without a token an account tool answers with a tool error carrying the sign-in challenge, so the session keeps its
  // public tools; only a token that fails verification gets the transport 401.
  if (request.headers.has('authorization')) {
    const { auth } = app()
    const resource = auth.mcpResource
    const protectedHandler = requireMcpAuth(
      auth,
      async (verified, claims) => {
        if (typeof claims.sub !== 'string' || typeof claims.client_id !== 'string') return revokedMcpResponse(resource)
        const scopes = typeof claims.scope === 'string' ? claims.scope.split(/\s+/) : []
        const importGrant = scopes.includes('mcp:manage') ? await auth.mcpTokenGrant(claims, 'mcp:manage') : null
        const canImport = Boolean(importGrant)
        const body = await boundedMcpBody(
          verified,
          canImport ? agentInputMaxBytes('import_collection') + RPC_OVERHEAD_BYTES : AGENT_INPUT_MAX_BYTES,
        )
        if ('error' in body) return body.error
        const scope = body.tool && Object.hasOwn(ACCOUNT_MCP_SCOPES, body.tool) ? ACCOUNT_MCP_SCOPES[body.tool] : undefined
        if (scope && !scopes.includes(scope)) return insufficientScopeResponse(verified, resource, scope, scopes)
        const grant = importGrant && scope === 'mcp:manage' ? importGrant : await auth.mcpTokenGrant(claims, scope)
        if (!grant) return revokedMcpResponse(resource)
        // Unawaited: the record never throws and the call need not wait on it.
        void auth.recordMcpUse(grant)
        // A public roster tool reads the caller's own private rosters only under a read grant the account still holds.
        const subject = claims.sub
        const reader = async () => (scopes.includes('mcp:read') && (await auth.mcpTokenGrant(claims, 'mcp:read')) ? subject : null)
        return serveMcp(verified, body.parsed, subject, reader, `mcp:${claims.client_id}`)
      },
      {
        resource,
        issuer: auth.issuer,
        // The keys are this server's own, and through the public address a rolling deploy can route the fetch to a
        // container that is not serving; Vite dev has no PORT and sits behind the local proxy.
        jwksUrl: process.env.PORT ? `http://127.0.0.1:${process.env.PORT}/api/auth/jwks` : new URL('/api/auth/jwks', auth.mcpResource).href,
        challengeScopes: [...MCP_ACCOUNT_SCOPES],
      },
    )
    try {
      return referenceMcpResponse(await protectedHandler(request))
    } catch (error) {
      if (!(error instanceof Error) || !/jwks/i.test(`${error.name} ${error.message}`)) throw error
      return referenceMcpResponse(
        mcpError(503, -32000, 'Sign-in could not be checked just now. Try again shortly.', { 'Retry-After': '5' }),
      )
    }
  }
  const body = await boundedMcpBody(request, AGENT_INPUT_MAX_BYTES)
  return referenceMcpResponse('error' in body ? body.error : await serveMcp(request, body.parsed, null))
}

function resourceMetadata(resource: string) {
  const url = new URL(resource)
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`
}

function revokedMcpResponse(resource: string) {
  return mcpError(401, -32000, 'MCP authorization is no longer active.', {
    'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadata(resource)}", error="invalid_token"`,
  })
}

// The challenge `requireMcpAuth` gives for `createInsufficientScopeError`, built here because the library recognises
// that error only by its own module's registry, and the server build bundles a second copy of that module. Unlike the
// library's, it asks for the held scopes too: clients request exactly the scopes it lists, and approving an app again
// replaces the scopes of its consent, so naming only the missing one would take away the access the player already gave.
function insufficientScopeResponse(request: Request, resource: string, scope: string, held: readonly string[]) {
  const asked = [...new Set([...held.filter(Boolean), scope])].join(' ')
  const description = `access token is missing required scope: ${scope}`
  const scheme = parseAccessTokenAuthorization(request.headers.get('authorization'))?.scheme
  const challenge =
    scheme === 'DPoP'
      ? `DPoP error="insufficient_scope", scope="${asked}", error_description="${description}", algs="${DPOP_SIGNING_ALGORITHMS.join(' ')}"`
      : `Bearer error="insufficient_scope", scope="${asked}", resource_metadata="${resourceMetadata(resource)}", error_description="${description}"`
  return mcpError(403, -32000, description, { 'WWW-Authenticate': challenge })
}

async function serveMcp(request: Request, parsed: unknown, userId: string | null, reader?: PrivateRosterReader, agent?: string) {
  const server = referenceMcpServer(userId, publicOrigin(request), reader, agent)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(request, { parsedBody: parsed })
  } finally {
    await server.close()
  }
}

async function boundedMcpBody(request: Request, limit: number): Promise<{ parsed: unknown; tool: string | null } | { error: Response }> {
  const bytes = await boundedBody(request, limit)
  const tooLarge = () => ({ error: mcpError(413, -32000, 'Request body is too large.') })
  if (bytes === null) return tooLarge()
  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    return { error: mcpError(400, -32700, 'Parse error: Invalid JSON') }
  }
  if (Array.isArray(parsed)) return { error: mcpError(400, -32600, 'JSON-RPC batches are not supported.') }
  const call =
    parsed && typeof parsed === 'object' && 'method' in parsed && parsed.method === 'tools/call' && 'params' in parsed
      ? parsed.params
      : null
  const tool = call && typeof call === 'object' && 'name' in call && typeof call.name === 'string' ? call.name : null
  if (bytes.length > AGENT_INPUT_MAX_BYTES && tool !== 'import_collection') return tooLarge()
  return { parsed, tool }
}

function referenceMcpResponse(response: Response) {
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Access-Control-Expose-Headers', 'WWW-Authenticate')
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const mcpError = (status: number, code: number, message: string, headers?: HeadersInit) =>
  Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers })

export function referenceMcpOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version, Authorization',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'WWW-Authenticate',
      'Cache-Control': 'no-store',
    },
  })
}

function referenceMcpServer(userId: string | null, origin: string, reader?: PrivateRosterReader, agent?: string) {
  const server = new McpServer({ name: 'praetorium-reference', version: '1.5.0' }, { instructions: PRAETORIUM_MCP_INSTRUCTIONS })
  const tools = createAgentTools(userId, reader, agent)
  tools.registerMcp(server, origin, {
    scopes: ACCOUNT_MCP_SCOPES,
    optionalScopes: ROSTER_READ_SCOPES,
    challenge: `Bearer resource_metadata="${resourceMetadata(app().auth.mcpResource)}", error="insufficient_scope", error_description="Sign in to Praetorium to use this tool"`,
  })

  for (const resource of referenceResources) {
    const metadata = { title: resource.title, description: resource.description, mimeType: resource.mimeType }
    server.registerResource(resource.name, resource.uri, metadata, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: resource.mimeType, text: absoluteAgentText(await resource.read(), origin) }],
    }))
  }
  server.registerPrompt(rulesQuestionPrompt.name, rulesQuestionPrompt, async (input) => promptMessages(rulesQuestionText(input)))
  server.registerPrompt(missionMatchupPrompt.name, missionMatchupPrompt, async (input) => promptMessages(missionMatchupText(input)))
  for (const skill of agentSkills)
    server.registerPrompt(skill.name, { title: skill.title, description: skill.description }, async () => promptMessages(skill.body))
  instrumentReferenceMcp(server, tools.names(), userId)
  return server
}
