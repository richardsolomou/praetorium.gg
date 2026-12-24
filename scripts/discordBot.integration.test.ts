import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { compileCanonicalCatalogueFromSnapshot, loadCanonicalCatalogue } from '../src/server/canonicalCatalogue'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { loadRules } from '../src/server/rules'
import { compiledGlobalSearchIndex } from '../src/server/globalSearch'
import { hasTextTokens } from '../src/core/sourceText'
import { factionsFor } from '../src/shared/factionReferences'
import { completeSteps } from '../src/shared/steps'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import type { DiscordEmbed } from '../src/server/discordEmbed'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const exists = holdsSummaries(source)
const root = exists ? fs.realpathSync(source) : source

// The bot reads through the app; here it serves the installed snapshot.
const snapshot = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }))
vi.mock('../src/server/app', () => ({ app: () => snapshot.value }))
vi.stubEnv('CATALOGUE_DIR', root)

const { discordAnswer, discordChoices } = await import('../src/server/discordAnswers')
const { discordNames } = await import('../src/server/discordNames')

const ORIGIN = 'https://praetorium.gg'

describe.skipIf(!exists)('the Discord rules bot on the synced catalogue', () => {
  let names: ReturnType<typeof discordNames>

  beforeAll(() => {
    const catalogue = loadCatalogue(root)!
    const rules = loadRules(root, { iconDirectory: path.join(root, 'faction-icons'), catalogue })
    const canonical = loadCanonicalCatalogue(root) ?? compileCanonicalCatalogueFromSnapshot(catalogue, rules, root)
    const summaries = completeSteps(vsDataSummariesSteps(root, canonical?.ruleDocuments ?? rules?.ruleDocuments ?? []))
    const index = compiledGlobalSearchIndex(catalogue, rules, summaries)
    names = discordNames(index, rules)
    snapshot.value = {
      sync: () => ({ status: 'ready' }),
      catalogue: () => catalogue,
      rules: () => rules,
      canonicalCatalogue: () => canonical,
      factionsFor: async () => factionsFor(catalogue, rules),
      rulesFor: async () => rules,
      searchIndexFor: async () => index,
      vsDataSummaries: async () => summaries,
    }
  })

  it('answers the names it offers, inside Discord’s limits and with no unpublished text', async () => {
    const pairs = names.disposition.flatMap((you) => names.disposition.map((opponent) => ({ you: you.label, opponent: opponent.label })))
    const lookups = [
      // Every tenth of them, which still reads every army.
      ...(['unit', 'stratagem', 'detachment', 'rule'] as const).flatMap((command) =>
        names[command].filter((_, at) => at % 10 === 0).map(({ label }) => ({ command, options: { name: label } })),
      ),
      ...(['mission', 'layout'] as const).flatMap((command) => pairs.map((options) => ({ command, options }))),
    ]
    const wrong: unknown[] = []
    for (const { command, options } of lookups) {
      const answer = await discordAnswer(command, options, ORIGIN)
      const embed: DiscordEmbed | null = answer.outcome === 'answered' && 'embed' in answer ? answer.embed : null
      const fits =
        embed &&
        embed.title.length <= 256 &&
        embed.description.length <= 4096 &&
        embed.title.length + embed.description.length + (embed.footer?.text.length ?? 0) <= 6000
      if (!fits || hasTextTokens(embed.description)) wrong.push({ command, options, outcome: answer.outcome })
    }
    expect(lookups.length).toBeGreaterThan(300)
    expect(wrong).toEqual([])
  })

  it.each([
    [
      'unit',
      { name: 'Necron Warriors' },
      /T 4 · Sv 4\+[\s\S]*10 models: \d+ pts[\s\S]*Gauss flayer[\s\S]*\*\*Reanimation Protocols\*\*: \w/,
    ],
    ['stratagem', { name: 'Protocol of the Hungry Void' }, /\d CP · .*Fight phase[\s\S]*\*\*Effect:\*\*/],
    ['stratagem', { name: 'command re-roll' }, /Core · 1 CP/],
    ['detachment', { name: 'Awakened Dynasty' }, /\d DP[\s\S]*\*\*Command Protocols\*\*: \w[\s\S]*Veil of Darkness, \d+ pts/],
    ['rule', { name: '15.02' }, /Core Rules · 1 CP\n\n\w/],
    ['mission', { you: 'Take and Hold', opponent: 'Disruption' }, /You: Take and Hold plays[\s\S]*\d VP[\s\S]*Opponent: Disruption plays/],
    ['layout', { you: 'Take and Hold', opponent: 'Disruption', layout: 2 }, /Layout B[\s\S]*Attacker home: [\d.]+", [\d.]+"/],
  ] as const)('answers /%s for %o', async (command, options, description) => {
    const answer = await discordAnswer(command, options, ORIGIN)
    expect(answer).toMatchObject({ outcome: 'answered', embed: { description: expect.stringMatching(description) } })
    expect('embed' in answer && answer.embed.url).toMatch(
      new RegExp(`^${ORIGIN}/.*\\?utm_source=discord&utm_medium=bot&utm_campaign=${command}`),
    )
  })

  it('lists the detachments that share a stratagem’s name instead of choosing one', async () => {
    const answer = await discordAnswer('stratagem', { name: 'armour of contempt' }, ORIGIN)
    expect(answer).toMatchObject({
      outcome: 'ambiguous',
      embed: {
        description: expect.stringMatching(
          /Gladius Task Force[\s\S]*Black Spear Task Force|Black Spear Task Force[\s\S]*Gladius Task Force/,
        ),
      },
    })
  })

  it('says a force disposition it cannot find is not one, and lists nothing', async () => {
    expect(await discordAnswer('mission', { you: 'Take and Hold', opponent: 'zzqx' }, ORIGIN)).toMatchObject({ outcome: 'not_found' })
  })

  it('completes names, misspelt ones too, while the reference itself cannot be read', async () => {
    const readable = snapshot.value!
    snapshot.value = {
      ...readable,
      vsDataSummaries: async () => {
        throw new Error('completing a name must not read the reference')
      },
    }
    const choices = [await discordChoices('unit', 'captain'), await discordChoices('unit', 'necorn warrior')]
    snapshot.value = readable
    expect(choices.map(([first]) => first?.name)).toEqual(['Captain (Space Marines)', 'Necron Warriors (Necrons)'])
    expect(choices[0]!.length).toBeLessThanOrEqual(25)
  })
})
