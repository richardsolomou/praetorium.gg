import { useReferenceFaction } from './useReferenceFaction'
import { AbilityRows, ChipRow } from '../../../components/ChipRow'
import { FactionReferenceLink } from '../../../components/FactionReferenceLink'
import { useQuery } from '@tanstack/react-query'
import { Flag, MessageSquareWarning } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Link, useParams } from '@tanstack/react-router'
import { FactionBreadcrumb } from './FactionBreadcrumb'
import { datasheetProfilesByKind, isWrittenInvulnerableSave, NON_STATLINE_KINDS, statlineValues } from '../../../../core/datasheetStructure'
import { abilityRecordKey } from '../../../../core/datasheet'
import type { Datasheet, StructuredDatasheetProfile } from '../../../../contracts/catalogue'
import {
  abilityPicks,
  abilitySectionOf,
  abilitySections,
  attachmentGroups,
  printsTransportRule,
  referenceAbilities,
} from '../../../datasheet'
import { useHiddenDatasheetSources } from '../../../datasheetSources'
import { routeSlug } from '../../../../core/slug'
import { datasheetSlugQuery, referenceChangesQuery, topFinishUnitListsQuery } from '../../../queries'
import { PriceRows, UnitFacts } from './UnitFacts'
import { priceRows } from '../../../datasheetSummary'
import { baseFootprints } from './hobbyKitBases'
import { HobbyKitCard } from '../../../components/HobbyKitCard'
import { changeDetail } from '../../../catalogueChanges'
import { useDateFormatting } from '../../../dates'
import { FactionMark } from '../../../components/FactionMark'
import { DatasheetAddMenu } from './DatasheetAddMenu'
import { AddToRoster } from '../../rosters/ReferenceRosterActions'
import { DatasheetPhotos } from './DatasheetPhotos'
import { SimulateDatasheet } from '../../simulator/SimulateDatasheet'
import { ModelPhotosLink } from '../../../components/ModelPhotosLink'
import { GRANTED_TAG_CLASS, Keyword, KEYWORD_TAG_CLASS, type KeywordRule, UnitKeywords } from '../../../components/Keyword'
import { characteristicProfileGroups, ProfileTable, ReferenceAnchors } from '../../../components/DatasheetProfiles'
import { ProfileRules } from '../../rosters/ProfileRules'
import { RuleText, SummaryById } from '../../../components/RuleText'
import { Blocks, blocksText, RuleSummarySkeleton, RuleSummaryText, Runs, textOf } from '../../../components/RuleSummaryText'
import type { RuleSummary } from '../../../../contracts/rules'
import { useTransportCapacity } from '../../../components/TransportCapacity'
import { DatasheetUnit, datasheetUnit, unitOptions, useVsDataUnit } from '../../../components/UnitFromVsData'
import { unitComposition, unitLoadout } from '../../../../shared/vsDataUnitLines'
import { InvulnerableSaveRows, InvulnerableSaves, shownSaves, unitModels } from '../../../components/InvulnerableSaves'
import { PageContent, PageHeader } from '../../../components/Page'
import { groupBy } from '../../../../core/collections'
import { formatList } from '../../../../core/text'
import { rulesVersionLabel } from '../../../../core/catalogueEdition'
import { reportDataProblem } from '../../feedback/support'
import { SectionHeading } from '../../../components/SectionHeading'
import { countLabel } from '../../../text'
import { recordLabel } from '../../../../core/tournamentRecord'
import { TournamentListSources } from '../../rosters/TournamentListSources'
import { FactionGames } from './FactionGames'
import { NextStep } from '../NextStep'
import { ContinueGuestDraft } from '../../rosters/ContinueGuestDraft'
import type { ListedEntries } from '../../../../core/listedUnits'
import { datasheetMatchup } from '../../../../contracts/simulatorState'
import { useLightFirstPaint } from '../../shell/useLightFirstPaint'

/**
 * As a printed datasheet: weapons, psychic abilities and wargear beside abilities and composition. A phone has one column, in
 * which `order` puts what a turn needs first.
 */
const DATASHEET_COLUMNS = 'grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr]'

