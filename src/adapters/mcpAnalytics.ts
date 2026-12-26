import { getRequestHeaders, instrument, type BeforeSendFn } from '@posthog/mcp'
import { PostHog } from 'posthog-node'
import packageJson from '../../package.json' with { type: 'json' }
import { hostVariable, postHogEnvironment, projectTokenVariable } from '../contracts/posthog'
import { globalSingleton } from '../lib/globalSingleton'
import { clipped } from '../core/text'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { TOOL_ERROR_TYPE_META, TOOL_ERROR_TYPES, TOOL_OUTCOME_META, type ToolErrorType } from '../contracts/agentTools'
import { deploymentHost, serverEventContext } from './posthog'

const EVENT_PROPERTIES = [
  '$mcp_source',
  '$session_id',
  '$process_person_profile',
  '$mcp_server_name',
  '$mcp_server_version',
  '$mcp_protocol_version',
  '$mcp_server_build',
  '$mcp_client_name',
  '$mcp_client_version',
  '$mcp_vendor_client',
  '$mcp_llm_model',
  '$mcp_llm_model_source',
  '$mcp_conversation_id',
  '$mcp_tool_name',
  '$mcp_tool_category',
  '$mcp_tool_description',
  '$mcp_input_keys',
  '$mcp_duration_ms',
  '$mcp_is_error',
  '$mcp_error_type',
  '$mcp_error_status',
] as const

const EXCEPTION_PROPERTIES = [
  '$session_id',
  '$process_person_profile',
  '$mcp_server_build',
  '$mcp_client_name',
  '$mcp_conversation_id',
  '$mcp_tool_name',
  '$mcp_tool_category',
] as const

const OUTCOME_KEY = /^[a-z_]{1,40}$/

const UNREAD_EVENTS = new Set(['$mcp_tools_list', '$mcp_resources_list'])

type McpEvent = Parameters<BeforeSendFn>[0]
type McpProperties = McpEvent['properties']

/**
 * Never request or result content: argument names without values and the counts a result declares; calls to tools the
 * server never registered, such as a directory's health probe, and listing requests, which clients repeat on every
 * connection, are dropped.
 */
export function privateMcpEvent(event: McpEvent, toolNames: ReadonlySet<string>) {
  if (!event.event.startsWith('$mcp_') || UNREAD_EVENTS.has(event.event)) return null
  const tool = event.properties.$mcp_tool_name
  // `@posthog/mcp` reports a call to an unregistered tool as its own event, named by whatever the client sent.
  if (event.event === '$mcp_unknown_tool') return null
  if (event.event === '$mcp_tool_call' && !(typeof tool === 'string' && toolNames.has(tool))) return null
  event.properties = {
    ...picked(event.properties, EVENT_PROPERTIES),
    ...(event.properties.$mcp_is_error === true ? failure(event.properties) : {}),
    ...outcome(event.properties),
    $ip: null,
  }
  return event
}

/**
 * Located by class, stack, tool and build, never by its message, and a ZodError also by where each issue failed; a
 * rejected request sends none, so every key here is masked.
 */
export function privateMcpException(event: McpEvent) {
  const list: unknown = event.properties.$exception_list
  const exceptions = Array.isArray(list) ? list : []
  const first: unknown = exceptions[0]
  const issues = first && typeof first === 'object' && 'type' in first && 'value' in first ? zodIssues(first.type, first.value) : null
  event.properties = {
    $exception_list: exceptions.map(withoutMessage),
    ...picked(event.properties, EXCEPTION_PROPERTIES),
    ...(issues ? { $mcp_error_issues: issueLocations(issues) } : {}),
    $ip: null,
  }
  return event
}

const withoutMessage = (exception: unknown) => (exception && typeof exception === 'object' ? { ...exception, value: undefined } : exception)

const picked = (properties: McpProperties, keys: readonly string[]) =>
  Object.fromEntries(keys.flatMap((key) => (key in properties ? [[key, properties[key]]] : [])))

function resultMeta(properties: McpProperties) {
  const response: unknown = properties.$mcp_response
  return response && typeof response === 'object' && '_meta' in response && response._meta && typeof response._meta === 'object'
    ? (response._meta as Record<string, unknown>)
    : undefined
}

