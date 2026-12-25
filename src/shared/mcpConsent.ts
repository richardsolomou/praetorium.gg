export const MCP_ACCOUNT_SCOPES = ['mcp:read', 'mcp:write', 'mcp:manage'] as const
export type McpAccountScope = (typeof MCP_ACCOUNT_SCOPES)[number]

/**
 * TanStack Start flattens the thrown `Response` into a plain `Error` holding its body, so the body
 * is all the browser has to recognise a refusal by.
 */
export const MCP_CONSENT_REFUSALS = {
  expired: 'This authorization request has expired.',
  unknown_client: 'This app is no longer registered.',
} as const

type McpConsentRefusal = keyof typeof MCP_CONSENT_REFUSALS

export function mcpConsentRefusal(error: unknown): McpConsentRefusal | null {
  if (!(error instanceof Error)) return null
  const refusal = Object.entries(MCP_CONSENT_REFUSALS).find(([, message]) => message === error.message)
  return refusal ? (refusal[0] as McpConsentRefusal) : null
}
