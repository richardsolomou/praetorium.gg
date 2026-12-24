import { useQuery } from '@tanstack/react-query'
import { Fragment, type ReactNode, useEffect } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { datasheetProfilesByKind, isWrittenInvulnerableSave } from '../../../../core/datasheetStructure'
import type { DatasheetSource } from '../../../datasheetSources'
import type { RosterPick } from '../../../../core/roster'
import type { Datasheet, DatasheetRelationship } from '../../../../contracts/catalogue'
import { datasheetQuery, factionIndexQuery, type Fielded } from '../../../queries'
import { factionFor } from '../../../factions'
import { useSettled } from '../../../useSettled'
import { distinctUnitLines, RemovedName, UnitLines, WeaponSummary } from '../../../components/DatasheetProfiles'
import { GRANTED_TAG_CLASS, Keyword, KeywordExplanation, KEYWORD_TAG_CLASS, UnitKeywords } from '../../../components/Keyword'
import {
  abilityPicks,
  abilitySectionOf,
  abilitySections,
  attachmentGroups,
  primaryUnitProfile,
  referenceAbilities,
  separateTransportRule,
} from '../../../datasheet'
import { RuleText, SummaryById } from '../../../components/RuleText'
import { DatasheetUnit, datasheetUnit, ownerCatalogueId, useVsDataUnit } from '../../../components/UnitFromVsData'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { InvulnerableSaves, shownSaves } from '../../../components/InvulnerableSaves'
import { useTransportCapacity } from '../../../components/TransportCapacity'
import { ProfileRules } from '../ProfileRules'
import { ReminderButton, type ReminderControls } from '../ReminderButton'
import { Problem } from '../../../components/Problem'
import { abilityRecordKey } from '../../../../core/datasheet'
import { formatList } from '../../../../core/text'
import { sameWargear } from '../../../../core/wargearNames'
import type { DetachmentRule } from './useDetachmentRules'
import { abilityRemoval, printedAbilities } from './AbilityChip'
import { StaleChanges } from './CustomStats'
import { useWrittenAbilities } from './CustomUnit'

const ROW_LABEL = 'eyebrow mr-1'

/** A row of chips led by its label, as a printed datasheet lists CORE: and FACTION: abilities and its keywords. */
function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <h3 className={ROW_LABEL}>{label}</h3>
      {children}
    </div>
  )
}

type Props = {
  catalogueId: string
  /** The list's own book, where `catalogueId` is the pick's, as an allied pick's is. */
  listCatalogueId?: string
  entryId: string | null
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  embedded?: boolean
  providedSheet?: Datasheet | null
  hiddenAttachmentSources?: ReadonlySet<DatasheetSource>
  onRelationshipSelect?: (entryId: string, name: string) => void
  /** `route` is undefined while the sheet loads and null when the datasheet has no reference page. */
  onReferenceRoute?: (reference: { entryId: string; route: Datasheet['referenceRoute'] | undefined } | null) => void
  abilityReminders?: ReminderControls
  detachmentRules?: readonly DetachmentRule[]
  /** Whose rules each detachment's are, by detachment id, as `detachmentRuleOwners` names them. */
  detachmentRuleOwners?: Readonly<Record<string, string>>
  /** A list a battle or sealed event froze, read on the rules version it was fielded under. */
  fielded?: Fielded
  /** List every weapon the unit can take as options, not only those its pick carries. */
  everyWeapon?: boolean
  /** The units this transport makes the Scouts move for (`scoutingPassengers`), shown as the Scouts they give it. */
  scoutsFor?: readonly string[]
  /** The abilities the player wrote for the unit, listed with its own, and changed there while customising. */
  written?: WrittenAbilities
  /** Abilities a split unit's half left with the other one, by name, which its datasheet leaves out. */
  without?: readonly string[]
}

type WrittenAbilities = Parameters<typeof useWrittenAbilities>[0]

/** The Scouts a Dedicated Transport takes from what it carries, as a chip added by its passengers. */
const carriedScouts = (passengers: readonly string[] | undefined): Datasheet['abilities'] =>
  passengers?.length ? [{ id: 'core-ability:scouts', name: 'Scouts', description: null, kind: 'core', source: formatList(passengers) }] : []

