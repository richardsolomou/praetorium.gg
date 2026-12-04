import { afterEach, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { PostHog } from 'posthog-node'
import { z } from 'zod'
import { TOOL_ERROR_TYPE_META, TOOL_OUTCOME_META } from '../contracts/agentTools'
import { instrumentReferenceMcp, privateErrorMessage, privateMcpEvent, userAgentClient } from './mcpAnalytics'

const tools = new Set(['search_reference'])

afterEach(() => vi.unstubAllEnvs())

const event = (name: string) => ({
  event: name,
  distinct_id: 'anonymous-session',
  timestamp: '2026-09-29T00:00:00Z',
  type: 'capture' as const,
  properties: {
    $mcp_source: 'posthog_mcp_analytics',
    $mcp_tool_name: 'search_reference',
    $mcp_duration_ms: 12,
    $mcp_is_error: false,
    $mcp_client_name: 'claude-ai',
    $mcp_llm_model: 'claude-opus-5-5',
    $mcp_input_keys: ['query'],
    $mcp_parameters: { query: 'private rules query' },
    $mcp_response: { text: 'private result' },
    $mcp_intent: 'private player question',
    $mcp_client_user_agent: 'private agent data',
    $ip: '192.0.2.1',
  },
})

it('keeps bounded MCP usage data without request or result content', () => {
  expect(privateMcpEvent(event('$mcp_tool_call'), tools)?.properties).toEqual({
    $mcp_source: 'posthog_mcp_analytics',
    $mcp_tool_name: 'search_reference',
    $mcp_duration_ms: 12,
    $mcp_is_error: false,
    $mcp_client_name: 'claude-ai',
    $mcp_llm_model: 'claude-opus-5-5',
    $mcp_input_keys: ['query'],
    $ip: null,
  })
})

it('keeps the bounded counts a result declares as its outcome', () => {
  const found = event('$mcp_tool_call')
  const response = { _meta: { [TOOL_OUTCOME_META]: { results: 0, filtered: true, query: 'private', 'Not a key': 1 } } }
  const properties = privateMcpEvent({ ...found, properties: { ...found.properties, $mcp_response: response } }, tools)?.properties ?? {}
  expect(Object.entries(properties).filter(([key]) => key.startsWith('outcome_'))).toEqual([
    ['outcome_results', 0],
    ['outcome_filtered', true],
  ])
})

it('drops non-MCP events', () => {
  expect(privateMcpEvent(event('$exception'), tools)).toBeNull()
})

// Shaped as `@posthog/mcp` sends listings: no tool name or arguments. A tools listing names what it advertised and
// carries no response when it holds only tools; a resources listing's response is the resources it returned.
const listing = (name: string, extra: Record<string, unknown>) => ({
  ...event(name),
  properties: {
    $mcp_source: 'posthog_mcp_analytics',
    $mcp_server_name: 'praetorium-reference',
    $mcp_client_name: 'claude-ai',
    $mcp_duration_ms: 3,
    $mcp_is_error: false,
    ...extra,
  },
})

it('drops the list events nothing reads', () => {
  const toolsList = listing('$mcp_tools_list', { $mcp_listed_tool_names: ['search_reference'] })
  const resourcesList = listing('$mcp_resources_list', {
    $mcp_response: { resources: [{ uri: 'praetorium://guide', name: 'praetorium-guide', mimeType: 'text/markdown' }] },
  })
  expect([privateMcpEvent(toolsList, tools), privateMcpEvent(resourcesList, tools)]).toEqual([null, null])
})

it('reports a failure no tool declared as internal rather than the error class', () => {
  const failure = event('$mcp_tool_call')
  Object.assign(failure.properties, { $mcp_is_error: true, $mcp_error_type: 'TypeError', $mcp_error_message: 'x is undefined' })
  expect(privateMcpEvent(failure, tools)?.properties.$mcp_error_type).toBe('internal')
})

it('drops the message of a failure no tool declared', () => {
  const failure = event('$mcp_tool_call')
  Object.assign(failure.properties, { $mcp_is_error: true, $mcp_error_message: 'x is undefined' })
  expect(privateMcpEvent(failure, tools)?.properties).not.toHaveProperty('$mcp_error_message')
})

it('keeps the declared failure text without addresses or secrets, bounded', () => {
  const message = privateErrorMessage(`Sent by player@example.com with ${'a'.repeat(40)} for ultramarines-2nd-company. ${'x '.repeat(200)}`)
  expect([message.slice(0, 64), message.length]).toEqual(['Sent by [email] with [secret] for ultramarines-2nd-company. x x ', 300])
})

it('names the client by the first product token of its User-Agent', () => {
  expect(userAgentClient('claude-user/1.0 (+https://www.anthropic.com)')).toEqual({ name: 'claude-user', version: '1.0' })
})

it('records a signed-in caller as the account the web app identifies', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    const server = new McpServer({ name: 'test', version: '1.0.0' })
    server.registerTool('search_reference', { description: 'Search.' }, async () => ({ content: [] }))
    instrumentReferenceMcp(server, tools, 'account-1')
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    await client.connect(clientTransport)
    await client.callTool({ name: 'search_reference', arguments: {} })

    const call = capture.mock.calls.find(([input]) => input.event === '$mcp_tool_call')?.[0]
    expect([call?.distinctId, call?.properties?.$process_person_profile]).toEqual(['account-1', undefined])
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
})