function outcome(properties: McpProperties) {
  const declared = resultMeta(properties)?.[TOOL_OUTCOME_META]
  if (!declared || typeof declared !== 'object') return {}
  return Object.fromEntries(
    Object.entries(declared).flatMap(([key, value]) =>
      OUTCOME_KEY.test(key) && (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
        ? [[`outcome_${key}`, value]]
        : [],
    ),
  )
}

const MCP_INVALID_ARGUMENTS = /^MCP error -32602: (?:Input validation error|Invalid arguments)/

const declaredErrorType = (properties: McpProperties) => {
  const declared = resultMeta(properties)?.[TOOL_ERROR_TYPE_META]
  return TOOL_ERROR_TYPES.find((type) => type === declared)
}

type ZodIssue = { code: string; path: (string | number)[] }

const ISSUE_LIMIT = 5
const PATH_DEPTH = 8
const ISSUE_CODE = /^[a-z_]{1,40}$/
// A key can be a name, an id or anything a player typed, so a path keeps only array indices and, in a request the MCP
// SDK rejected, the `tools/call` fields the protocol fixes: `params` first, then one of these.
const REQUEST_PARAMS: ReadonlySet<string | number> = new Set(['arguments', 'name', '_meta'])

const requestKey = (path: ZodIssue['path'], index: number) =>
  index === 0 ? path[0] === 'params' : index === 1 && path[0] === 'params' && REQUEST_PARAMS.has(path[1] ?? '')

const isZodIssue = (issue: unknown): issue is ZodIssue =>
  !!issue &&
  typeof issue === 'object' &&
  'code' in issue &&
  typeof issue.code === 'string' &&
  'path' in issue &&
  Array.isArray(issue.path) &&
  issue.path.every((key) => typeof key === 'string' || typeof key === 'number')

// The message is the issues as JSON indented by two spaces, so each top-level issue ends on this line.
const ISSUE_END = '\n  }'

const parsedIssues = (json: string): ZodIssue[] | null => {
  try {
    const issues: unknown = JSON.parse(json)
    return Array.isArray(issues) && issues.length > 0 && issues.every(isZodIssue) ? issues : null
  } catch {
    return null
  }
}

// zod's own, or zod core's, which the MCP SDK throws.
const ZOD_ERRORS: ReadonlySet<unknown> = new Set(['ZodError', '$ZodError'])

/**
 * Null for any other error, whatever its text looks like; `@posthog/mcp` cuts a long message before `beforeSend`, so a
 * cut one keeps the issues that arrived whole.
 */
function zodIssues(errorClass: unknown, message: unknown): ZodIssue[] | null {
  if (!ZOD_ERRORS.has(errorClass) || typeof message !== 'string' || !message.startsWith('[')) return null
  const end = message.lastIndexOf(ISSUE_END)
  return parsedIssues(message) ?? (end > 0 ? parsedIssues(`${message.slice(0, end + ISSUE_END.length)}\n]`) : null)
}

/** Such as `invalid_type at params.arguments`; never a value, a message, or a key other than those protocol fields. */
const issueLocations = (issues: ZodIssue[], request = false) =>
  issues.slice(0, ISSUE_LIMIT).map(({ code, path }) => {
    const where = path
      .slice(0, PATH_DEPTH)
      .map((key, index) => (typeof key === 'number' || (request && requestKey(path, index)) ? key : '*'))
      .join('.')
    const kind = ISSUE_CODE.test(code) ? code : 'unknown'
    return where ? `${kind} at ${where}` : kind
  })

/**
 * The MCP SDK throws a bare ZodError for a malformed `tools/call`, the client's bad request, before any tool runs; a
 * tool that ran always answers, even when it throws, so a failure with a response came from inside the tool.
 */
const rejectedRequest = (properties: McpProperties, issues: ZodIssue[] | null) =>
  !('$mcp_response' in properties) && !!issues?.every(({ path }) => path[0] === 'params')

/** `@posthog/mcp` names a thrown error's class as the error type. */
const thrownIssues = (properties: McpProperties) =>
  declaredErrorType(properties) ? null : zodIssues(properties.$mcp_error_type, properties.$mcp_error_message)

/**
 * The category a tool result declares, else whether the MCP SDK rejected the call or something unanticipated failed;
 * never the thrown error's class name.
 */
function errorType(properties: McpProperties, issues = thrownIssues(properties)): ToolErrorType {
  const declared = declaredErrorType(properties)
  if (declared) return declared
  const message = properties.$mcp_error_message
  if (typeof message === 'string' && MCP_INVALID_ARGUMENTS.test(message)) return 'validation'
  return rejectedRequest(properties, issues) ? 'validation' : 'internal'
}

const ERROR_MESSAGE_LENGTH = 300
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g
// Long unbroken runs are tokens or keys; catalogue ids and slugs carry hyphens and stay readable.
const SECRET = /[A-Za-z0-9_]{32,}/g

/**
 * Only an anticipated failure keeps the text the agent read, which names game data and the arguments sent; an
 * unanticipated one could say anything, and a ZodError's message holds the values it rejected.
 */
function failure(properties: McpProperties) {
  const issues = thrownIssues(properties)
  const type = errorType(properties, issues)
  const message = properties.$mcp_error_message
  if (issues) return { $mcp_error_type: type, $mcp_error_issues: issueLocations(issues, rejectedRequest(properties, issues)) }
  if (type === 'internal' || typeof message !== 'string') return { $mcp_error_type: type }
  return { $mcp_error_type: type, $mcp_error_message: privateErrorMessage(message) }
}

export function privateErrorMessage(message: string) {
  const scrubbed = message.replace(EMAIL, '[email]').replace(SECRET, '[secret]')
  return clipped(scrubbed, ERROR_MESSAGE_LENGTH)
}

/** Only a failure a code fix resolves is worth an exception; declared refusals and bad arguments are not. */
const unexpectedFailure = (event: McpEvent) =>
  event.event === '$mcp_tool_call' &&
  event.properties.$mcp_is_error === true &&
  errorType(event.properties) === 'internal' &&
  !declaredErrorType(event.properties)

export const MCP_ANALYTICS = 'praetorium.mcp-analytics'

function mcpClient() {
  if (process.env.NODE_ENV !== 'production') return undefined
  // The Nitro plugin in `src/server/shutdown.ts` shuts this client down once the server has drained.
  return globalSingleton(MCP_ANALYTICS, () => {
    const environment = postHogEnvironment({ projectToken: process.env[projectTokenVariable], host: process.env[hostVariable] })
    if (!environment) return undefined
    return new PostHog(environment.projectToken, { host: environment.host, beforeSend: serverEventContext(deploymentHost()) })
  })
}

const USER_AGENT_PRODUCT = /^([\w.-]{1,64})(?:\/([\w.+-]{1,32}))?/
const CLIENT_INFO_META = 'io.modelcontextprotocol/clientInfo'

/** Such as `claude-user/1.0`. */
export function userAgentClient(userAgent: string | undefined) {
  const match = userAgent ? USER_AGENT_PRODUCT.exec(userAgent) : null
  return match ? { name: match[1], version: match[2] } : null
}

/** A signed-in caller takes the distinct id the web app identifies, so MCP use joins their product analytics. */
export function instrumentReferenceMcp(server: McpServer, toolNames: ReadonlySet<string>, userId: string | null) {
  const client = mcpClient()
  if (!client) return
  let unexpected = false
  instrument(server, client, {
    context: false,
    identify: userId ? { distinctId: userId } : null,
    // A stateless server never sees `initialize` on the instance answering a call, so a client that does not name itself in the request's `_meta` is named by its User-Agent.
    clientInfo: (request, extra) =>
      request.method === 'initialize' || request.params?._meta?.[CLIENT_INFO_META]
        ? null
        : userAgentClient([getRequestHeaders(extra)?.['user-agent']].flat()[0]),
    serverBuild: packageJson.version,
    // Each request builds its own server, so this holds the one call it answers; the SDK sends a failed call before its exception.
    beforeSend: (event) => {
      if (event.event === '$exception') return unexpected ? privateMcpException(event) : null
      if (event.event === '$mcp_tool_call') unexpected = unexpectedFailure(event)
      return privateMcpEvent(event, toolNames)
    },
  })
}
