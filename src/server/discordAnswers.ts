import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { DiscordCommand } from '../contracts/discordCommands'
import type { ReferenceDocument } from '../contracts/reference'
import { momentsLabel } from '../core/awardTiming'
import { PHASES, TURN_SCOPES } from '../core/battlePhases'
import { uniqueBy } from '../core/collections'
import { costConditions } from '../core/datasheet'
import { withoutFactionPrefix } from '../core/name'
import { stratagemTiming } from '../core/reminders'
import { awardsOnce } from '../core/scoring'
import { withRuleSummaries } from '../core/sourceText'
import { joinKey } from '../core/text'
import { app } from './app'
import { link, pageEmbed, type Block, type DiscordEmbed } from './discordEmbed'
import { discordNames, matchingNames, NAME_KINDS, resolveName, typedName, type DiscordName, type NameKind } from './discordNames'
import { activeReferenceCorpus, referenceMissionMatchupFor } from './referenceApi'
import { referenceDocumentAt } from './referenceSearch'
import { referenceRecord } from './referenceService'

export type DiscordOptions = Readonly<Record<string, string | number | undefined>>
export type DiscordOutcome = 'answered' | 'ambiguous' | 'not_found' | 'invalid' | 'unavailable'
/** Only an `answered` command shows in the channel; the rest is for whoever asked. Typed text is never repeated. */
export type DiscordAnswer = { outcome: DiscordOutcome; embed: DiscordEmbed } | { outcome: DiscordOutcome; text: string }

const CHOICES_MAX = 25
const NO_SUMMARY = 'VS Data has no summary of this yet.'

const KIND_LABELS: Record<NameKind, string> = {
  unit: 'unit',
  stratagem: 'stratagem',
  detachment: 'detachment',
  rule: 'rule',
  disposition: 'force disposition',
}

const unavailable: DiscordAnswer = { outcome: 'unavailable', text: 'Praetorium’s reference is updating. Try again in a minute.' }

async function namesFor(command: DiscordCommand) {
  const kind = NAME_KINDS[command]
  const instance = app()
  if (!kind || instance.sync().status !== 'ready') return null
  const [index, rules] = await Promise.all([instance.searchIndexFor(), instance.rulesFor()])
  return index ? { kind, names: discordNames(index, rules)[kind] } : null
}

/** The names offered while a player types, matched by name alone and never through the reference search. */
export async function discordChoices(command: DiscordCommand, typed: string) {
  const held = await namesFor(command)
  if (!held) return []
  const { found } = matchingNames(held.names, typedName(typed))
  return uniqueBy(found, ({ label }) => label)
    .slice(0, CHOICES_MAX)
    .map(({ label }) => ({ name: label, value: label }))
}

/** An absolute page address on `origin`, tagged as docs/development/telemetry.md's campaign links are. */
function pageLink(origin: string, command: DiscordCommand, path: string) {
  const url = new URL(path, origin)
  url.searchParams.set('utm_source', 'discord')
  url.searchParams.set('utm_medium', 'bot')
  url.searchParams.set('utm_campaign', command)
  return url.href
}

type Links = (path: string) => string

