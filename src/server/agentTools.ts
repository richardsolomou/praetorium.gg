import { z } from 'zod'
import { withRuleSummaries, withoutTexts } from '../core/sourceText'
import { trackWork } from './workInFlight'
import { absoluteAgentLinks, absoluteAgentText, rewriteJsonText } from './agentLinks'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import {
  TOOL_ERROR_TYPE_META,
  TOOL_OUTCOME_META,
  type AgentToolDescriptor,
  type ToolErrorType,
  type ToolOutcome,
} from '../contracts/agentTools'

type ToolConfig<Shape extends z.ZodRawShape> = {
  title: string
  description: string
  inputSchema: Shape | z.ZodObject<Shape>
  outputSchema?: z.ZodRawShape
  annotations: ToolAnnotations
}

type RegisteredTool = {
  descriptor: Omit<AgentToolDescriptor, 'inputSchema' | 'account'>
  inputSchema: z.ZodType
  registerMcp: (server: McpServer, origin: string, auth: McpAuth) => void
  parse: (input: unknown) => Promise<Record<string, unknown>>
  execute: (input: unknown) => Promise<CallToolResult>
}

/**
 * Agents get facts and VS Data's summaries, never the printed words; JSON text mirrors the structured answer, and any
 * other text only loses its tokens.
 */
function published(result: CallToolResult): CallToolResult {
  return {
    ...result,
    content: result.content.map((item) =>
      item.type === 'text' ? { ...item, text: rewriteJsonText(item.text, withRuleSummaries, withoutTexts) } : withoutTexts(item),
    ),
    ...(result.structuredContent ? { structuredContent: withRuleSummaries(result.structuredContent) } : {}),
  }
}

async function mcpResult(execute: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await execute()
  } catch (error) {
    if (error instanceof Response) return responseToolError(error)
    throw error
  }
}

/** Server faults still throw. */
export async function refusalsAsErrors(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Response && error.status < 500) return responseToolError(error)
    throw error
  }
}

/**
 * A client links the account from the declared scheme and the challenge on the tool result, so the session keeps its
 * public tools, where a transport 401 would make some clients drop the whole server.
 */
export type McpAuth = {
  scopes: Readonly<Record<string, string>>
  /** Public tools that do more for a signed-in caller with this scope, such as reading their own private rosters. */
  optionalScopes?: Readonly<Record<string, string>>
  challenge: string
}

function securitySchemes(auth: McpAuth, name: string) {
  const required = auth.scopes[name]
  if (required) return [{ type: 'oauth2', scopes: [required] }]
  const optional = auth.optionalScopes?.[name]
  return optional ? [{ type: 'noauth' }, { type: 'oauth2', scopes: [optional] }] : [{ type: 'noauth' }]
}

/** The signed-in player an account tool acts for; without one it refuses with the sign-in the tool needs. */
export function signedInPlayer(userId: string | null) {
  if (!userId)
    throw new Response(
      "Sign in to Praetorium to use this tool: connect the player's account in their assistant, such as /mcp or claude mcp login in Claude Code. Praetorium's public tools keep working without it.",
      { status: 401 },
    )
  return userId
}

export const READ_ONLY_TOOL: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export function toolError(type: ToolErrorType, text: string, structuredContent?: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(structuredContent ? { structuredContent } : {}),
    isError: true as const,
    _meta: { [TOOL_ERROR_TYPE_META]: type },
  }
}

export const armyDataUnavailable = () => toolError('unavailable', 'Praetorium army data is temporarily unavailable.')

/** Server faults keep their detail out of the result. */
export async function responseToolError(response: Response) {
  const { status } = response
  if (status >= 500) return toolError(status === 503 ? 'unavailable' : 'internal', 'Praetorium could not complete this request.')
  const type: ToolErrorType =
    status === 401 ? 'unauthorized' : status === 404 ? 'not_found' : status === 400 || status === 422 ? 'validation' : 'refused'
  return toolError(type, await response.text())
}

/** The JSON text mirrors the structured content for clients that read only the text. */
export function structured<T extends Record<string, unknown>>(result: T, outcome?: ToolOutcome) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: result,
    ...(outcome ? { _meta: { [TOOL_OUTCOME_META]: outcome } } : {}),
  }
}