export function DatasheetPanel({
  catalogueId,
  listCatalogueId,
  entryId,
  detachmentIds,
  picks,
  pickIndex,
  embedded = false,
  providedSheet,
  hiddenAttachmentSources,
  onRelationshipSelect,
  onReferenceRoute,
  abilityReminders,
  detachmentRules,
  detachmentRuleOwners,
  fielded = false,
  everyWeapon = false,
  scoutsFor,
  written,
  without,
}: Props) {
  // Only once the player stops changing the list, so a held stepper asks once.
  const detachments = useSettled(detachmentIds)
  const settledPicks = useSettled(picks)
  const settledIndex = useSettled(pickIndex)
  // The roster settles after the entry changes, so until its pick is this entry the server
  // would build the sheet from another unit's context. Do not put a roster it will discard in the URL.
  const contextual = settledIndex !== null && settledPicks[settledIndex]?.entryId === entryId
  const { data: fetchedSheet, isError } = useQuery({
    ...datasheetQuery(
      catalogueId,
      entryId ?? '',
      contextual ? detachments : [],
      contextual ? settledPicks : [],
      contextual ? settledIndex : null,
      everyWeapon,
      fielded,
      listCatalogueId,
    ),
    enabled: providedSheet === undefined && Boolean(catalogueId && entryId),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === entryId ? previous : undefined),
  })
  const sheet = providedSheet === undefined ? fetchedSheet : providedSheet
  // Null once the sheet is in and no book prints it a page, so its link isn't left loading.
  const referenceRoute = sheet ? (sheet.referenceRoute ?? null) : undefined

  useEffect(() => {
    onReferenceRoute?.(entryId ? { entryId, route: referenceRoute } : null)
    return () => onReferenceRoute?.(null)
  }, [entryId, onReferenceRoute, referenceRoute])
  const vsDataSaves = useVsDataUnit(catalogueId, entryId ?? '', Boolean(catalogueId && entryId), sheet?.vsUnitId)?.invulnerableSaves

  if (!entryId) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="max-w-52 text-center text-xs text-faint">Select a unit to see its datasheet.</p>
      </div>
    )
  }
  if (!sheet) {
    // A null answer is a unit the rules version has no datasheet for, which waiting won't bring.
    return (isError || fetchedSheet === null) && providedSheet === undefined ? (
      <div className="flex h-full items-center justify-center p-6">
        <Problem className="max-w-52 text-center text-xs">This datasheet could not be loaded. Try again shortly.</Problem>
      </div>
    ) : (
      <DatasheetLoading />
    )
  }

  const model = primaryUnitProfile(sheet)
  const lines = distinctUnitLines(sheet)
  const saves = shownSaves(
    model ? { profiles: lines.length > 1 ? lines : [model], bearerSaves: sheet.bearerSaves, customSaves: sheet.customSaves } : sheet,
    vsDataSaves,
  )
  const structured = datasheetProfilesByKind(sheet)
  // The unit carries none of its options yet, so a count would read as its loadout.
  const uncounted = (profiles: typeof structured.ranged) =>
    everyWeapon ? profiles.map(({ count: _count, ...profile }) => profile) : profiles
  const ranged = uncounted(structured.ranged)
  const melee = uncounted(structured.melee)
  const content = (
    // A section after ruled ability rows stands under their last rule rather than drawing its own beside it.
    <div
      data-slot="datasheet-content"
      data-onboarding="roster-datasheet"
      className="w-full min-w-0 space-y-4 [&>[data-ruled-rows]+*]:border-t-0 [&>[data-ruled-rows]+*]:pt-0"
    >
      {!embedded && model ? <UnitLines profile={model} lines={lines} keywordRules={sheet.keywordRules} /> : null}
      {!embedded && saves.length ? <InvulnerableSaves saves={saves} look="panel" /> : null}
      {!embedded && ranged.length ? (
        <WeaponSummary title={everyWeapon ? 'Ranged weapon options' : 'Ranged weapons'} weapons={ranged} rules={sheet.keywordRules} />
      ) : null}
      {!embedded && melee.length ? (
        <WeaponSummary title={everyWeapon ? 'Melee weapon options' : 'Melee weapons'} weapons={melee} rules={sheet.keywordRules} />
      ) : null}
      <AbilitySummary
        // The save shown with the profile, here or in the loadout around it, stands for the ability writing it out.
        abilities={[
          ...referenceAbilities(printedAbilities(sheet), sheet.attachments).filter(
            (ability) =>
              (!saves.length || !isWrittenInvulnerableSave(ability.name)) && !without?.some((name) => sameWargear(name, ability.name)),
          ),
          ...carriedScouts(scoutsFor),
        ]}
        removed={sheet.removedAbilities?.map(({ ability }) => ability)}
        rules={sheet.keywordRules}
        catalogueId={catalogueId}
        reminders={abilityReminders}
        detachmentRules={detachmentRules}
        detachmentRuleOwners={detachmentRuleOwners}
        written={written}
        keywords={
          sheet.keywords.length ? (
            <UnitKeywords key="keywords" className="min-w-0" sheet={sheet} heading={<h3 className={ROW_LABEL}>Keywords:</h3>} />
          ) : null
        }
      />
      <ProfileRules profiles={sheet.profiles} rules={sheet.keywordRules} compact />
      <TransportRule
        rule={separateTransportRule(sheet)}
        catalogueId={catalogueId}
        entryId={sheet.id}
        vsUnitId={sheet.vsUnitId}
        abilities={sheet.abilities}
      />
      <RelationshipSummary
        sheet={sheet}
        catalogueId={catalogueId}
        hiddenSources={hiddenAttachmentSources}
        onSelect={onRelationshipSelect}
      />
    </div>
  )
  const unitKey = datasheetUnit(catalogueId, sheet.id)
  const unitContent = <DatasheetUnit.Provider value={unitKey}>{content}</DatasheetUnit.Provider>
  return embedded ? (
    <div className="phone-bleed border-t border-edge bleed-px-0 pt-4">{unitContent}</div>
  ) : (
    <ScrollArea className="h-full min-w-0 max-w-full overflow-hidden [&_[data-slot=scroll-area-viewport]]:touch-pan-y [&_[data-slot=scroll-area-viewport]]:touch-pinch-zoom [&_[data-slot=scroll-area-viewport]]:!overflow-x-hidden [&_[data-slot=scroll-area-viewport]]:overscroll-x-none [&_[data-slot=scroll-area-viewport]]:p-(--gutter) [--gutter:--spacing(3)]">
      {unitContent}
    </ScrollArea>
  )
}