export async function discordAnswer(command: DiscordCommand, options: DiscordOptions, origin: string): Promise<DiscordAnswer> {
  const links: Links = (path) => pageLink(origin, command, path)
  if (command === 'roll') return rolled(options)
  const held = await namesFor(command)
  if (!held) return unavailable
  const resolve = (option: string) => resolveName(held.names, typedName(String(options[option] ?? '')))
  if (command === 'mission' || command === 'layout') {
    const [you, opponent] = [resolve('you'), resolve('opponent')]
    if ('candidates' in you) return unmatched(held.kind, you.candidates, links)
    if ('candidates' in opponent) return unmatched(held.kind, opponent.candidates, links)
    return command === 'mission'
      ? missionAnswer(you.found, opponent.found, links)
      : layoutAnswer(you.found, opponent.found, options.layout, links)
  }
  const resolved = resolve('name')
  if ('candidates' in resolved) return unmatched(held.kind, resolved.candidates, links)
  const corpus = await activeReferenceCorpus()
  const document = corpus && referenceDocumentAt(corpus, resolved.found.url)
  if (!corpus || !document) return unavailable
  if (document.kind === 'rule') return ruleAnswer(document, resolved.found, links)
  // The names a kind lists are pages of its own record, or for a Stratagem its Detachment's.
  const data = withRuleSummaries(referenceRecord(corpus, null, document.id)?.data)
  if (command === 'unit') return unitAnswer(datasheetSchema.parse(data), document, resolved.found, links)
  const detachment = detachmentSchema.parse(data)
  return command === 'stratagem'
    ? stratagemAnswer(detachment, document, resolved.found, links)
    : detachmentAnswer(detachment, document, resolved.found, links)
}

function unmatched(kind: NameKind, candidates: readonly DiscordName[], links: Links): DiscordAnswer {
  const label = KIND_LABELS[kind]
  if (!candidates.length) return { outcome: 'not_found', text: `No ${label} has that name. Start typing and pick one from the list.` }
  return {
    outcome: 'ambiguous',
    embed: pageEmbed({
      title: `Which ${label}?`,
      url: links('/search'),
      blocks: [
        { entries: ['Run the command again and pick one from the list as you type.'] },
        { entries: candidates.map((entry) => `- ${link(entry.label, links(entry.url))}`) },
      ],
    }),
  }
}

const answered = (
  page: { title: string; path: string; blocks: Block[]; attribution?: readonly string[] },
  links: Links,
): DiscordAnswer => ({
  outcome: 'answered',
  embed: pageEmbed({ title: page.title, url: links(page.path), blocks: page.blocks, attribution: page.attribution }),
})

// What an answer reads of a published record: nothing a schema here does not name can reach a channel.
const summarySchema = z.object({ text: z.string() }).nullish()
const summarised = { name: z.string(), ruleSummary: summarySchema }
const datasheetSchema = z.object({
  name: z.string(),
  points: z.number().nullable(),
  keywords: z.array(z.string()),
  costs: z.array(
    z.object({
      models: z.string(),
      cost: z.string(),
      keyword: z.string().nullable(),
      faction: z.string().nullable(),
      detachment: z.string().nullable(),
      allied: z.string().optional(),
      mix: z.string().optional(),
      copies: z.string().optional(),
    }),
  ),
  profiles: z.array(z.object({ name: z.string(), kind: z.string(), values: z.array(z.object({ name: z.string(), value: z.string() })) })),
  abilities: z.array(z.object({ ...summarised, kind: z.string(), models: z.string().optional(), condition: z.string().optional() })),
})
const detachmentSchema = z.object({
  name: z.string(),
  points: z.number().nullable(),
  dispositions: z.array(z.string()),
  rules: z.array(z.object(summarised)),
  enhancements: z.array(z.object({ name: z.string(), points: z.number().nullable() })),
  upgrades: z.array(z.object({ name: z.string(), points: z.number().nullable() })),
  stratagems: z.array(
    z.object({
      ...summarised,
      cp: z.number().nullable(),
      type: z.string().nullable(),
      phases: z.array(z.enum(PHASES)),
      turn: z.enum(TURN_SCOPES).nullable(),
      windows: z.array(z.object({ phase: z.enum(PHASES), turn: z.enum(TURN_SCOPES) })).optional(),
    }),
  ),
})
type Datasheet = z.infer<typeof datasheetSchema>
type Detachment = z.infer<typeof detachmentSchema>

const line = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ')
const explained = ({ name, ruleSummary }: { name: string; ruleSummary?: { text: string } | null }) =>
  `**${name}**: ${ruleSummary?.text ?? NO_SUMMARY}`
const priced = ({ name, points }: { name: string; points: number | null }) => (points === null ? name : `${name}, ${points} pts`)