export function FactionDatasheet() {
  const params = useParams({ strict: false })
  const faction = useReferenceFaction()
  const { data: sheet } = useQuery(datasheetSlugQuery(faction?.id ?? '', params.entryId ?? ''))
  const vsDataSaves = useVsDataUnit(faction?.id ?? '', sheet?.id ?? '', Boolean(faction && sheet), sheet?.vsUnitId)?.invulnerableSaves
  // A phone draws the sheet down to its weapons, which fill its screen, and adds the sections below once that has painted.
  const staging = useLightFirstPaint()
  if (!sheet || !faction) return null
  const structured = datasheetProfilesByKind(sheet)
  const unitGroups = characteristicProfileGroups(structured.unit)
  const unit = unitGroups.map((group) => group[0]!)
  const unitAnchorIds = new Map(unitGroups.map((group) => [group[0]!.id, group.map((profile) => profile.id)]))
  // VS Data's saves replace the catalogue's figure, which shows while they load in the same place, so nothing moves.
  const saves = shownSaves(sheet, vsDataSaves)
  const ranged = structured.ranged
  const melee = structured.melee
  // The save shown above stands for the catalogue's ability writing it out.
  const abilities = referenceAbilities(sheet.abilities, sheet.attachments).filter(
    (ability) => !saves.length || !isWrittenInvulnerableSave(ability.name),
  )
  const visibleAbilityIds = new Set(abilities.map((ability) => ability.id))
  const relationshipAbilityIds = sheet.abilities.filter((ability) => !visibleAbilityIds.has(ability.id)).map((ability) => ability.id)

  const unitKey = datasheetUnit(faction.id, sheet.id)
  return (
    <DatasheetUnit.Provider value={unitKey}>
      <main id="summary" className="w-full">
        <PageHeader
          icon={Flag}
          faction={faction}
          title={sheet.name}
          media={<FactionMark faction={faction} />}
          actions={
            <div className="flex flex-wrap items-center gap-1">
              <AddToRoster faction={faction} entryId={sheet.id} name={sheet.name} />
              <DatasheetAddMenu entryId={sheet.id} listedAs={faction.listedAs} name={sheet.name} />
              <SimulateDatasheet catalogueId={faction.id} entryId={sheet.id} />
              <ModelPhotosLink name={sheet.name} />
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Something wrong?"
                      onClick={() =>
                        reportDataProblem({
                          from: 'datasheet',
                          name: sheet.name,
                          faction: faction.displayName,
                          rulesVersion: rulesVersionLabel(faction),
                          catalogueId: faction.id,
                          entryId: sheet.id,
                        })
                      }
                    />
                  }
                >
                  <MessageSquareWarning aria-hidden />
                </TooltipTrigger>
                <TooltipContent role="tooltip" side="bottom">
                  Something wrong?
                </TooltipContent>
              </Tooltip>
            </div>
          }
        >
          <UnitFacts sheet={sheet} />
        </PageHeader>
        <PageContent className="space-y-6">
          <FactionBreadcrumb faction={faction} datasheets />
          <ContinueGuestDraft surface="datasheet" />

          {unit.length || saves.length ? (
            <div>
              {unit.length === 1 && unit[0] ? <UnitCharacteristics profile={unit[0]} anchorIds={unitAnchorIds.get(unit[0].id)} /> : null}
              {unit.length > 1 ? (
                <ProfileTable
                  statline="page"
                  profiles={unit}
                  omit={NON_STATLINE_KINDS}
                  keywordRules={sheet.keywordRules}
                  anchorIds={unitAnchorIds}
                  renderFoot={
                    saves.length
                      ? (columns) => <InvulnerableSaveRows saves={saves} models={unitModels(sheet)} look="page" columns={columns} />
                      : undefined
                  }
                />
              ) : null}
              {saves.length && unit.length <= 1 ? <InvulnerableSaves saves={saves} models={unitModels(sheet)} look="page" /> : null}
            </div>
          ) : null}
          <div className={DATASHEET_COLUMNS}>
            {ranged.length || melee.length ? (
              <div className="min-w-0 space-y-6">
                {ranged.length ? <ProfileTable title="Ranged weapons" profiles={ranged} keywordRules={sheet.keywordRules} /> : null}
                {melee.length ? <ProfileTable title="Melee weapons" profiles={melee} keywordRules={sheet.keywordRules} /> : null}
              </div>
            ) : null}
            {staging ? null : (
              <>
                <div className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block lg:min-w-0 lg:space-y-6">
                  <div className="order-2 min-w-0 space-y-6">
                    <Abilities
                      abilities={abilities.filter((ability) => !isPsychicAbility(ability))}
                      rules={sheet.keywordRules}
                      catalogueId={faction.id}
                      summaries={sheet.abilitySummaries}
                    />
                    <ProfileRules profiles={sheet.profiles} rules={sheet.keywordRules} compact />
                    <TransportReference
                      rule={printsTransportRule(sheet)}
                      profiles={structured.transport}
                      abilities={abilities}
                      catalogueId={faction.id}
                      entryId={sheet.id}
                      vsUnitId={sheet.vsUnitId}
                    />
                  </div>
                  <div className="order-4 min-w-0 empty:hidden">
                    <UnitComposition sheet={sheet} catalogueId={faction.id} />
                  </div>
                  <div className="order-6 min-w-0 empty:hidden">
                    <PointsAndBase sheet={sheet} />
                  </div>
                </div>
                <div className="contents lg:col-start-1 lg:block lg:min-w-0 lg:space-y-6">
                  <div className="order-3 min-w-0 empty:hidden">
                    <PsychicAbilities
                      abilities={abilities.filter(isPsychicAbility)}
                      rules={sheet.keywordRules}
                      catalogueId={faction.id}
                      summaries={sheet.abilitySummaries}
                    />
                  </div>
                  <div className="order-5 min-w-0 empty:hidden">
                    <WargearOptions sheet={sheet} catalogueId={faction.id} />
                  </div>
                </div>
              </>
            )}
          </div>
          {staging ? null : (
            <>
              {sheet.keywords.length ? (
                <UnitKeywords id="keyword-rules" className="phone-bleed border-y border-edge bleed-px-3 py-3" sheet={sheet} />
              ) : null}
              <Relationships sheet={sheet} listedAs={faction.listedAs} abilityIds={relationshipAbilityIds} />
              <PrintTheBases sheet={sheet} />
              <TopFinishLists faction={faction} entryId={sheet.id} slug={sheet.slug} name={sheet.name} />
              <PointsChanges faction={faction} slug={sheet.slug} />
              <DatasheetPhotos entryId={sheet.id} name={sheet.name} />
              <FactionGames faction={faction} />
              <DatasheetNextStep faction={faction} sheet={sheet} />
            </>
          )}
        </PageContent>
      </main>
    </DatasheetUnit.Provider>
  )
}

