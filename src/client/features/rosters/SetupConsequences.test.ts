import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { SetupConsequences } from './SetupConsequences'
import type { RosterSetupReview } from './rosterSetupReview'

const draft = { catalogueId: 'cat', limit: 1000, picks: [{ entryId: 'scouts' }], waivedRules: [], name: 'Scouts', visibility: 'private' }
const price = (points: number) => ({
  points,
  detachments: [],
  errors: [],
  unhandled: [],
  units: [{ key: 0, name: 'Scout Squad', points, size: { models: 5 }, choices: [], enhancements: [], upgrades: [] }],
})

function render(before: number, after: number, overrides: Record<string, unknown> = {}) {
  const review = {
    source: draft,
    candidate: draft,
    before: price(before),
    after: price(after),
    ...overrides,
  } as unknown as RosterSetupReview
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient() }, createElement(SetupConsequences, { review, guest: false })),
  ).replace(/<!-- -->/g, '')
}

it('shows how a unit’s points change under the new rules', () => {
  expect(render(60, 65)).toMatch(/Scout Squad · 5 models · <span[^>]*>60 → 65 pts<\/span>/)
})

it('shows a unit’s points once when the new rules keep them', () => {
  expect(render(65, 65)).toMatch(/Scout Squad · 5 models · <span[^>]*>65 pts<\/span>/)
})

it('omits unchanged setup values instead of repeating before and after', () => {
  expect(render(65, 65)).not.toMatch(/Battle size|Points limit|Visibility|Force disposition|Waived restrictions|Optional rules/)
})

it('collapses one unchanged unit by default', () => {
  expect(render(65, 65)).toMatch(/<details[^>]*><summary[^>]*>(?:<svg[\s\S]*?<\/svg>)?1 unchanged unit<\/summary>/)
})

it('does not offer an unchanged unit disclosure for an empty roster', () => {
  expect(render(0, 0, { source: { ...draft, picks: [] }, candidate: { ...draft, picks: [] } })).not.toContain('<details')
})

it('counts repeated unchanged units as separate roster entries', () => {
  const units = [price(65).units[0], { ...price(65).units[0], key: 1 }]
  const two = { ...draft, picks: [...draft.picks, ...draft.picks] }
  expect(render(130, 130, { source: two, candidate: two, before: { ...price(130), units }, after: { ...price(130), units } })).toContain(
    '>2 unchanged units</summary>',
  )
})

it('keeps a changed unit visible outside the unchanged disclosure', () => {
  expect(render(60, 65)).not.toContain('<details')
})

it('marks removed choices and their unit in red', () => {
  // As a VS Data pick holds it: the priced unit names the Enhancement, the pick keeps it under `vs`.
  const before = {
    ...price(65),
    units: [{ ...price(65).units[0], choices: [{ key: 'relic', chosen: 'mark', options: [{ id: 'mark', name: 'Relic' }] }] }],
  }
  expect(render(65, 65, { before })).toMatch(/<li[^>]*text-destructive[^>]*>[\s\S]*Removed choices: Relic/)
})

it('places legality problems before the changed setup and units', () => {
  const html = render(1200, 1200, { candidate: { ...draft, limit: 600 } })
  expect(html).toMatch(/Over budget by 600 points\.[\s\S]*Battle size/)
})

it('does not warn about an explicitly waived points limit', () => {
  expect(render(1200, 1200, { candidate: { ...draft, waivedRules: ['points-limit'] } })).not.toContain('Over budget by')
})

it('keeps an unresolved entry visible in amber', () => {
  expect(render(65, 65, { after: { ...price(65), units: [] } })).toMatch(/<li[^>]*text-discarded[^>]*>[\s\S]*Needs review/)
})

it('shows changed visibility with both values', () => {
  expect(render(65, 65, { candidate: { ...draft, visibility: 'public' } })).toMatch(/Visibility[\s\S]*private[\s\S]*public/)
})

it('keeps a removed unit visible in red', () => {
  expect(render(65, 0, { candidate: { ...draft, picks: [] }, after: { ...price(0), units: [] } })).toMatch(
    /<li[^>]*text-destructive[^>]*>[\s\S]*Removed[\s\S]*Scout Squad/,
  )
})

it.each([
  { entryId: 'scouts', entryName: 'Other name' },
  { entryId: 'other-id', entryName: 'Scout Squad' },
])('keeps an illegal unit expanded when its error matches $entryId or $entryName', (entry) => {
  expect(render(65, 65, { after: { ...price(65), errors: [{ ...entry, message: 'Too many units' }] } })).toMatch(
    /<li[^>]*text-destructive[^>]*>[\s\S]*Illegal[\s\S]*Scout Squad/,
  )
})

