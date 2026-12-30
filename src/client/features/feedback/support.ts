import { type InfiniteData, type QueryClient, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import type { GetTicketsResponse, TicketStatus } from 'posthog-js'
import { posthog } from 'posthog-js'
import { useEffect, useSyncExternalStore } from 'react'
import { supportIdentity } from '../../functions'
import { meQuery, supportIdentityKey, supportKey, supportMessagesKey, supportTicketsKey, supportTicketsQuery } from '../../queries'
import type { FeedbackKind, ReportedRecord } from '../../../contracts/feedback'

// A local dev server never loads PostHog, so it gets a stand-in with conversations to read; builds drop this.
if (import.meta.env.MODE === 'development' && typeof window !== 'undefined') {
  void import('./devSupport').then(({ installDevSupport }) => installDevSupport())
}

const CHECK_MS = 500
// Support loads after the SDK fetches its remote config; a blocked SDK never says it has given up.
const GIVE_UP_MS = 15_000

let supportAvailable: boolean | undefined
const watchers = new Set<() => void>()
let polling: number | undefined

/** One poll serves every component that asks. */
function watchSupport(onChange: () => void) {
  watchers.add(onChange)
  if (supportAvailable === undefined && polling === undefined) {
    const started = Date.now()
    const check = () => {
      if (posthog.conversations?.isAvailable()) supportAvailable = true
      else if (Date.now() - started > GIVE_UP_MS) supportAvailable = false
      else return
      window.clearInterval(polling)
      polling = undefined
      for (const watcher of watchers) watcher()
    }
    polling = window.setInterval(check, CHECK_MS)
    check()
  }
  return () => {
    watchers.delete(onChange)
    if (watchers.size || polling === undefined) return
    window.clearInterval(polling)
    polling = undefined
  }
}

/** Undefined while the SDK may still load it. */
export const useSupportAvailable = () =>
  useSyncExternalStore(
    watchSupport,
    () => supportAvailable,
    () => undefined,
  )

/** Null when Support cannot be reached from this browser. */
export async function startConversation(message: string, email?: string) {
  if (!posthog.conversations?.isAvailable()) return null
  return posthog.conversations.sendMessage(message, email ? { email } : undefined, true)
}

/**
 * The SDK sends to whichever ticket was read last, so the switch and the send happen in one step: awaiting the read would let
 * another redirect the reply.
 */
export async function replyToConversation(ticketId: string, message: string) {
  const conversations = posthog.conversations
  if (!conversations?.isAvailable()) throw new Error('Feedback cannot be reached from this browser right now.')
  if (conversations.getCurrentTicketId() !== ticketId) void conversations.getMessages(ticketId).catch(() => undefined)
  return conversations.sendMessage(message)
}

export const TICKET_STATUS: Record<TicketStatus, string> = {
  new: 'Sent',
  open: 'Open',
  pending: 'Replied',
  on_hold: 'On hold',
  resolved: 'Resolved',
}

/** A ticket that moved between pages since the last read would otherwise repeat. */
const ticketsFrom = (data: InfiniteData<GetTicketsResponse> | undefined) => [
  ...new Map(data?.pages.flatMap((page) => page.results).map((ticket) => [ticket.id, ticket])).values(),
]

export function useSupportTickets() {
  const available = useSupportAvailable()
  const enabled = Boolean(available)
  const query = useInfiniteQuery(supportTicketsQuery(enabled))
  // Not enabled while hydrating, when the shell's own read can already have answered for a page the server drew without it.
  const data = enabled ? query.data : undefined
  return { available, enabled, ...query, tickets: data ? ticketsFrom(data) : undefined, count: data?.pages[0]?.count }
}

export const unreadReplies = (tickets: readonly { unread_count?: number }[] | undefined) =>
  tickets?.reduce((total, ticket) => total + (ticket.unread_count ?? 0), 0) ?? 0

/** Opening messages never change, so they are not reread. */
export const refreshSupport = (client: QueryClient) =>
  Promise.all([client.invalidateQueries({ queryKey: supportTicketsKey() }), client.invalidateQueries({ queryKey: supportMessagesKey() })])

/** A reset, because a refresh joins a read still in flight, which would show the previous reader's conversations. */
export const readAsNewIdentity = (client: QueryClient) => client.resetQueries({ queryKey: supportKey() })

/**
 * `setIdentity` aliases the account to whatever ID the browser holds, and `identify` never moves a browser to an ID it holds as
 * an alias, so the account comes first, with an alias left by an earlier visit dropped.
 */
function proveAccount({ distinctId, hash }: { distinctId: string; hash: string }) {
  const held: unknown = posthog.get_property('$user_id')
  // As `PostHogIdentity` does: a second account on the same browser must not carry on as the first.
  if (held && held !== distinctId) posthog.reset()
  posthog.unregister('__alias')
  posthog.identify(distinctId)
  posthog.setIdentity(distinctId, hash)
}

/** The SDK keeps the proof in memory, so a reload starts without one. */
let provenId: string | undefined

/**
 * Sign-out forgets the proof, which `posthog.reset()` keeps, or a later guest on a shared device would read the account's
 * conversations.
 */
export function SupportIdentity() {
  const { data: me } = useQuery(meQuery())
  const available = useSupportAvailable()
  const queryClient = useQueryClient()
  const { data: identity } = useQuery({
    queryKey: supportIdentityKey(me?.id),
    queryFn: () => supportIdentity(),
    enabled: Boolean(available && me),
    staleTime: Infinity,
  })
  const proven = me && identity?.distinctId === me.id ? identity : undefined
  useEffect(() => {
    // Both also forget the conversation the SDK has open, so each runs only on a change of account.
    if (proven && provenId !== proven.distinctId) proveAccount(proven)
    else if (!me && provenId) posthog.clearIdentity()
    else return
    provenId = proven?.distinctId
    void readAsNewIdentity(queryClient)
  }, [me, proven, queryClient])
  return null
}

export type FeedbackSource = 'rail' | 'header' | 'more' | 'support' | 'docs' | 'datasheet' | 'roster' | 'error' | 'battle' | 'import'

export type FeedbackDraft = {
  from: FeedbackSource
  kind?: FeedbackKind
  record?: ReportedRecord
  /** Sent with the message, as `feedbackTicketMessage` describes. */
  about?: string
  question?: string
}

export type SupportView = { kind: 'home'; draft?: FeedbackDraft } | { kind: 'inbox' } | { kind: 'thread'; ticketId: string }

const listeners = new Set<(view: SupportView) => void>()
/** A request made before the panel listens, as a link opening a conversation on a fresh page load is. */
let waiting: SupportView | undefined

function openSupport(view: SupportView) {
  if (!listeners.size) waiting = view
  for (const listener of listeners) listener(view)
}

export const openFeedback = (draft: FeedbackDraft) => openSupport({ kind: 'home', draft })
export const reportDataProblem = (record: ReportedRecord) =>
  openFeedback({ from: record.from, kind: 'Problem', record, question: 'What looks wrong, and what does the source say?' })
export const reportProblem = (message: string) =>
  openFeedback({
    from: 'error',
    kind: 'Problem',
    about: `The error “${message}” on ${window.location.pathname}`,
    question: 'What were you doing when this happened?',
  })
export const openConversation = (ticketId: string) => openSupport({ kind: 'thread', ticketId })

export function openReplies(tickets: readonly { id: string; unread_count?: number }[] | undefined) {
  const unread = tickets?.filter((ticket) => ticket.unread_count) ?? []
  if (unread.length === 1) openConversation(unread[0]!.id)
  else if (unread.length) openSupport({ kind: 'inbox' })
  return unread.length > 0
}

export function onOpenSupport(listener: (view: SupportView) => void) {
  listeners.add(listener)
  if (waiting) listener(waiting)
  waiting = undefined
  return () => {
    listeners.delete(listener)
  }
}