type DisplayAbility = Datasheet['abilities'][number]
type AbilityKind = DisplayAbility['kind']
const noAnchorIds: readonly string[] = []

/** The kinds that keep a section of their own after the Abilities block, as in the roster editor's datasheet. */
const SEPARATE_ABILITY_KINDS = ['rule', 'upgrade', 'wargear'] as const

export function Abilities({
  abilities,
  rules,
  catalogueId,
  summaries,
}: {
  abilities: DisplayAbility[]
  rules: KeywordRule[]
  /** The catalogue whose rules version an ability the catalogue prints no text for is read in, by its VS Data id. */
  catalogueId?: string
  /** As the server found them with the sheet, so the page's HTML carries them. */
  summaries?: Readonly<Record<string, RuleSummary | null>>
}) {
  const cards = (found: DisplayAbility[]) => (
    <AbilityCards abilities={found} rules={rules} catalogueId={catalogueId} summaries={summaries} />
  )
  const chips = (found: DisplayAbility[]) =>
    found.map((ability) => (
      <span id={`ability-${ability.id}`} key={ability.id} className="inline-flex scroll-mt-header">
        <Keyword
          name={ability.name}
          rules={ability.description ? [{ name: ability.name, description: ability.description }] : []}
          className={ability.source ? GRANTED_TAG_CLASS : KEYWORD_TAG_CLASS}
          note={ability.source ? `Added by ${ability.source}` : undefined}
          condition={ability.condition}
          grantSource={ability.source}
          highlightNote={false}
          summaryKey={abilityRecordKey(ability)}
          record={ability.vsDataId && catalogueId ? { catalogueId, id: ability.vsDataId } : undefined}
        />
      </span>
    ))
  const { picks, always } = abilityPicks(abilities)
  const of = (kind: AbilityKind) => always.filter((ability) => abilitySectionOf(ability) === kind)
  const core = of('core')
  const faction = of('faction')
  const datasheet = of('datasheet')
  // As on a printed datasheet and in the roster editor: one Abilities block, its core abilities and army rules in a table
  // over the datasheet's own.
  const block =
    core.length || faction.length || datasheet.length ? (
      <section key="abilities" id="abilities">
        <SectionHeading title="Abilities" />
        {core.length || faction.length ? (
          <AbilityRows>
            {core.length ? <ChipRow label="Core abilities">{chips(core)}</ChipRow> : null}
            {faction.length ? (
              <ChipRow label="Army rules">
                {chips(faction)}
                {faction.flatMap((ability) =>
                  ability.holdsKeyword === undefined
                    ? []
                    : [<ArmyRuleKeyword key={ability.id} name={ability.name} held={ability.holdsKeyword} />],
                )}
              </ChipRow>
            ) : null}
          </AbilityRows>
        ) : null}
        {datasheet.length ? (
          <div className={core.length || faction.length ? '[&>div]:border-t-0' : undefined}>{cards(datasheet)}</div>
        ) : null}
      </section>
    ) : null
  return [
    block,
    ...picks.map(({ ability, options }) => (
      <section id={`ability-${ability.id}`} key={ability.id} className="scroll-mt-header">
        <SectionHeading title={ability.name} count={options.length} />
        <div className="mb-3">
          <AbilityRule ability={ability} rules={rules} catalogueId={catalogueId} summary={summaries?.[ability.id]} />
        </div>
        {cards(options)}
      </section>
    )),
    ...SEPARATE_ABILITY_KINDS.map((kind) => {
      const found = of(kind)
      return found.length ? (
        <section key={kind}>
          <SectionHeading title={abilitySections[kind]} count={found.length} />
          {cards(found)}
        </section>
      ) : null
    }),
  ]
}