function RelationshipSummary({
  sheet,
  catalogueId,
  hiddenSources,
  onSelect,
}: {
  sheet: Pick<Datasheet, 'attachments' | 'leadsBeside' | 'leaders' | 'supporters'>
  catalogueId: string
  hiddenSources?: ReadonlySet<DatasheetSource>
  onSelect?: (entryId: string, name: string) => void
}) {
  const { data: factions } = useQuery(factionIndexQuery())
  const groups = attachmentGroups(sheet, hiddenSources, factionFor(factions, catalogueId)?.listedAs)
  if (!groups.length) return null
  return (
    <section className="phone-bleed min-w-0 border-t border-edge bleed-px-0 pt-3">
      <h2 className="rubric">Attachments</h2>
      <div className="mt-2 space-y-2">
        {groups.map(({ title, relationships, notes }) => (
          <div key={title} className="min-w-0">
            <h3 className="eyebrow mb-1.5">{title}</h3>
            <div className="flex w-full min-w-0 max-w-full flex-wrap gap-1">
              {relationships.map((relationship) => (
                <Relationship key={relationship.name} relationship={relationship} onSelect={onSelect} />
              ))}
            </div>
            {notes?.map((note) => (
              <p key={note} className="mt-1.5 text-xs text-dim">
                {note}
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function Relationship({
  relationship,
  onSelect,
}: {
  relationship: DatasheetRelationship
  onSelect?: (entryId: string, name: string) => void
}) {
  // Another datasheet, not this unit's keyword, so it stays neutral beside the green keywords.
  const className =
    'chip inline-flex min-h-6 min-w-0 max-w-full items-center border-edge py-0.5 text-left leading-none whitespace-normal break-words text-dim'
  if (!relationship.entryId || !onSelect) return <span className={className}>{relationship.name}</span>
  return (
    <button type="button" className={`${className} hover:text-bone`} onClick={() => onSelect(relationship.entryId!, relationship.name)}>
      {relationship.name}
    </button>
  )
}

/** Holds the pane's visual rhythm while a different datasheet is fetched. */
function DatasheetLoading() {
  return (
    <output className="block space-y-4 p-3" aria-label="Loading datasheet">
      <div className="flex gap-1">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="grid grid-cols-6 gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-10" />
        ))}
      </div>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="space-y-2 border-t border-edge pt-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-20" />
        </div>
      ))}
      <span className="sr-only">Loading datasheet…</span>
    </output>
  )
}

const NO_ABILITIES: Datasheet['abilities'] = []

export function AbilitySummary({
  abilities,
  removed = NO_ABILITIES,
  rules,
  catalogueId,
  reminders,
  detachmentRules,
  detachmentRuleOwners,
  keywords,
  written: writtenAbilities,
}: {
  abilities: Datasheet['abilities']
  /** Those of `abilities` the player took away. */
  removed?: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  /** The list's catalogue, whose rules version a VS pick's ability summary (`vsDataId`) is read in. */
  catalogueId?: string
  reminders?: ReminderControls
  detachmentRules?: readonly DetachmentRule[]
  detachmentRuleOwners?: Readonly<Record<string, string>>
  /** The unit's keywords, listed after its abilities as on a printed datasheet. */
  keywords?: ReactNode
  written?: WrittenAbilities
}) {
  const written = useWrittenAbilities(writtenAbilities)
  const removal = abilityRemoval(writtenAbilities, abilities, removed)
  const ownerOf = (rule: DetachmentRule | undefined) => {
    const detachmentId = rule?.detachmentId ?? rule?.id?.split('/')[0]
    return detachmentId ? detachmentRuleOwners?.[detachmentId] : undefined
  }
  const { picks, always } = abilityPicks(abilities)
  const groups: { kind: string; title: string; found: Datasheet['abilities']; pick?: Datasheet['abilities'][number] }[] = [
    ...Object.entries(abilitySections).map(([kind, title]) => ({
      kind,
      title,
      found: always.filter((ability) => abilitySectionOf(ability) === kind),
    })),
    // A pick's options stand under the rule that offers them, apart from what the unit always has.
    ...picks.map(({ ability, options }) => ({ kind: `pick:${ability.id}`, title: ability.name, found: options, pick: ability })),
  ]
  const sections = groups.map(({ kind, title, found, pick }) => {
    if (!found.length) return null
    if (kind === 'core' || kind === 'faction') {
      const described = [
        ...found.flatMap((ability) => (ability.description ? [{ name: ability.name, description: ability.description }] : [])),
        ...rules,
      ]
      const row = (
        <ChipRow key={kind} label={kind === 'core' ? 'Core:' : 'Faction:'}>
          {found.map((ability) => {
            const chip = removal.chip(ability)
            if (chip) return <Fragment key={ability.id}>{chip}</Fragment>
            if (removal.isGone(ability))
              return (
                <span key={ability.id} className="chip inline-flex min-h-6 items-center border-dashed border-custom/60 py-0.5 leading-none">
                  <RemovedName name={ability.name} />
                </span>
              )
            const note = ability.source ? `Added by ${ability.source}` : undefined
            // A faction ability VS Data gives the unit by its record, as Strategic Commander, prints no text of its own,
            // nor does one a Detachment's grant links to its record, as Cursed Legion's Strategic Commander.
            const record = ability.vsDataId && catalogueId ? { catalogueId, id: ability.vsDataId } : undefined
            // A grant whose ability has no record of its own reads the text of the rule that states it.
            const grantText = ability.grantRecord ?? ability.grantStatedIn
            const grantRecord = grantText && catalogueId ? { catalogueId, id: grantText } : undefined
            return (
              <span
                key={ability.id}
                className={reminders ? `${ability.source ? GRANTED_TAG_CLASS : KEYWORD_TAG_CLASS} gap-0 pr-0` : 'inline-flex'}
              >
                <Keyword
                  name={ability.name}
                  rules={described}
                  className={
                    reminders
                      ? // The chip around the label carries the granted colour, which the label's own colour would hide.
                        `leading-none ${ability.source ? '!text-info hover:!text-bone' : 'hover:text-bone'}`
                      : ability.source
                        ? GRANTED_TAG_CLASS
                        : KEYWORD_TAG_CLASS
                  }
                  note={note}
                  condition={ability.condition}
                  grantSource={ability.source}
                  highlightNote={false}
                  summaryKey={abilityRecordKey(ability)}
                  record={record}
                  grantRecord={grantRecord}
                  abilityId={ability.id}
                />
                {reminders ? (
                  <span className="-my-1 inline-flex">
                    <ReminderButton
                      subject={ability}
                      controls={reminders}
                      rule={
                        <KeywordExplanation
                          name={ability.name}
                          rules={described}
                          note={note}
                          condition={ability.condition}
                          summaryKey={abilityRecordKey(ability)}
                          record={record}
                          grantRecord={grantRecord}
                          abilityId={ability.id}
                        />
                      }
                    />
                  </span>
                ) : null}
              </span>
            )
          })}
        </ChipRow>
      )
      return { row }
    }
    const articles = found.map((ability) => {
      // A rule the list's detachment gives the unit, as Possessed Slaughterband's Brazen Fury on Eightbound, is that
      // detachment's: the one that is its VS Data record, else the one of its name where either names no record, as
      // two rules naming different records are different rules whatever they are called.
      const byRecord = ability.vsDataId ? detachmentRules?.find((rule) => rule.vsDataId === ability.vsDataId) : undefined
      const granted = byRecord ?? detachmentRules?.find((rule) => rule.name === ability.name && (!ability.vsDataId || !rule.vsDataId))
      const owner = ownerOf(granted)
      const worded = ability.description ? (
        <RuleText text={ability.description} rules={rules} name={ability.name} abilityId={ability.id} />
      ) : null
      // The VS Data record the ability is comes before the words its text prints, which name a record by its file; a
      // detachment's own record is read in that detachment's rules version, as its chip reads it.
      const recordCatalogue = byRecord && owner ? ownerCatalogueId(owner) : catalogueId
      const text =
        ability.vsDataId && recordCatalogue ? (
          <SummaryById catalogueId={recordCatalogue} id={ability.vsDataId} unpublished={worded} />
        ) : (
          worded
        )
      const gone = removal.isGone(ability)
      const body = (
        <>
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 text-xs">
              {removal.chip(ability) ?? (gone ? <RemovedName name={ability.name} /> : (ability.source ?? ability.name))}
            </h3>
            {reminders && !gone ? <ReminderButton subject={ability} controls={reminders} rule={text} /> : null}
          </div>
          {ability.source ? <p className="eyebrow mt-1">{ability.name}</p> : null}
          {gone ? null : text}
        </>
      )
      return (
        <article key={ability.id} className="relative border-b border-edge bleed-px-2 py-2.5">
          {owner ? <DatasheetUnit.Provider value={owner}>{body}</DatasheetUnit.Provider> : body}
        </article>
      )
    })
    if (kind === 'datasheet') return { cards: articles }
    const pickGone = pick !== undefined && removal.isGone(pick)
    const offered = pick?.vsDataId && catalogueId ? <SummaryById catalogueId={catalogueId} id={pick.vsDataId} /> : null
    const cards = <div className="phone-bleed mt-2 border-t border-edge">{articles}</div>
    return {
      section: (
        <section key={kind} data-ruled-rows>
          <div className="flex items-start justify-between gap-2">
            <h2 className="rubric min-w-0">
              {(pick && removal.chip(pick)) ?? (pickGone ? <RemovedName name={title} /> : title)}{' '}
              {pickGone ? null : <span className="readout text-faint">{found.length}</span>}
            </h2>
            {pick && reminders && !pickGone ? <ReminderButton subject={pick} controls={reminders} rule={offered} /> : null}
          </div>
          {/* The options it has the player pick from go with it. */}
          {pickGone ? null : offered}
          {pickGone ? null : cards}
        </section>
      ),
    }
  })
  const described = (detachmentRules ?? []).flatMap((rule) =>
    rule.description ? [{ name: rule.name, description: rule.description }] : [],
  )
  const detachment = detachmentRules?.length ? (
    <ChipRow key="detachment" label="Detachment:">
      {detachmentRules.map((rule) => {
        const owner = ownerOf(rule)
        // A rule that names its VS Data record reads it in its owner's rules version, before its name or its words.
        const recordCatalogue = owner ? ownerCatalogueId(owner) : catalogueId
        const named = <KeywordExplanation name={rule.name} rules={described} />
        const explained =
          rule.vsDataId && recordCatalogue ? (
            <SummaryById catalogueId={recordCatalogue} id={rule.vsDataId} className="mt-0 text-xs" abilities={false} unpublished={named} />
          ) : null
        const chip = (
          <>
            {explained ? (
              <HoverTooltip
                className={reminders ? 'leading-none hover:text-bone' : `${KEYWORD_TAG_CLASS} hover:text-bone`}
                title={rule.name}
                body={explained}
              >
                {rule.name}
              </HoverTooltip>
            ) : (
              <Keyword name={rule.name} rules={described} className={reminders ? 'leading-none hover:text-bone' : KEYWORD_TAG_CLASS} />
            )}
            {reminders ? (
              <span className="-my-1 inline-flex">
                <ReminderButton subject={rule} controls={reminders} rule={explained ?? named} />
              </span>
            ) : null}
          </>
        )
        return (
          <span key={rule.id} className={reminders ? `${KEYWORD_TAG_CLASS} gap-0 pr-0` : 'inline-flex'}>
            {owner ? <DatasheetUnit.Provider value={owner}>{chip}</DatasheetUnit.Provider> : chip}
          </span>
        )
      })}
    </ChipRow>
  ) : null
  // As on a printed datasheet: one Abilities block, its CORE: and FACTION: chips over the datasheet's own abilities, then
  // the keywords. The list's detachment rules the unit plays under sit with the army-wide rules, under FACTION:.
  const above = [...sections.flatMap((part) => (part && 'row' in part ? [part.row] : [])), detachment].filter(Boolean)
  // The abilities the player wrote follow the datasheet's own, and a unit with none still shows the heading to add them under.
  const own = sections.find((part) => part && 'cards' in part)?.cards
  const writtenCards = written.cards.length ? written.cards : null
  const cards =
    own || writtenCards || removal.stale.length ? (
      <div className="phone-bleed mt-2 border-t border-edge">
        {own}
        {writtenCards}
        {removal.stale.length ? (
          <StaleChanges
            what={formatList(removal.stale.map(({ name }) => name))}
            count={removal.stale.length}
            onRemove={() => removal.forget(removal.stale.map(({ id }) => id))}
          />
        ) : null}
      </div>
    ) : null
  const below = [keywords].filter(Boolean)
  const block =
    above.length || cards || below.length || written.action ? (
      <section key="abilities" data-ruled-rows={cards && !below.length ? '' : undefined}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="rubric">Abilities</h2>
          {written.action}
        </div>
        {above.length ? <div className="mt-2 space-y-1.5">{above}</div> : null}
        {cards}
        {below.length ? <div className={`${cards ? 'mt-3' : 'mt-2'} space-y-1.5`}>{below}</div> : null}
      </section>
    ) : null
  return [block, ...sections.flatMap((part) => (part && 'section' in part ? [part.section] : []))]
}

/** A transport's capacity, in a section shown only where there is one. */
export function TransportRule({
  rule,
  catalogueId,
  entryId,
  vsUnitId,
  abilities,
}: {
  /** Whether the section states the printed transport rule (`separateTransportRule`). */
  rule: boolean
  catalogueId: string
  entryId: string
  /** The sheet's own VS Data unit, read where its entry names none. */
  vsUnitId?: string
  abilities: readonly { id?: string; name: string; description?: string | null; vsDataId?: string }[]
}) {
  const capacity = useTransportCapacity(catalogueId, entryId, rule, abilities, vsUnitId)
  if (!capacity) return null
  return (
    <section>
      <h2 className="rubric">Transport</h2>
      <div className="phone-bleed mt-2 space-y-1 border-y border-edge bleed-px-2 py-2.5">{capacity}</div>
    </section>
  )
}