it('leaves out the rules a list switched off, but not what still stops it being fielded', () => {
  const errors = [
    { entryId: 'scouts', entryName: 'Scout Squad', message: 'is limited to 1 per roster', waivable: true },
    { entryId: 'gone', entryName: 'Old Squad', message: 'this saved datasheet is no longer available; choose a current unit' },
  ]
  const candidate = { ...draft, waivedRules: ['list-rules'] }
  const html = render(65, 65, { candidate, after: { ...price(65), errors } })
  expect([html.includes('is limited to 1'), html.includes('Old Squad')]).toEqual([false, true])
  const waivedOnly = render(65, 65, { candidate, after: { ...price(65), errors: errors.slice(0, 1) } })
  expect(waivedOnly).toContain('Breaks only the list rules it has switched off.')
  expect(waivedOnly).not.toContain('No reported legality problems.')
})

it('marks only the unavailable pick illegal when its recovered name is another built unit’s, and names it', () => {
  // The historical and current Terminator Squad IDs: the old one is no longer built, but its recovered name is the new one's.
  const picks = [{ entryId: '13d8-1933-472c-80ed' }, { entryId: 'a05a-33d3-6d3d-c133' }]
  const terminators = { key: 0, name: 'Terminator Squad', points: 170, size: { models: 5 }, choices: [], enhancements: [], upgrades: [] }
  const unavailable = {
    entryId: 'a05a-33d3-6d3d-c133',
    entryName: 'Terminator Squad',
    message: 'this saved datasheet is no longer available; choose a current unit',
  }
  const priced = { points: 170, detachments: [], unhandled: [], units: [terminators], errors: [unavailable] }
  const html = render(170, 170, { source: { ...draft, picks }, candidate: { ...draft, picks }, before: priced, after: priced })
  // Unit rows only, which carry a status chip; changed units are listed before unchanged ones, and problems apart.
  const rows = (html.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? []).filter((row) => row.includes('chip'))
  const built = rows.find((row) => row.includes('Terminator Squad · '))
  const gone = rows.find((row) => row.includes('Terminator Squad (no longer available)'))
  expect([Boolean(built), /Illegal/.test(built ?? ''), /Illegal/.test(gone ?? ''), html.includes('a05a-33d3-6d3d-c133')]).toEqual([
    true,
    false,
    true,
    false,
  ])
})

it('marks only the unbuilt copy illegal where a built copy shares its entry ID, each row named as its own', () => {
  const picks = [{ entryId: 'sicaran' }, { entryId: 'sicaran', rulesVersion: 'earlier' }]
  const tank = { key: 0, name: 'Sicaran Battle Tank', points: 200, size: { models: 1 }, choices: [], enhancements: [], upgrades: [] }
  const unbuilt = {
    entryId: 'sicaran',
    entryName: 'Sicaran Venator',
    message: 'this saved datasheet is no longer available; choose a current unit',
    picks: [1],
  }
  const priced = { points: 200, detachments: [], unhandled: [], units: [tank], errors: [unbuilt] }
  const html = render(200, 200, { source: { ...draft, picks }, candidate: { ...draft, picks }, before: priced, after: priced })
  const rows = (html.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? []).filter((row) => row.includes('chip'))
  const built = rows.find((row) => row.includes('Sicaran Battle Tank · '))
  const gone = rows.find((row) => row.includes('Sicaran Venator (no longer available)'))
  expect([Boolean(built), /Illegal/.test(built ?? ''), /Illegal/.test(gone ?? '')]).toEqual([true, false, true])
})

it.each(['detachmentError', 'borrowedError'])('surfaces %s even when units are unchanged', (field) => {
  expect(render(65, 65, { after: { ...price(65), [field]: 'Invalid setup' } })).toMatch(
    /Needs attention[\s\S]*text-destructive[\s\S]*Invalid setup/,
  )
})

it('keeps unsupported checks visible in amber', () => {
  expect(render(65, 65, { after: { ...price(65), unhandled: ['Cannot check this restriction'] } })).toMatch(
    /text-discarded[^>]*>[\s\S]*Needs review[\s\S]*Cannot check this restriction/,
  )
})

it('does not show a clear legality result when a unit cannot be checked', () => {
  expect(render(65, 65, { after: { ...price(65), units: [] } })).not.toContain('No reported legality problems.')
})