function AbilityCards({ abilities, rules, catalogueId, summaries }: Parameters<typeof Abilities>[0]) {
  return (
    <div className="phone-bleed border-t border-edge">
      {abilities.map((ability) => (
        <article id={`ability-${ability.id}`} key={ability.id} className="scroll-mt-header border-b border-edge bleed-px-2 py-3">
          <h3 className="text-sm">{ability.source ?? ability.name}</h3>
          {ability.source ? <p className="eyebrow mt-1">{ability.name}</p> : null}
          <AbilityRule ability={ability} rules={rules} catalogueId={catalogueId} summary={summaries?.[ability.id]} />
        </article>
      ))}
    </div>
  )
}

/** An ability's rule: the summary the server found with the sheet, else as the page reads it once its rules version loads. */
function AbilityRule({
  ability,
  rules,
  catalogueId,
  summary,
}: {
  ability: DisplayAbility
  rules: KeywordRule[]
  catalogueId?: string
  summary: RuleSummary | null | undefined
}) {
  if (summary) return <RuleSummaryText summary={summary} />
  if (ability.description)
    return (
      <RuleText
        text={ability.description}
        rules={rules}
        name={ability.name}
        abilityId={ability.id}
        vsDataId={ability.vsDataId}
        catalogueId={catalogueId}
      />
    )
  return ability.vsDataId && catalogueId ? <SummaryById catalogueId={catalogueId} id={ability.vsDataId} /> : null
}

/**
 * Whether the unit holds the keyword an army rule is named for, as SYNAPSE for Synapse: every datasheet of the army
 * repeats the rule, so the rule alone would read as the unit having it.
 */
function ArmyRuleKeyword({ name, held }: { name: string; held: boolean }) {
  const keyword = name.toUpperCase()
  return (
    <p className="text-xs text-dim">
      {held
        ? `This unit has the ${keyword} keyword.`
        : `This unit doesn't have the ${keyword} keyword. Every datasheet of the army lists the ${name} army rule.`}
    </p>
  )
}

function DatasheetNextStep({ faction, sheet }: { faction: NonNullable<ReturnType<typeof useReferenceFaction>>; sheet: Datasheet }) {
  const { data: winning } = useQuery(topFinishUnitListsQuery(faction.id, sheet.id))
  if (!faction.detachments.length && !faction.withoutDetachments) return null
  const linkClass = 'text-sm text-dim underline decoration-runner-hi underline-offset-4 hover:text-bone'
  return (
    <NextStep
      title={`Build a list with ${sheet.name}`}
      description={`Your faction is already filled in, with ${sheet.name} added.`}
      action={<AddToRoster faction={faction} entryId={sheet.id} name={sheet.name} closing />}
      links={
        <>
          <Link to="/simulator" search={{ s: datasheetMatchup(faction.id, sheet.id, 'attacker'), from: 'datasheet' }} className={linkClass}>
            Simulate {sheet.name}
          </Link>
          {winning?.of ? (
            <Link
              to="/rosters"
              search={{
                view: 'discover',
                source: 'tournament',
                faction: routeSlug(faction.displayName),
                ...(winning.lists.length ? { unit: sheet.slug } : {}),
              }}
              className={linkClass}
            >
              {winning.lists.length
                ? `${countLabel(winning.lists.length, 'winning list')} ${winning.lists.length === 1 ? 'takes' : 'take'} it`
                : `${countLabel(winning.of, 'winning list')} for ${faction.displayName}`}
            </Link>
          ) : null}
        </>
      }
    />
  )
}