/**
 * The MCP SDK's own refusal lists only what each argument expected, so an agent that sent `roster` where the tool takes
 * `id` could not tell which name to use; this runs only on a refused call and leaves the published JSON Schema as it
 * was.
 */
function withArgumentNames<Shape extends z.ZodRawShape>(name: string, schema: z.ZodObject<Shape>): z.ZodObject<Shape> {
  // Read only when a call is refused.
  let said: string | undefined
  const takes = () => {
    if (said) return said
    const required = new Set(toolInputSchema(schema).required ?? [])
    const names = Object.keys(schema.shape).map((key) => (required.has(key) ? `${key} (required)` : key))
    said = names.length ? `${name} takes ${names.join(', ')}, each at the top level by that name.` : `${name} takes no arguments.`
    return said
  }
  return schema.superRefine(
    (_input, context) => {
      const names = [...new Set(context.issues.flatMap((issue) => (issue.path?.length ? [String(issue.path[0])] : [])))]
      const inside = [...new Set(context.issues.flatMap((issue) => insideUnion(issue, [])))]
      const shown = inside.slice(0, MAX_FIELDS_SHOWN)
      const more = inside.length > shown.length ? `; and ${inside.length - shown.length} more` : ''
      const fields = shown.length ? ` At ${shown.join('; ')}${more}.` : ''
      context.addIssue({ code: 'custom', message: names.length ? `${takes()} Check ${names.join(', ')}.${fields}` : takes() })
    },
    { when: (payload) => payload.issues.length > 0 },
  )
}

const MAX_FIELDS_SHOWN = 3

/**
 * Zod refuses a union with only "Invalid input" at the argument whenever each branch failed outright, which a roster
 * object missing one field does, as the id-or-link branch fails too. The branch whose type the input matched is the
 * one the caller meant, so its own issues name the field. A union with no such branch, or several, adds nothing at the
 * argument and only its path inside a branch.
 * Messages are Zod's and the schemas' own, which name fields and expected types, never the values sent.
 */
function insideUnion(issue: z.core.$ZodRawIssue | z.core.$ZodIssue, path: PropertyKey[]): string[] {
  if (issue.code !== 'invalid_union') return []
  // A branch failed only at its root, such as a string or a literal given an object or a number, is one the input never
  // took the shape of.
  const meant = issue.errors.filter((branch) => branch.some((inner) => inner.path.length > 0))
  if (meant.length !== 1) return []
  const at = [...path, ...(issue.path ?? [])]
  return meant[0]!.flatMap((inner) => {
    const nested = insideUnion(inner, at)
    if (nested.length) return nested
    return [`${[...at, ...inner.path].map(String).join('.')}: ${inner.message.replace(/^Invalid input: /, '')}`]
  })
}

const toolInputSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: 'input', target: 'draft-07', unrepresentable: 'any' })

/**
 * An agent reads every listing before it calls anything, so a description an earlier argument of the same name already
 * gave is dropped; structure never goes, and nothing becomes a `$ref`, which some clients cannot follow.
 */
function describedOnce(schema: Record<string, unknown>) {
  const said = new Set<string>()
  const trimmed = (node: unknown, argument: string): unknown => {
    if (Array.isArray(node)) return node.map((item) => trimmed(item, argument))
    if (!node || typeof node !== 'object') return node
    return Object.fromEntries(
      Object.entries(node).flatMap(([key, value]) => {
        if (key === 'description' && typeof value === 'string') {
          const saying = JSON.stringify([argument, value])
          if (said.has(saying)) return []
          said.add(saying)
        }
        if (key === 'properties' && value && typeof value === 'object')
          return [[key, Object.fromEntries(Object.entries(value).map(([name, field]) => [name, trimmed(field, name)]))]]
        // These hold values an argument takes, not schemas.
        return [[key, VALUE_KEYWORDS.has(key) ? value : trimmed(value, argument)]]
      }),
    )
  }
  return trimmed(schema, '') as Record<string, unknown>
}
const VALUE_KEYWORDS = new Set(['const', 'default', 'enum', 'examples', 'required'])