/** Each price once, over the run of unit sizes it covers, with what it applies under. */
function pointsLines({ costs, points }: Datasheet) {
  if (!costs.length) return points === null ? [] : [`${points} pts`]
  const runs: { from: string; to: string; cost: string; when: string }[] = []
  for (const row of costs) {
    const when = costConditions(row).join(' · ')
    const last = runs.at(-1)
    if (last && last.cost === row.cost && last.when === when) last.to = row.models
    else runs.push({ from: row.models, to: row.models, cost: row.cost, when })
  }
  return runs.map(({ from, to, cost, when }) => {
    const size = from === to ? `${from} ${from === '1' ? 'model' : 'models'}` : `${from}–${to} models`
    return line(`${size}: ${cost} pts`, when)
  })
}

const UNNAMED_VALUES = new Set(['Range', 'Keywords'])
const profileLine = ({ name, values }: Datasheet['profiles'][number], shown = true) =>
  line(shown && `**${name}**`, ...values.map((value) => (UNNAMED_VALUES.has(value.name) ? value.value : `${value.name} ${value.value}`)))

/** The unit's own abilities first: its army's rules are long, and every datasheet of the army repeats them. */
function abilityLines({ abilities }: Datasheet) {
  const isArmyRule = ({ kind }: { kind: string }) => kind === 'faction'
  return [...abilities.filter((ability) => !isArmyRule(ability)), ...abilities.filter(isArmyRule)].map((ability) => {
    const name = [ability.name, ability.models && `(${ability.models})`, ability.condition].filter(Boolean).join(' ')
    // A core ability held on a condition, as Stealth, has no summary of its own here; `/rule` explains the ability.
    return ability.kind === 'core' && !ability.ruleSummary ? `**${name}**` : explained({ ...ability, name })
  })
}

function unitAnswer(sheet: Datasheet, document: ReferenceDocument, found: DiscordName, links: Links): DiscordAnswer {
  const profiles = (kind: string) => sheet.profiles.filter((profile) => profile.kind === kind)
  const units = profiles('unit')
  const weapons = (kind: string) => [...new Set(profiles(kind).map((profile) => profileLine(profile)))]
  return answered(
    {
      title: sheet.name,
      path: document.url,
      attribution: document.attribution,
      blocks: [
        { entries: [found.context, ...units.map((profile) => profileLine(profile, units.length > 1))] },
        { heading: 'Datasheet points', entries: pointsLines(sheet) },
        { heading: 'Ranged weapons', entries: weapons('ranged-weapon') },
        { heading: 'Melee weapons', entries: weapons('melee-weapon') },
        {
          heading: 'Abilities',
          entries: abilityLines(sheet),
        },
        { heading: 'Keywords', entries: sheet.keywords.length ? [sheet.keywords.map(withoutFactionPrefix).join(', ')] : [] },
      ],
    },
    links,
  )
}

function stratagemAnswer(detachment: Detachment, document: ReferenceDocument, found: DiscordName, links: Links): DiscordAnswer {
  const card = detachment.stratagems.find((stratagem) => joinKey(stratagem.name) === joinKey(found.name))
  if (!card) return unavailable
  // The limit is not part of a reference record, so only the phases and the turn are said.
  const timing = stratagemTiming({ ...card, turn: card.turn ?? undefined, limit: 'phase' }).slice(0, -1)
  return answered(
    {
      title: card.name,
      path: document.url,
      attribution: document.attribution,
      blocks: [
        {
          entries: [
            found.context,
            // A card with no cost is one VS Data has yet to publish, whose timing is as unknown.
            card.cp === null ? 'VS Data has no cost or timing for this yet.' : line(`${card.cp} CP`, card.type, ...timing),
          ],
        },
        { entries: [card.ruleSummary?.text ?? NO_SUMMARY] },
      ],
    },
    links,
  )
}

