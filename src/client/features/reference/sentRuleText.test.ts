import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RuleSection, RuleSummary } from '../../../contracts/rules'
import { SummaryById } from '../../components/RuleText'
import { ruleUnitsPartQuery } from '../../queries/references'
import { useRuleEntrySummaries } from '../../ruleSummaries'
import { sendAbilityText, sendSectionText } from './sentRuleText'

const said = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
const units = (abilities: Record<string, RuleSummary>) => ({ units: {}, aliases: {}, abilities })
const server = vi.hoisted(() => ({ units: vi.fn(), records: vi.fn() }))
vi.mock('../../functions', async (actual) => ({
  ...(await actual<typeof import('../../functions')>()),
  ruleUnits: ({ data }: { data: { edition: string | null } }) => server.units(data.edition),
  ruleSummaryRecords: () => server.records(),
}))

beforeEach(() => vi.stubEnv('SSR', true))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const shown = (client: QueryClient, id: string) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(SummaryById, { catalogueId: 'old~cat', id, fallback: 'nothing' })),
  )

it('shows the text a page was sent with until its faction is read, and keeps it where that read fails', async () => {
  server.units.mockImplementation(async (edition) =>
    edition ? units({ 'orks.waaagh': said('Charge.'), 'orks.other': said('Not on the page.') }) : units({ 'orks.new': said('Current.') }),
  )
  // Not retried on mount, so the failed read shows as failed rather than as asked again.
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } })
  await sendAbilityText(client, 'old~cat', ['orks.waaagh', 'orks.new', undefined])
  expect(shown(client, 'orks.waaagh')).toContain('Charge.')
  expect(shown(client, 'orks.new')).toContain('Current.')
  expect(shown(client, 'orks.other')).toContain('data-rule-summary-loading')

  const part = client.getQueryCache().build(client, { queryKey: ruleUnitsPartQuery('old', 'orks').queryKey })
  part.setState({ ...part.state, status: 'error', error: new Error('offline'), errorUpdateCount: 1, fetchStatus: 'idle' })
  expect(shown(client, 'orks.waaagh')).toContain('Charge.')
  expect(shown(client, 'orks.other')).toBe('nothing')

  client.setQueryData(ruleUnitsPartQuery('old', 'orks').queryKey, units({ 'orks.waaagh': said('Charge further.') }))
  expect(shown(client, 'orks.waaagh')).toContain('Charge further.')
})

it('leaves the text to the browser where the server cannot read it, or not in time, and on a move within the app', async () => {
  const client = new QueryClient()
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  server.units.mockRejectedValue(new Error('Reference data is unavailable. Try again shortly.'))
  await sendAbilityText(client, 'cat', ['orks.waaagh'])
  vi.useFakeTimers()
  server.units.mockReturnValue(new Promise(() => {}))
  const slow = sendAbilityText(client, 'cat', ['orks.waaagh'])
  await vi.advanceTimersByTimeAsync(500)
  await slow
  vi.useRealTimers()
  expect(warned).toHaveBeenCalledTimes(2)
  vi.stubEnv('SSR', false)
  server.units.mockResolvedValue(units({ 'orks.waaagh': said('Charge.') }))
  await sendAbilityText(client, 'cat', ['orks.waaagh'])
  expect(client.getQueryCache().getAll()).toEqual([])
})

it('has a rules section settled from its first frame, and another section still asked for', async () => {
  const client = new QueryClient()
  server.records.mockResolvedValue({
    records: { 'core-rule:move': said('Move.'), 'core-rule:move-note': said('Note.') },
    texts: {},
    entries: {},
  })
  const section = { entries: [{ id: 'move', clarifications: [{ id: 'move-note' }] }] } as unknown as RuleSection
  await sendSectionText(client, section)
  function Section({ rules }: { rules: string[] }) {
    const { settled, summaryOf } = useRuleEntrySummaries(rules)
    return `${settled} ${rules.filter(summaryOf).length}`
  }
  const read = (rules: string[]) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Section, { rules })))
  expect([read(['move', 'move-note']), read(['fight'])]).toEqual(['true 2', 'false 0'])
})