function withDescriptionsOnce<Schema extends z.ZodType>(schema: Schema): Schema {
  // Given its definition, the clone has no parent; Zod's conversion looks for one it never visits under this override.
  const listed = schema.clone(schema._zod.def)
  // Zod's own hook, so the MCP SDK's listing and the page's descriptors both read it, and a call converts nothing.
  listed._zod.toJSONSchema = () => describedOnce(toolInputSchema(schema))
  return listed
}

export class AgentTools {
  private readonly tools = new Map<string, RegisteredTool>()
  private category: string | undefined

  /** Analytics breaks usage down by category. */
  section(category: string, register: () => void) {
    this.category = category
    try {
      register()
    } finally {
      this.category = undefined
    }
  }

  registerTool<Shape extends z.ZodRawShape>(
    name: string,
    config: ToolConfig<Shape>,
    execute: (input: z.output<z.ZodObject<Shape>>) => Promise<CallToolResult>,
  ) {
    if (this.tools.has(name)) throw new Error(`Tool already registered: ${name}`)
    const schema = withDescriptionsOnce(
      withArgumentNames(name, config.inputSchema instanceof z.ZodObject ? config.inputSchema : z.object(config.inputSchema)),
    )
    const category = this.category
    const parse = async (input: unknown) => {
      const parsed = await schema.safeParseAsync(input)
      if (!parsed.success)
        throw new Response(`Tool input does not match the published schema. ${parsed.error.issues.at(-1)?.message ?? ''}`.trim(), {
          status: 400,
        })
      return parsed.data
    }
    this.tools.set(name, {
      descriptor: {
        name,
        title: config.title,
        description: config.description,
        readOnly: config.annotations.readOnlyHint === true,
      },
      inputSchema: schema,
      registerMcp: (server, origin, auth) =>
        server.registerTool<z.ZodRawShape | z.ZodObject, z.ZodObject<Shape>>(
          name,
          // Directory scanners read the listing name from annotations.title, not the tool's own title.
          {
            ...config,
            annotations: { title: config.title, ...config.annotations },
            inputSchema: schema,
            // Loose, so a client holding an older listing still accepts the optional fields a later version adds.
            ...(config.outputSchema ? { outputSchema: z.looseObject(config.outputSchema) } : {}),
            _meta: {
              ...(category ? { category } : {}),
              securitySchemes: securitySchemes(auth, name),
            },
          },
          async (input) => {
            const result = published(await mcpResult(() => trackWork(`mcp ${name}`, () => execute(input))))
            const unauthorized = result.isError && result._meta?.[TOOL_ERROR_TYPE_META] === 'unauthorized'
            return {
              ...result,
              ...(unauthorized ? { _meta: { ...result._meta, 'mcp/www_authenticate': [auth.challenge] } } : {}),
              content: result.content.map((item) =>
                item.type === 'text' ? { ...item, text: absoluteAgentText(item.text, origin) } : item,
              ),
              ...(result.structuredContent ? { structuredContent: absoluteAgentLinks(result.structuredContent, origin) } : {}),
            }
          },
        ),
      parse,
      execute: async (input) => published(await execute(await parse(input))),
    })
  }

  descriptors(accountTools: Readonly<Record<string, unknown>>): AgentToolDescriptor[] {
    return [...this.tools.values()].map(({ descriptor, inputSchema }) => ({
      ...descriptor,
      inputSchema: toolInputSchema(inputSchema),
      account: Object.hasOwn(accountTools, descriptor.name),
    }))
  }

  /** So analytics can tell a real tool from a probe for one that does not exist. */
  names(): ReadonlySet<string> {
    return new Set(this.tools.keys())
  }

  registerMcp(server: McpServer, origin: string, auth: McpAuth) {
    for (const tool of this.tools.values()) tool.registerMcp(server, origin, auth)
  }

  async parseInput(name: string, input: unknown) {
    const tool = this.tools.get(name)
    if (!tool) throw new Response('Tool not found.', { status: 404 })
    return tool.parse(input)
  }

  async execute(name: string, input: unknown) {
    const tool = this.tools.get(name)
    if (!tool) throw new Response('Tool not found.', { status: 404 })
    return tool.execute(input)
  }
}