it('sends an exception without its message only for a failure no tool declared', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    for (const tool of ['broken', 'missing']) {
      const server = new McpServer({ name: 'test', version: '1.0.0' })
      server.registerTool('broken', { description: 'Breaks.' }, async () => {
        throw new TypeError('boom')
      })
      server.registerTool('missing', { description: 'Finds nothing.' }, async () => ({
        content: [{ type: 'text', text: 'Not found.' }],
        isError: true,
        _meta: { [TOOL_ERROR_TYPE_META]: 'not_found' },
      }))
      instrumentReferenceMcp(server, new Set(['broken', 'missing']), null)
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      await server.connect(serverTransport)
      const client = new Client({ name: 'test-client', version: '1.0.0' })
      await client.connect(clientTransport)
      await client.callTool({ name: tool, arguments: {} })
    }

    const exceptions = capture.mock.calls.flatMap(([input]) => (input.event === '$exception' ? [input.properties ?? {}] : []))
    expect(exceptions.map((properties) => [properties.$mcp_tool_name, JSON.stringify(properties.$exception_list)])).toEqual([
      ['broken', expect.not.stringContaining('boom')],
    ])
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
})

/** The events a production server captures for one raw `tools/call` request to a tool that runs `handler`. */
async function capturedFor(params: Record<string, unknown>, handler: () => Promise<CallToolResult>) {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    const server = new McpServer({ name: 'test', version: '1.0.0' })
    server.registerTool('list_units', { description: 'Lists units.', inputSchema: { faction: z.string() } }, handler)
    instrumentReferenceMcp(server, new Set(['list_units']), null)
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    await client.connect(clientTransport)
    await client.request({ method: 'tools/call', params: { name: 'list_units', ...params } }, CallToolResultSchema).catch(() => null)
    return capture.mock.calls.map(([input]) => ({ event: input.event, properties: input.properties ?? {} }))
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
}

it('reports arguments the client sent as a string as its own bad request, not a server fault', async () => {
  const events = await capturedFor({ arguments: '{"faction":"necrons"}' }, async () => ({ content: [] }))
  const call = events.find(({ event: name }) => name === '$mcp_tool_call')?.properties
  expect([call?.$mcp_error_type, call?.$mcp_error_issues, events.some(({ event: name }) => name === '$exception')]).toEqual([
    'validation',
    ['invalid_type at params.arguments'],
    false,
  ])
})

it('names the field an internal validation failure rejected, never the value or message', async () => {
  const events = await capturedFor({ arguments: { faction: 'necrons' } }, async () => {
    z.object({
      note: z.string().refine(() => false, 'private note text'),
      scores: z.record(z.string(), z.number()),
    }).parse({ note: 'secret-note', scores: { 'player@example.com': 'not a number' } })
    return { content: [] }
  })
  const issues = ['custom at note', 'invalid_type at scores.*']
  expect(
    events
      .filter(({ event: name }) => name !== '$mcp_initialize')
      .map(({ event: name, properties }) => [name, properties.$mcp_error_issues]),
  ).toEqual([
    ['$mcp_tool_call', issues],
    ['$exception', issues],
  ])
  expect(JSON.stringify(events)).not.toMatch(/private note text|secret-note|player@example\.com|not a number/)
})

it('records the text a declared failure gave the agent', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    const server = new McpServer({ name: 'test', version: '1.0.0' })
    server.registerTool('search_reference', { description: 'Finds nothing.' }, async () => ({
      content: [{ type: 'text', text: 'No faction is named Orks. Use one from list_factions.' }],
      isError: true,
      _meta: { [TOOL_ERROR_TYPE_META]: 'not_found' },
    }))
    instrumentReferenceMcp(server, tools, null)
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    await client.connect(clientTransport)
    await client.callTool({ name: 'search_reference', arguments: {} })

    const call = capture.mock.calls.find(([input]) => input.event === '$mcp_tool_call')?.[0]
    expect(call?.properties?.$mcp_error_message).toBe('No faction is named Orks. Use one from list_factions.')
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
})

it('names the issues that arrived whole when a long ZodError message was cut', () => {
  const units = z.array(z.object({ points: z.number() }))
  const message = units.safeParse(Array.from({ length: 40 }, () => ({ points: 'private' }))).error?.message ?? ''
  const failed = event('$mcp_tool_call')
  // `@posthog/mcp` cuts an error message to 2048 characters before `beforeSend` sees it.
  Object.assign(failed.properties, { $mcp_is_error: true, $mcp_error_message: message.slice(0, 2048) })
  expect(privateMcpEvent(failed, tools)?.properties.$mcp_error_issues).toEqual(
    [0, 1, 2, 3, 4].map((index) => `invalid_type at ${index}.points`),
  )
})