function detachmentAnswer(detachment: Detachment, document: ReferenceDocument, found: DiscordName, links: Links): DiscordAnswer {
  return answered(
    {
      title: detachment.name,
      path: document.url,
      attribution: document.attribution,
      blocks: [
        { entries: [line(found.context, detachment.points !== null && `${detachment.points} DP`, detachment.dispositions.join(', '))] },
        { heading: 'Detachment rules', entries: detachment.rules.map(explained) },
        { heading: 'Enhancements', entries: detachment.enhancements.map(priced) },
        { heading: 'Upgrades', entries: detachment.upgrades.map(priced) },
        {
          heading: 'Stratagems',
          entries: detachment.stratagems.map(({ name, cp }) => line(name, cp !== null && `${cp} CP`)),
        },
      ],
    },
    links,
  )
}

function ruleAnswer(document: ReferenceDocument, found: DiscordName, links: Links): DiscordAnswer {
  const { sections, attribution } = withRuleSummaries(document)
  // A rule with no number, cost or summary has no section of its own, and a clarification's must not stand in for it.
  const rule = sections.find((section) => section.url === document.url)
  const others = sections.filter((section) => section !== rule)
  // A rule's own text is its number and cost; what it does is only ever its VS Data summary.
  const cost = rule?.text.split('\n').find((text) => /^\d+ CP$/.test(text))
  return answered(
    {
      title: found.code ? `${found.code} ${found.name}` : found.name,
      path: document.url,
      attribution,
      blocks: [
        { entries: [line(found.context, cost)] },
        { entries: [rule?.ruleSummary?.text ?? NO_SUMMARY] },
        {
          heading: 'Clarifications',
          entries: others.flatMap((section) => (section.ruleSummary ? [explained({ ...section, name: section.title })] : [])),
        },
      ],
    },
    links,
  )
}

async function pairing(you: DiscordName, opponent: DiscordName, includeObjectives: boolean) {
  const found = await referenceMissionMatchupFor({ yourDisposition: you.name, opponentDisposition: opponent.name, includeObjectives })
  return found && 'matchup' in found ? withRuleSummaries(found.matchup) : null
}
type Pairing = NonNullable<Awaited<ReturnType<typeof pairing>>>

/** VS Data's summary beside a published card or award, whose own type leaves it out. */
const summaryOf = (entry: object) => ('ruleSummary' in entry ? summarySchema.parse(entry.ruleSummary)?.text : undefined)

function primaryBlock(heading: string, { disposition, mission }: Pairing['you']): Block {
  const caps = [mission.roundCap && `${mission.roundCap} VP a round`, mission.gameCap && `${mission.gameCap} VP a game`].filter(Boolean)
  return {
    heading: `${heading}: ${disposition.name} plays ${mission.name}`,
    entries: [
      ...(caps.length ? [`Up to ${caps.join(', ')}`] : []),
      ...awardsOnce(mission.card?.awards ?? []).map(({ award, triggers }) => {
        const worth = `**${award.vp} VP**${award.per ? ` ${award.per}` : ''}${award.max === null ? '' : `, up to ${award.max} VP`}`
        return `${line(worth, momentsLabel(triggers))}\n${summaryOf(award) ?? NO_SUMMARY}`
      }),
      ...(mission.card?.actions ?? []).map(
        (action) => `Action: ${explained({ name: action.name, ruleSummary: { text: summaryOf(action) ?? NO_SUMMARY } })}`,
      ),
    ],
  }
}

async function missionAnswer(you: DiscordName, opponent: DiscordName, links: Links): Promise<DiscordAnswer> {
  const found = await pairing(you, opponent, false)
  if (!found) return unavailable
  return answered(
    {
      title: `${you.name} vs ${opponent.name}`,
      path: found.url,
      attribution: found.attribution,
      blocks: [
        { entries: [line(found.pack.name, `Deployments: ${found.deployments.map(({ name }) => name).join(', ')}`)] },
        primaryBlock('You', found.you),
        // Both sides of a mirror play the one mission.
        ...(you.name === opponent.name ? [] : [primaryBlock('Opponent', found.opponent)]),
      ],
    },
    links,
  )
}

