import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { Datasheet } from '../../../contracts/catalogue'
import type { RuleSummaries, RuleSummary } from '../../../contracts/rules'
import { textToken } from '../../../core/sourceText'
import { abilityKeysNamed, summaryPlainText } from '../../../shared/ruleSummaries'
import type { VsDataUnits } from '../../../shared/vsData'
import type { SourcedRule } from '../../components/UnitFromVsData'
import {
  ruleAbilitySummariesQuery,
  ruleCoreSummaryQuery,
  ruleSummariesQuery,
  ruleUnitsQuery,
  textHomesQuery,
} from '../../queries/references'
import { RosterPrintPack, type RosterPrintInput, usePrintedSummaries } from './RosterPrintPack'

// Summaries link to the core rules they name.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: PropsWithChildren) => createElement('a', null, children),
}))

const summaryOf = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

function Printed({ rules }: { rules: SourcedRule[] }) {
  const { summaries, settled } = usePrintedSummaries(rules)
  const shown = summaries.map((summary) => (summary === undefined ? 'asked' : summary ? summaryPlainText(summary) : 'none'))
  return createElement('p', null, `${settled ? 'ready' : 'waiting'}: ${shown.join(' | ')}`)
}

it('waits for the whole core rule a rule with no text of its own falls back to before the pack prints', () => {
  const client = new QueryClient()
  // No weapon or core ability has the rule's name, so it reads the whole core rule of that name, which is slower to come.
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  const rules: SourcedRule[] = [{ text: '', owner: null, name: 'Benefit of Cover' }]
  const render = () => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Printed, { rules })))
  const before = render()

  const cover = summaryOf('Cover improves the save.')
  const [first = '', ...rest] = abilityKeysNamed('Benefit of Cover').filter((key) => key.startsWith('core-rule:'))
  client.setQueryData(ruleCoreSummaryQuery(first).queryKey, cover)
  for (const key of rest) client.setQueryData(ruleCoreSummaryQuery(key).queryKey, null)

  expect({ before, after: render() }).toEqual({ before: '<p>waiting: asked</p>', after: '<p>ready: Cover improves the save.</p>' })
})

it('enables printing only with every datasheet ability the pack shows read from the answers it waited for', () => {
  // Two abilities' texts name a file a data update replaced. The pack asks where both strings live now in one question;
  // an ability asking on its own would ask for its string alone, which has no answer, and print a placeholder.
  const [first, second] = ['1111111111111111', '2222222222222222']
  const ability = (name: string, hash: string) => ({
    id: name,
    name,
    description: textToken({ file: 'aaaaaaaa', transform: 'prose', hash }),
    kind: 'datasheet' as const,
  })
  const sheet = {
    id: 'sheet',
    slug: '',
    referenceRoute: null,
    name: 'Sheet',
    points: null,
    keywords: [],
    profiles: [],
    abilities: [ability('First', first), ability('Second', second)],
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: [],
    leaders: [],
    supporters: [],
    keywordRules: [],
  } satisfies Datasheet
  const input: RosterPrintInput = {
    name: 'List',
    url: null,
    draft: false,
    catalogueId: 'cat',
    detachmentIds: [],
    limit: 1000,
    pointsBudget: null,
    picks: [{ entryId: 'sheet' }],
    price: {
      revision: 'revision',
      points: 100,
      detachments: [],
      errors: [],
      unhandled: [],
      units: [{ key: 0, size: { models: 1 } }],
    } as unknown as RosterPrintInput['price'],
    waivedRules: [],
    optionalRules: [],
    borrowedDetachmentId: null,
  }
  const unit = { key: 0, name: 'Sheet', size: { models: 1 }, points: 100, toggles: [], wargear: [], catalogueId: 'cat' }
  const pack = {
    faction: { displayName: 'Army', armyRules: [], detachments: [] },
    detachments: [],
    cards: { core: [], stratagems: [], written: [], keywordRules: [] },
    groups: [{ host: { ...unit, sheets: { selected: sheet }, specials: [] }, joined: [], transport: undefined }],
  }
  const client = new QueryClient()
  // The pack as its query assembles it, so the test renders the screen's own rule collection and print gate.
  client.setQueryData(['roster-print-pack', input], pack)
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  client.setQueryData(ruleUnitsQuery(null).queryKey, { units: {}, abilities: {}, aliases: {} } satisfies VsDataUnits)
  client.setQueryData(ruleSummariesQuery('aaaaaaaa').queryKey, {
    records: {},
    texts: {},
    entries: {},
    replaced: true,
  } satisfies RuleSummaries)
  client.setQueryData(textHomesQuery([first, second]).queryKey, { [first]: 'bbbbbbbb', [second]: 'bbbbbbbb' })
  client.setQueryData(ruleSummariesQuery('bbbbbbbb').queryKey, {
    records: { 'core-ability:first': summaryOf('First rule.'), 'core-ability:second': summaryOf('Second rule.') },
    texts: { [first]: ['core-ability:first'], [second]: ['core-ability:second'] },
    entries: {},
  } satisfies RuleSummaries)
  const shown = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(RosterPrintPack, { input, onClose: () => {} })),
  )
  const print = /<button[^>]*>Print battle reference pack<\/button>/.exec(shown)?.[0] ?? ''
  expect({
    // The button's class names say `disabled:` too, so only the attribute counts.
    printable: print !== '' && !print.includes(' disabled=""'),
    loading: shown.includes('data-rule-summary-loading'),
    printed: ['First rule.', 'Second rule.'].filter((text) => shown.includes(text)),
  }).toEqual({ printable: true, loading: false, printed: ['First rule.', 'Second rule.'] })
})

it('prints an army rule the catalogue words by its VS Data record, as the faction page shows it', () => {
  // Its words name a file that holds no record for them, so only the record the rule is finds its summary.
  const description = textToken({ file: 'aaaaaaaa', transform: 'prose', hash: '3333333333333333' })
  const input = {
    name: 'List',
    url: null,
    draft: false,
    catalogueId: 'cat',
    detachmentIds: [],
    limit: 1000,
    pointsBudget: null,
    picks: [],
    price: {
      revision: 'revision',
      points: 0,
      detachments: [],
      errors: [],
      unhandled: [],
      units: [],
    } as unknown as RosterPrintInput['price'],
    waivedRules: [],
    optionalRules: [],
    borrowedDetachmentId: null,
  } satisfies RosterPrintInput
  const pack = {
    faction: { displayName: 'Army', armyRules: [{ name: 'Waaagh!', description, vsDataId: 'army.waaagh' }], detachments: [] },
    detachments: [],
    cards: { core: [], stratagems: [], written: [], keywordRules: [] },
    groups: [],
  }
  const client = new QueryClient()
  client.setQueryData(['roster-print-pack', input], pack)
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  client.setQueryData(ruleCoreSummaryQuery('core-rule:waaagh').queryKey, null)
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    abilities: { 'army.waaagh': summaryOf('Record rule.') },
    aliases: {},
  } satisfies VsDataUnits)
  client.setQueryData(ruleSummariesQuery('aaaaaaaa').queryKey, { records: {}, texts: {}, entries: {} } satisfies RuleSummaries)
  const shown = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(RosterPrintPack, { input, onClose: () => {} })),
  )
  expect(shown).toContain('Record rule.')
})