const SHOWN_LISTS = 5

function TopFinishLists({
  faction,
  entryId,
  slug,
  name,
}: {
  faction: { id: string; displayName: string }
  entryId: string
  slug: string
  name: string
}) {
  const { data } = useQuery(topFinishUnitListsQuery(faction.id, entryId))
  const { date } = useDateFormatting()
  if (!data?.lists.length) return null
  const { lists, of } = data
  const tallied = (values: readonly number[]) =>
    [...groupBy(values, (value) => value)].toSorted(([left], [right]) => left - right).map(([value, all]) => [value, all.length] as const)
  const copies = tallied(lists.map((list) => list.models.length))
  const sizes = tallied(lists.flatMap((list) => list.models))
  return (
    <section id="top-finish-lists">
      <SectionHeading title="Top tournament finishes" count={lists.length} />
      <p className="text-sm text-dim">
        {lists.length} of the {of} {faction.displayName} lists that went undefeated or lost one game at tournaments outside Praetorium take{' '}
        {name}. The lists come from <TournamentListSources />.
      </p>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="eyebrow self-center">Copies</dt>
        <dd className="readout text-bone">{copies.map(([count, taking]) => `${count}× in ${countLabel(taking, 'list')}`).join(' · ')}</dd>
        {sizes.length > 1 ? (
          <>
            <dt className="eyebrow self-center">Unit size</dt>
            <dd className="readout text-bone">
              {sizes.map(([models, units]) => `${countLabel(models, 'model')} in ${countLabel(units, 'unit')}`).join(' · ')}
            </dd>
          </>
        ) : null}
      </dl>
      <ul className="mt-3 phone-bleed border-t border-edge">
        {lists.slice(0, SHOWN_LISTS).map((list) => (
          <li key={list.id}>
            {/* Opening a list imports it on the server, so passing a pointer or a finger over links must not ask for each. */}
            <Link
              to="/rosters/winning/$listId"
              params={{ listId: list.id }}
              preload={false}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-edge bleed-px-2 py-2.5 text-sm transition-colors hover:bg-raised"
            >
              <span className="chip shrink-0">{recordLabel(list.record)}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{list.event.name}</span>
              {list.models.length > 1 ? <span className="readout text-xs text-dim">{list.models.length}×</span> : null}
              <span className="readout text-xs text-dim">{date(Date.parse(list.event.date))}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/rosters"
        search={{ view: 'discover', source: 'tournament', faction: routeSlug(faction.displayName), unit: slug }}
        className="mt-2 inline-block text-sm text-dim underline decoration-runner-hi underline-offset-4 hover:text-bone"
      >
        {lists.length > SHOWN_LISTS ? `All ${countLabel(lists.length, 'list')}` : 'Discover tournament lists'}
      </Link>
    </section>
  )
}

/** All but the prices and base size come from VS Data. */
function UnitComposition({ sheet, catalogueId }: { sheet: Datasheet; catalogueId: string }) {
  const unit = useVsDataUnit(catalogueId, sheet.id, true, sheet.vsUnitId)
  if (unit === null) return null
  return (
    <section id="loadout">
      <SectionHeading title="Unit composition" />
      <div className="phone-bleed space-y-2 border-y border-edge bleed-px-2 py-3 text-sm text-dim">
        {unit ? (
          <>
            <ul className="list-disc space-y-0.5 pl-4">
              {unitComposition(unit).map((line) => (
                <li key={textOf(line)}>
                  <Runs runs={line} />
                </li>
              ))}
            </ul>
            {equippedLines(unit).map(({ who, what }) => (
              <p key={who + what}>
                <strong className="font-semibold text-bone">{who}</strong> {what}
              </p>
            ))}
          </>
        ) : (
          <RuleSummarySkeleton className="mt-0" />
        )}
      </div>
    </section>
  )
}

/**
 * What each kind of model starts with, said once where they all carry the same, in our words rather than the
 * datasheet's.
 */
function equippedLines(unit: NonNullable<ReturnType<typeof useVsDataUnit>>): { who: string; what: string }[] {
  // Where a kind of model starts with several loadouts, VS Data's own lines say how many hold each.
  if (unit.options.some((option) => option.defaults?.length)) return unitLoadout(unit).map((line) => ({ who: '', what: textOf(line) }))
  const carried = unit.models.flatMap(({ name, max, wargear }) =>
    wargear.length
      ? [{ name, max, what: `${formatList(wargear.map(([piece, count]) => (count > 1 ? `${count} × ${piece}` : piece)))}.` }]
      : [],
  )
  const [first] = carried
  if (!first) return []
  if (carried.length === unit.models.length && carried.every(({ what }) => what === first.what))
    return [{ who: carried.length === 1 && first.max === 1 ? 'It starts with' : 'Every model starts with', what: first.what }]
  return carried.map(({ name, max, what }) => ({ who: `${max === 1 ? '' : 'Every '}${name} starts with`, what }))
}

function PointsAndBase({ sheet }: { sheet: Datasheet }) {
  if (!sheet.costs.length && !sheet.baseSize) return null
  return (
    <section id="points">
      <SectionHeading title="Points and base" />
      <div className="phone-bleed space-y-3 border-y border-edge bleed-px-2 py-3">
        <PriceRows rows={priceRows(sheet.costs)} />
        {sheet.baseSize ? <p className="text-sm whitespace-pre-line text-dim">Base size: {sheet.baseSize}</p> : null}
      </div>
    </section>
  )
}

const isPsychicAbility = (ability: { name: string }) => /\(psychic level \d+\)$/i.test(ability.name)

/** A psyker's powers, which a printed datasheet lists under its weapons rather than among its abilities. */
function PsychicAbilities({
  abilities,
  rules,
  catalogueId,
  summaries,
}: Pick<Parameters<typeof Abilities>[0], 'abilities' | 'rules' | 'catalogueId' | 'summaries'>) {
  if (!abilities.length) return null
  return (
    <section>
      <SectionHeading title="Psychic abilities" count={abilities.length} />
      <AbilityCards abilities={abilities} rules={rules} catalogueId={catalogueId} summaries={summaries} />
    </section>
  )
}

function WargearOptions({ sheet, catalogueId }: { sheet: Datasheet; catalogueId: string }) {
  const unit = useVsDataUnit(catalogueId, sheet.id, true, sheet.vsUnitId)
  const options = unit ? unitOptions(unit) : []
  if (!options.length) return null
  return (
    <section id="wargear">
      <SectionHeading title="Wargear options" />
      <ul className="phone-bleed list-disc space-y-1.5 border-y border-edge bleed-px-3 py-3 text-sm text-dim">
        {options.map((option) => (
          <li key={blocksText(option)} className="ml-4 space-y-0.5">
            <Blocks blocks={option} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function PrintTheBases({ sheet }: { sheet: Datasheet }) {
  const footprints = baseFootprints(sheet.baseSize)
  const [first] = footprints
  if (!first) return null
  const size = (footprint: string) => `${footprint.replace('x', '×')}mm`
  const several = footprints.length > 1
  return (
    <HobbyKitCard
      className="phone-bleed bleed-px-0"
      title={several ? 'Need bases for this unit?' : `Need a ${size(first)} base?`}
      description="A free, open-source companion to Praetorium for your 3D printer."
      links={footprints.map((footprint) => ({ label: several ? size(footprint) : 'Open in HobbyKit', to: `/#base=${footprint}` }))}
    />
  )
}

function PointsChanges({ faction, slug }: { faction: { slug: string; displayName: string }; slug: string }) {
  const { data: changes } = useQuery(referenceChangesQuery({ kind: 'datasheet', faction: faction.slug, slug }))
  const { date } = useDateFormatting()
  if (!changes?.length) return null
  return (
    <section id="points-changes">
      <SectionHeading title="Points changes" />
      <ul className="phone-bleed border-t border-edge">
        {changes.map(({ recordedAt, change }) => (
          <li
            key={`${recordedAt}${JSON.stringify(change)}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-edge bleed-px-2 py-2.5 text-sm"
          >
            <span className="readout font-semibold">{date(recordedAt)}</span>
            <span className="readout text-xs text-bone">{changeDetail(change)}</span>
          </li>
        ))}
      </ul>
      <Link
        to="/data-updates/$catalogueId"
        params={{ catalogueId: routeSlug(faction.displayName) }}
        className="mt-2 inline-block text-sm text-dim underline decoration-runner-hi underline-offset-4 hover:text-bone"
      >
        All {faction.displayName} data updates
      </Link>
    </section>
  )
}

/** Another datasheet, not this unit's keyword, so it stays neutral beside the green keywords. */
const RELATIONSHIP_TAG = 'chip inline-flex min-h-6 items-center border-edge py-0.5 leading-none text-dim hover:text-bone'

export function Relationships({
  sheet,
  listedAs,
  abilityIds = noAnchorIds,
}: {
  sheet: Pick<Datasheet, 'attachments' | 'leadsBeside' | 'leaders' | 'supporters'>
  listedAs?: ListedEntries
  abilityIds?: readonly string[]
}) {
  const hidden = useHiddenDatasheetSources()
  const groups = attachmentGroups(sheet, hidden, listedAs)
  if (!groups.length) return <ReferenceAnchors prefix="ability" ids={abilityIds} />
  return (
    <section id="relationships">
      <ReferenceAnchors prefix="ability" ids={abilityIds} />
      <SectionHeading title="Attachments" />
      <div className="grid gap-y-4 md:grid-cols-2 md:gap-x-6">
        {groups.map(({ title, relationships, notes }) => (
          <div key={title}>
            <h3 className="eyebrow mb-2">{title}</h3>
            <div className="flex flex-wrap gap-1">
              {relationships.map(({ name, route }) =>
                route ? (
                  <FactionReferenceLink
                    key={name}
                    to="/factions/$catalogueId/datasheets/$entryId"
                    params={{ catalogueId: route.catalogueId, entryId: route.slug }}
                    className={RELATIONSHIP_TAG}
                  >
                    {name}
                  </FactionReferenceLink>
                ) : (
                  <span key={name} className={RELATIONSHIP_TAG}>
                    {name}
                  </span>
                ),
              )}
            </div>
            {notes?.map((note) => (
              <p key={note} className="mt-2 text-sm text-dim">
                {note}
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

type DisplayProfile = StructuredDatasheetProfile

function UnitCharacteristics({ profile, anchorIds = noAnchorIds }: { profile: DisplayProfile; anchorIds?: readonly string[] }) {
  const values = statlineValues(profile.values)
  return (
    <section id={`profile-${profile.id}`}>
      <ReferenceAnchors prefix="profile" ids={anchorIds.filter((id) => id !== profile.id)} />
      <div className="phone-bleed grid grid-cols-6 divide-x divide-edge border-y border-edge">
        {values.map((value) => (
          // The outer cells take the gutter as their outer padding, so the strip's rules run to a phone's edges and its
          // figures stay inside the page.
          <div
            key={value.name}
            className="min-w-0 px-1 pt-2.5 pb-3 text-center max-sm:first:pr-0 max-sm:first:pl-(--phone-bleed) max-sm:last:pr-(--phone-bleed) max-sm:last:pl-0"
          >
            <p className="eyebrow">{value.name}</p>
            <p className="figure mt-1 text-2xl leading-none font-semibold max-[22rem]:text-xl sm:text-3xl">{value.value}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

export function TransportReference({
  rule,
  profiles,
  abilities,
  catalogueId = '',
  entryId = '',
  vsUnitId,
}: {
  /** Whether the card prints a transport rule (`printsTransportRule`). */
  rule: boolean
  profiles: readonly Pick<DisplayProfile, 'id'>[]
  abilities: readonly { id?: string; name: string; description?: string | null; vsDataId?: string }[]
  catalogueId?: string
  entryId?: string
  /** The sheet's own VS Data unit, read where its entry names none. */
  vsUnitId?: string
}) {
  const shown = rule && !abilities.some((ability) => ability.name.toUpperCase() === 'TRANSPORT')
  const capacity = useTransportCapacity(catalogueId, entryId, shown, abilities, vsUnitId)
  const anchors = <ReferenceAnchors prefix="profile" ids={profiles.map((profile) => profile.id)} />
  if (!capacity) return rule ? anchors : null
  return (
    <section>
      {anchors}
      <SectionHeading title="Transport" />
      <div className="phone-bleed space-y-1 border-y border-edge bleed-px-0 py-3">{capacity}</div>
    </section>
  )
}