type Marker = NonNullable<NonNullable<Pairing['terrain'][number]['objectives']>>[number]
/** Positions to a tenth of an inch, which is closer than a tape measure places a marker. */
const inches = (distance: number) => `${Math.round(distance * 10) / 10}"`
const markerLine = (marker: Marker) => {
  const role = marker.type === 'central' ? 'Central' : `${marker.player === 'attacker' ? 'Attacker' : 'Defender'} ${marker.type}`
  return `- ${role}: ${inches(marker.position.x)}, ${inches(marker.position.y)}`
}

async function layoutAnswer(
  you: DiscordName,
  opponent: DiscordName,
  variant: string | number | undefined,
  links: Links,
): Promise<DiscordAnswer> {
  const found = await pairing(you, opponent, true)
  if (!found) return unavailable
  const layouts = found.terrain.filter((layout) => variant === undefined || layout.variant === variant)
  if (!layouts.length) return { outcome: 'not_found', text: 'That pairing has no such layout. Leave the layout out to see them all.' }
  const deployments = new Map(found.deployments.map(({ id, name }) => [id, name]))
  return answered(
    {
      title: `${you.name} vs ${opponent.name}: battlefield layouts`,
      path: layouts.length === 1 && layouts[0]!.url ? layouts[0]!.url : found.url,
      attribution: found.attribution,
      blocks: [
        { entries: [line(found.pack.name, 'objective markers in inches from the left and top edges of the map')] },
        ...layouts.map(({ name, url, deploymentId, objectives }) => ({
          entries: [
            [
              line(`**${url ? link(name, links(url)) : name}**`, deploymentId && deployments.get(deploymentId)),
              ...(objectives?.map(markerLine).toSorted() ?? ['- Objective markers not confirmed for this layout']),
            ].join('\n'),
          ],
        })),
      ],
    },
    links,
  )
}

/** The most dice one roll takes, and the most it lists one by one rather than counting each face. */
const DICE_MAX = 100
const DICE_LISTED = 10

/** A dice expression to roll. The simulator's `diceExpression` stops at 10 dice, the most a weapon's odds are worked out for. */
function diceToRoll(typed: string) {
  const match = /^(\d{0,3})D([36])(?:\+(\d{1,2}))?$/i.exec(typed.replaceAll(/\s/g, ''))
  const dice = Number(match?.[1] || 1)
  return match && dice >= 1 && dice <= DICE_MAX ? { dice, sides: Number(match[2]), bonus: Number(match[3] ?? 0) } : null
}

function rolled({ dice: typed, target }: DiscordOptions): DiscordAnswer {
  const expression = diceToRoll(String(typed ?? ''))
  if (!expression) return { outcome: 'invalid', text: `Roll up to ${DICE_MAX} D6 or D3, with an optional bonus, such as 5D6 or D3+1.` }
  const { dice, sides, bonus } = expression
  const rolls = Array.from({ length: dice }, () => randomInt(1, sides + 1)).toSorted((left, right) => right - left)
  const faces = Array.from({ length: sides }, (_, at) => sides - at)
  const shown =
    dice > DICE_LISTED
      ? faces.map((face) => `**${face}** × ${rolls.filter((value) => value === face).length}`).join(' · ')
      : rolls.map((value) => `**${value}**`).join(' ')
  const lines = [`${shown}${bonus ? ` + ${bonus}` : ''}`]
  if (dice > 1 || bonus) lines.push(`Total ${rolls.reduce((sum, value) => sum + value, bonus)}`)
  if (typeof target === 'number') lines.push(`${rolls.filter((value) => value >= target).length} of ${dice} rolled ${target}+`)
  return { outcome: 'answered', embed: { title: `${dice}D${sides}${bonus ? `+${bonus}` : ''}`, description: lines.join('\n') } }
}
