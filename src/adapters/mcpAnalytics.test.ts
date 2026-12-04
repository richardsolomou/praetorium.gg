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

/** What a production server captures for one raw `tools/call` request to a tool that answers with `handler`. */
async function capturedFor(
  handler: () => Promise<CallToolResult>,
  {
    name = 'list_units',
    params = { arguments: {} },
    userId = null,
  }: { name?: string; params?: { arguments: unknown } & Record<string, unknown>; userId?: string | null } = {},
) {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    const server = new McpServer({ name: 'test', version: '1.0.0' })
    server.registerTool(name, { description: 'A tool.' }, handler)
    instrumentReferenceMcp(server, new Set([name]), userId)
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    await client.connect(clientTransport)
    // A request the SDK rejects answers with a JSON-RPC error, which is the server's answer too.
    const answer: unknown = await client
      .request({ method: 'tools/call', params: { name, ...params } }, CallToolResultSchema)
      .catch((error: unknown) => error)
    const events = capture.mock.calls.flatMap(([input]) =>
      input.event === '$mcp_initialize' ? [] : [{ event: input.event, distinctId: input.distinctId, properties: input.properties ?? {} }],
    )
    return Object.assign(events, { answer })
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
}

const declaredFailure = (text: string) => async () => ({
  content: [{ type: 'text' as const, text }],
  isError: true,
  _meta: { [TOOL_ERROR_TYPE_META]: 'not_found' },
})

it('records a signed-in caller as the account the web app identifies', async () => {
  const [call] = await capturedFor(async () => ({ content: [] }), { userId: 'account-1' })
  expect([call?.event, call?.distinctId, call?.properties.$process_person_profile]).toEqual(['$mcp_tool_call', 'account-1', undefined])
})

it('sends an exception without its message only for a failure no tool declared', async () => {
  const broken = await capturedFor(
    async () => {
      throw new TypeError('boom')
    },
    { name: 'broken' },
  )
  const missing = await capturedFor(declaredFailure('Not found.'), { name: 'missing' })
  const exceptions = [...broken, ...missing].filter(({ event: name }) => name === '$exception')
  expect(exceptions.map(({ properties }) => [properties.$mcp_tool_name, JSON.stringify(properties.$exception_list)])).toEqual([
    ['broken', expect.not.stringContaining('boom')],
  ])
})

it('records the text a declared failure gave the agent', async () => {
  const [call] = await capturedFor(declaredFailure('No faction is named Orks. Use one from list_factions.'))
  expect(call?.properties.$mcp_error_message).toBe('No faction is named Orks. Use one from list_factions.')
})

it('reports arguments the client sent as a string as its own bad request, not a server fault', async () => {
  const events = await capturedFor(async () => ({ content: [] }), { params: { arguments: '{"faction":"necrons"}' } })
  expect(events.map(({ event: name, properties }) => [name, properties.$mcp_error_type, properties.$mcp_error_issues])).toEqual([
    ['$mcp_tool_call', 'validation', ['invalid_type at params.arguments']],
  ])
})

it('masks every other field of a rejected request, keeping only where the protocol puts its own', async () => {
  const events = await capturedFor(async () => ({ content: [] }), { params: { arguments: {}, task: { ttl: 'private' } } })
  expect(events.map(({ event: name, properties }) => [name, properties.$mcp_error_type, properties.$mcp_error_issues])).toEqual([
    ['$mcp_tool_call', 'validation', ['invalid_type at params.*.*']],
  ])
})

it('keeps a protocol word in a rejected request only at its own place', () => {
  // As `@posthog/mcp` sends a request the SDK rejected: the zod-core class, its issues as the message, no tool response.
  const rejected = event('$mcp_tool_call')
  const issues = [
    { code: 'invalid_type', path: ['params', 'task', 'arguments'] },
    { code: 'invalid_type', path: ['params', 'arguments', 'name'] },
  ]
  Object.assign(rejected.properties, {
    $mcp_is_error: true,
    $mcp_error_type: '$ZodError',
    $mcp_error_message: JSON.stringify(issues, null, 2),
  })
  delete (rejected.properties as Partial<typeof rejected.properties>).$mcp_response
  expect(privateMcpEvent(rejected, tools)?.properties).toMatchObject({
    $mcp_error_type: 'validation',
    $mcp_error_issues: ['invalid_type at params.*.*', 'invalid_type at params.arguments.*'],
  })
})

it('sends nothing for a call to a tool the server never registered, whatever the client named it', async () => {
  const events = await capturedFor(async () => ({ content: [] }), { params: { name: 'player@example.com', arguments: {} } })
  expect([events.answer, [...events]]).toEqual([
    expect.objectContaining({
      isError: true,
      content: expect.arrayContaining([{ type: 'text', text: expect.stringContaining('Tool player@example.com not found') }]),
    }),
    [],
  ])
})

it('locates a validation failure inside a tool by codes and depth, never a value, message, field or record key', async () => {
  const events = await capturedFor(async () => {
    z.object({
      params: z.object({
        note: z.string().refine(() => false, 'private note text'),
        scores: z.record(z.string(), z.number()),
        _meta: z.number(),
      }),
    }).parse({ params: { note: 'secret-note', scores: { alice: 'w', a3f09c1d2e4b5f67: 'y', 'player@example.com': 'z' }, _meta: 'x' } })
    return { content: [] }
  })
  // `params._meta` is where a rejected request keeps its protocol keys; inside a tool it is masked like any other.
  const issues = ['custom at *.*', ...Array.from({ length: 3 }, () => 'invalid_type at *.*.*'), 'invalid_type at *.*']
  expect(events.map(({ event: name, properties }) => [name, properties.$mcp_error_type, properties.$mcp_error_issues])).toEqual([
    ['$mcp_tool_call', 'internal', issues],
    ['$exception', undefined, issues],
  ])
  expect(JSON.stringify(events)).not.toMatch(/private note text|secret-note|alice|a3f09c1d2e4b5f67|player@example\.com/i)
})

it('names the issues that arrived whole when `@posthog/mcp` cut a long ZodError message', async () => {
  const [call] = await capturedFor(async () => {
    z.array(z.object({ points: z.number() })).parse(Array.from({ length: 40 }, () => ({ points: 'private' })))
    return { content: [] }
  })
  expect(call?.properties.$mcp_error_issues).toEqual([0, 1, 2, 3, 4].map((index) => `invalid_type at ${index}.*`))
})

it('reads issues only from a thrown ZodError, never from other failures whose text looks like one', async () => {
  const text = '[{"code":"custom","path":["player@example.com"]}]'
  const thrown = await capturedFor(async () => {
    throw new Error(text)
  })
  const [refused] = await capturedFor(declaredFailure(text))
  expect(thrown.map(({ event: name, properties }) => [name, properties.$mcp_error_type, properties.$mcp_error_issues])).toEqual([
    ['$mcp_tool_call', 'internal', undefined],
    ['$exception', undefined, undefined],
  ])
  expect([refused?.properties.$mcp_error_issues, refused?.properties.$mcp_error_message]).toEqual([undefined, '[email]'])
})
