import { afterEach, expect, it, vi } from 'vitest'
import { battlebaseNames, jsonPayloads } from './battlebaseData'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A chunk file whose only payload is one part of a dataset's tables, as the app's build writes it. */
const chunk = (data: object) =>
  `(self.webpackChunk=self.webpackChunk||[]).push([[1],{1:e=>{e.exports=JSON.parse('${JSON.stringify({ data })}')}}]);`

it('reads names from every dataset whose tables are split across chunk files, the current dataset winning', async () => {
  const main =
    'r.u=e=>"static/js/"+({12:"rosterData-latest-1",31:"rosterData-20260101-0",47:"rosterData-latest-0",58:"RosterDataLazyComponent",76:"rosterData-20260101-1",90:"root"}[e]||e)+"."+{12:"aa000001",31:"aa000002",47:"aa000003",58:"aa000004",76:"aa000005",90:"aa000006"}[e]+".chunk.js"'
  const files: Record<string, string> = {
    '/': '<script defer="defer" src="/static/js/main.abc123.js"></script>',
    '/static/js/main.abc123.js': main,
    '/static/js/rosterData-20260101-0.aa000002.chunk.js': chunk({
      factions: [{ id: 'faction-a', name: 'Ashen Host', alternativeName: null }],
      datasheets: [
        { id: 'sheet-retired', name: 'Retired Walker' },
        { id: 'sheet-kept', name: 'Old Lancers' },
      ],
      wargearItems: [{ id: 'item-old', name: 'Rust Blade' }],
      rosterUnitWargearEditSetWargearItems: [{ id: 'choice-old', wargearItemId: 'item-old' }],
      stratagems: [{ title: 'Old Gambit' }],
    }),
    '/static/js/rosterData-20260101-1.aa000005.chunk.js': chunk({
      models: [{ id: 'model-old', name: 'Walker Pilot' }],
      enhancements: [{ id: 'enhancement-old', name: 'Faded Crown' }],
      detachments: [{ id: 'detachment-old', name: 'Old Vanguard' }],
      forceDispositions: [{ id: 'disposition-a', name: 'Line Muster' }],
      defaultModelWargearLoadouts: [{ id: 'loadout-old', modelId: 'model-old', datasheetId: 'sheet-retired' }],
      defaultModelWargearLoadoutWargearSelections: [{ defaultModelLoadoutId: 'loadout-old', wargearChoiceId: 'choice-old', count: 1 }],
    }),
    '/static/js/rosterData-latest-0.aa000003.chunk.js': chunk({
      models: [{ id: 'model-new', name: 'Lancer' }],
      wargearItems: [{ id: 'item-new', name: 'Ember Lance' }],
      enhancements: [{ id: 'enhancement-new', name: 'Bright Crown' }],
      detachments: [{ id: 'detachment-new', name: 'Ember Vanguard' }],
    }),
    '/static/js/rosterData-latest-1.aa000001.chunk.js': chunk({
      factions: [{ id: 'faction-a', name: 'Ashen Host', alternativeName: 'Ashen Legion' }],
      datasheets: [{ id: 'sheet-kept', name: 'Ember Lancers' }],
      rosterUnitWargearEditSetWargearItems: [{ id: 'choice-new', wargearItemId: 'item-new' }],
      defaultModelWargearLoadouts: [{ id: 'loadout-new', modelId: 'model-new', datasheetId: 'sheet-kept' }],
      defaultModelWargearLoadoutWargearSelections: [{ defaultModelLoadoutId: 'loadout-new', wargearChoiceId: 'choice-new', count: 2 }],
      forceDispositions: [{ id: 'disposition-a', name: 'Battle Muster' }],
      stratagems: [{ title: 'Ember Gambit' }, { title: 'Old Gambit' }],
    }),
    '/static/js/root.aa000006.chunk.js': chunk({ routes: [] }),
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const body = files[new URL(String(input)).pathname]
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body)
  })

  await expect(battlebaseNames()).resolves.toEqual({
    factions: { 'faction-a': 'Ashen Legion' },
    datasheets: { 'sheet-retired': 'Retired Walker', 'sheet-kept': 'Ember Lancers' },
    models: { 'model-old': 'Walker Pilot', 'model-new': 'Lancer' },
    wargear: { 'choice-old': 'Rust Blade', 'choice-new': 'Ember Lance' },
    defaults: { 'sheet-retired/model-old/choice-old': 1, 'sheet-kept/model-new/choice-new': 2 },
    enhancements: { 'enhancement-old': 'Faded Crown', 'enhancement-new': 'Bright Crown' },
    detachments: { 'detachment-old': 'Old Vanguard', 'detachment-new': 'Ember Vanguard' },
    forceDispositions: { 'disposition-a': 'Battle Muster' },
    stratagems: ['Old Gambit', 'Ember Gambit'],
  })
})

it('decodes a JSON.parse payload with the escapes a minified script writes, without running it', () => {
  const script = String.raw`e.exports=JSON.parse('{"name":"Ka\'Bandha","body":"• 1 model\\nline","x":"\x41"}');alert(1)`
  expect(jsonPayloads(script)).toEqual([{ name: "Ka'Bandha", body: '• 1 model\nline', x: 'A' }])
})
