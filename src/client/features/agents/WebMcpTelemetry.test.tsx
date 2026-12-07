// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { AgentToolDescriptor } from '../../../contracts/agentTools'
import { WebMcp } from './WebMcp'
import type { ModelContext, WebMcpTool } from './registerWebMcp'

const descriptor: AgentToolDescriptor = {
  name: 'search_reference',
  title: 'Search reference',
  description: 'Search',
  inputSchema: {},
  readOnly: true,
  account: false,
}
const { capture, captureException, call } = vi.hoisted(() => ({
  capture: vi.fn(),
  captureException: vi.fn<(error: unknown) => void>(),
  call: vi.fn<(request: { signal: AbortSignal }) => Promise<string>>(),
}))
vi.mock('posthog-js', () => ({ posthog: { capture, captureException } }))
vi.mock('../../functions', () => ({
  browserAgentToolCatalog: async () => JSON.stringify([descriptor]),
  callBrowserAgentTool: call,
  prepareBrowserAgentTool: vi.fn(),
}))
vi.mock('../../queries', () => ({ meQuery: () => ({ queryKey: ['me'], queryFn: async () => null }) }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

async function withReadTool(run: (tool: WebMcpTool) => Promise<void>) {
  capture.mockClear()
  call.mockReset()
  const registered = deferred<{ tool: WebMcpTool } | { error: unknown }>()
  captureException.mockImplementation((error) => registered.resolve({ error }))
  const context: ModelContext = {
    registerTool: (tool) => registered.resolve({ tool }),
  }
  Object.defineProperty(document, 'modelContext', { value: context, configurable: true })
  const client = new QueryClient()
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <WebMcp />
        </QueryClientProvider>,
      )
    })
    const registration = await registered.promise
    if ('error' in registration) throw registration.error
    await run(registration.tool)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    captureException.mockReset()
    Reflect.deleteProperty(document, 'modelContext')
  }
}

it.each([
  ['success', false],
  ['error', true],
] as const)('reports a WebMCP tool answer with outcome %s and no contents', async (outcome, isError) => {
  await withReadTool(async (tool) => {
    const result = { content: [{ type: 'text', text: 'Private answer' }], isError }
    call.mockResolvedValueOnce(JSON.stringify(result))
    expect(await tool.execute({ query: 'Private query' })).toEqual(result)
    expect(capture.mock.calls).toEqual([['webmcp_tool_answered', { tool: 'search_reference', read_only: true, outcome }]])
  })
})

it('reports a WebMCP request failure without the error details', async () => {
  await withReadTool(async (tool) => {
    call.mockRejectedValueOnce(new Error('Private request failure'))
    expect(await tool.execute({ query: 'Private query' })).toMatchObject({ isError: true })
    expect(capture.mock.calls).toEqual([['webmcp_tool_answered', { tool: 'search_reference', read_only: true, outcome: 'request_failed' }]])
  })
})

it('does not report a read the WebMCP caller cancels in flight', async () => {
  await withReadTool(async (tool) => {
    const controller = new AbortController()
    const requested = deferred<void>()
    call.mockImplementationOnce(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          requested.resolve()
        }),
    )
    const answer = tool.execute({ query: 'Private query' }, { signal: controller.signal })
    await requested.promise
    controller.abort()
    expect(await answer).toMatchObject({ isError: true })
    expect(capture.mock.calls).toEqual([])
  })
})
