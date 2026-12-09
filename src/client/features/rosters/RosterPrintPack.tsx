import { currentStratagemId } from '../../../core/legacyStratagemIds'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnitList } from '../../../core/attachedUnits'
import { ATTACHMENT_LABELS } from '../../../core/attachmentRows'
import { catalogueEditionId, rulesVersionLabel } from '../../../core/catalogueEdition'
import type { RosterPick } from '../../../core/roster'
import { frozenUnits } from '../../../core/rosterSnapshot'
import { routeSlug } from '../../../core/slug'
import { stratagemTiming } from '../../../core/reminders'
import { nicknamedUnit } from '../../../core/unitNotes'
import type { FormatRuleId, OptionalRuleId } from '../../../core/battle'
import { enforces, fieldedUnits, pickedOptionalRules, pointsBudgetOf, startingEmbarks, waivedFormatRules } from '../../../core/battle'
import {
  factionQuery,
  detachmentDetailQuery,
  detachmentRulesQuery,
  loadoutDatasheetsQuery,
  priceQuery,
  unitBattleDetailsQuery,
} from '../../queries'
import { ruleAbilitySummariesQuery, ruleUnitsQuery } from '../../queries/references'
import {
  DatasheetUnit,
  datasheetUnit,
  detachmentRulesOwner,
  type SourcedRule,
  useSourcedRuleSummaries,
} from '../../components/UnitFromVsData'
import { RuleSummarySkeleton, RuleSummaryText } from '../../components/RuleSummaryText'
import { hasTextTokens } from '../../../core/sourceText'
import type { RuleSummary } from '../../../contracts/rules'
import type { priceRoster } from '../../functions'
import { RuleText, SummaryById, SummaryByName } from '../../components/RuleText'
import { ruleProfileSections, weaponShapedProfile } from '../../datasheet'
import { PRINTED_RULE, RecordSummary, RosterPrintDatasheet } from './RosterPrintDatasheet'
import { abilityRecordKey, type Datasheet, keywordRecordKey, profileKeywords } from '../../../core/datasheet'
import { datasheetCharacteristicKindOf, datasheetProfilesByKind } from '../../../core/datasheetStructure'
import type { LoadoutChoice } from './builder/loadoutModel'
import { normalisePicks } from './rosterPicks'
import { countLabel } from '../../text'
import { usePrintWhenReady } from './usePrintWhenReady'
import { chunks } from '../../../core/collections'
import { hasWarlordToggle } from '../../../core/unitChoices'
import { factionDisposition } from '../../components/rosterSetup'

type Price = NonNullable<Awaited<ReturnType<typeof priceRoster>>>

export type RosterPrintInput = {
  name: string
  url: string | null
  draft: boolean
  catalogueId: string
  detachmentIds: string[]
  limit: number
  pointsBudget: number | null
  picks: RosterPick[]
  price: Price
  waivedRules: FormatRuleId[]
  optionalRules: OptionalRuleId[]
  borrowedDetachmentId: string | null
}

export function RosterPrintPack({ input, onClose }: { input: RosterPrintInput; onClose: () => void }) {
  const client = useQueryClient()
  const title = (unit: { key: number; name: string }) => nicknamedUnit(unit.name, input.picks[unit.key]?.nickname)
  const { data, isError, refetch } = useQuery({
    queryKey: ['roster-print-pack', input],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const picks = normalisePicks(input.picks)
      const faction = await client.query({ ...factionQuery(input.catalogueId), staleTime: 0 })
      if (!faction) throw new Error('The army reference is unavailable.')
      // An ability only BSData prints finds its summary through its unit, so the pack waits for the units as for summaries,
      // in the rules version of each book the list takes units from, as an allied unit's are read in its own.
      const books = new Set([input.catalogueId, ...input.picks.flatMap((pick) => (pick.catalogueId ? [pick.catalogueId] : []))])
      for (const edition of new Set([...books].map(catalogueEditionId))) await client.query(ruleUnitsQuery(edition))
      const selected = input.detachmentIds.map((id) => faction.detachments.find((detachment) => detachment.id === id))
      if (selected.some((detachment) => !detachment)) throw new Error('A selected detachment reference is unavailable.')
      const detachments = []
      for (const detachment of selected) {
        signal.throwIfAborted()
        const detail = await client.query({ ...detachmentDetailQuery(input.catalogueId, detachment!.slug), staleTime: 0 })
        if (!detail) throw new Error('A selected detachment reference is unavailable.')
        detachments.push({
          ...detail,
          id: detachment!.id,
          owner: detachmentRulesOwner(input.catalogueId, faction.slug, detachment!.slug, detail.vsDataId),
        })
      }
      const cards = await client.query({
        ...detachmentRulesQuery(
          input.catalogueId,
          input.price.detachments.map((detachment) => detachment.name),
        ),
        staleTime: 0,
      })
      if (!cards) throw new Error('The stratagem reference is unavailable.')
      const units = []
      // A full army's contextual reads are expensive; keep at most three in flight.
      for (const chunk of chunks(input.price.units, 3)) {
        signal.throwIfAborted()
        const batch = await Promise.all(
          chunk.map(async (unit) => {
            const pick = input.picks[unit.key]
            const sheets = await client.query({
              ...loadoutDatasheetsQuery(
                pick?.catalogueId ?? input.catalogueId,
                unit.entryId,
                input.detachmentIds,
                picks,
                unit.key,
                undefined,
                false,
                input.catalogueId,
              ),
              staleTime: 0,
            })
            if (!sheets?.selected || !sheets.available) throw new Error(`The reference for ${unit.name} is unavailable.`)
            const catalogueId = pick?.catalogueId ?? input.catalogueId
            return { ...unit, catalogueId, attachedTo: pick?.attachedTo, sheets, specials: printSpecials(unit) }
          }),
        )
        units.push(...batch)
      }
      if (units.length !== input.picks.length)
        throw new Error('Some roster selections could not be built. Review the roster before printing.')
      const groups = attachedUnitList(units)
      const embarks = new Map<number, { name: string; key: number; number: number }>()
      if (input.picks.some((pick) => pick.embarkedIn !== undefined)) {
        const details = await client.query({
          ...unitBattleDetailsQuery(
            input.catalogueId,
            picks.map((pick) => pick.entryId),
          ),
          staleTime: 0,
        })
        if (!details?.length) throw new Error('Starting transports could not be checked.')
        const fielded = startingEmbarks(fieldedUnits(frozenUnits(input.picks, input.price.units, details)))
        const keys = new Map(fielded.map((unit, at) => [unit.key, input.price.units[at]!.key]))
        const printed = new Map(groups.map(({ host }, at) => [host.key, { name: host.name, key: host.key, number: at + 1 }]))
        for (const unit of fielded) {
          if (!unit.embarkedIn) continue
          const unitKey = keys.get(unit.key)
          const transportKey = keys.get(unit.embarkedIn)
          if (unitKey === undefined || transportKey === undefined) continue
          const transport = printed.get(transportKey)
          if (transport) embarks.set(unitKey, transport)
        }
      }
      signal.throwIfAborted()
      const checked = await client.query({
        ...priceQuery(
          input.catalogueId,
          input.detachmentIds,
          input.price.disposition ?? null,
          input.limit,
          picks,
          input.waivedRules,
          input.borrowedDetachmentId,
          input.optionalRules,
        ),
        staleTime: 0,
      })
      if (!checked || checked.revision !== input.price.revision || checked.points !== input.price.points)
        throw new Error('The army data changed while preparing the pack. Return to the roster and print again.')
      return { faction, detachments, cards, groups: groups.map((group) => ({ ...group, transport: embarks.get(group.host.key) })) }
    },
  })

  type Pack = NonNullable<typeof data>
  // Whether VS Data has a weapon or core ability by `kind:id`, which joins the keywords and core abilities the pack prints.
  const abilities = useQuery(ruleAbilitySummariesQuery())
  const has = (key: string) => Boolean(abilities.data?.[key])
  const appendix = data ? appendixRules(data, input.catalogueId, has) : []
  // The rules the pack prints by their own text with no owner around them, read here as `RuleText` reads them, so what
  // prints and when printing may start come from the same answers.
  const shown = usePrintedSummaries([
    ...(data?.faction.armyRules ?? []).map((rule) => ({ text: rule.description, owner: null, name: rule.name })),
    ...appendix.flatMap((rule) => ('text' in rule ? [{ text: rule.text, owner: null, name: rule.names[0] }] : [])),
  ])
  const armyRuleSummaries = shown.summaries.slice(0, data?.faction.armyRules.length ?? 0)
  const appendixSummaries = new Map(
    appendix.filter((rule) => 'text' in rule).map((rule, at) => [rule.key, shown.summaries[armyRuleSummaries.length + at]]),
  )
  // Every other rule the pack draws by its text, inside the owner `RuleText` reads it under, so printing waits for each.
  const drawnRules = (pack: Pack): SourcedRule[] => [
    ...pack.groups.flatMap(({ host, joined }) =>
      [host, ...joined].flatMap(({ catalogueId, sheets, specials }) => {
        const owner = datasheetUnit(catalogueId, sheets.selected!.id)
        return [
          ...sheets.selected!.abilities.flatMap((ability) =>
            ability.kind !== 'core' && ability.kind !== 'faction' && ability.description
              ? [{ text: ability.description, owner, name: ability.name, abilityId: ability.id }]
              : [],
          ),
          ...ruleProfileSections(sheets.selected!.profiles).flatMap((section) =>
            section.profiles.flatMap((profile) =>
              weaponShapedProfile(profile)
                ? []
                : profile.values.map((value) => ({ text: value.value, owner, name: profile.name, abilityId: profile.id })),
            ),
          ),
          ...specials.flatMap(({ name, option }) => {
            if (!option?.description || option.vsDataId) return []
            const { detachment } = option
            return [{ text: option.description, owner: pack.detachments.find((each) => each.id === detachment)?.owner ?? null, name }]
          }),
        ]
      }),
    ),
    ...pack.detachments.flatMap((detachment) =>
      detachment.rules.flatMap((rule) =>
        rule.description && !rule.vsDataId
          ? [{ text: rule.description, owner: detachment.owner, name: rule.name, abilityId: rule.bsdataId }]
          : [],
      ),
    ),
  ]
  const drawn = usePrintedSummaries(data ? drawnRules(data) : [])
  // And every rule it prints by VS Data id, in the rules version of the book it is read in.
  const printedRecords = (pack: Pack) => [
    ...pack.groups.flatMap(({ host, joined }) =>
      [host, ...joined].flatMap(({ catalogueId, sheets, specials }) => [
        ...sheets.selected!.abilities.flatMap((ability) =>
          ability.kind !== 'core' && ability.kind !== 'faction' && !ability.description && ability.vsDataId
            ? [{ catalogueId, id: ability.vsDataId }]
            : [],
        ),
        ...specials.flatMap(({ option }) => (option?.vsDataId ? [{ catalogueId: input.catalogueId, id: option.vsDataId }] : [])),
      ]),
    ),
    ...pack.detachments.flatMap((detachment) =>
      detachment.rules.flatMap((rule) => (rule.vsDataId ? [{ catalogueId: input.catalogueId, id: rule.vsDataId }] : [])),
    ),
    ...[...pack.cards.core, ...pack.cards.stratagems].map((stratagem) => ({
      catalogueId: input.catalogueId,
      id: currentStratagemId(stratagem.key),
    })),
    ...appendix.flatMap((rule) => ('vsDataId' in rule ? [{ catalogueId: rule.catalogueId, id: rule.vsDataId }] : [])),
  ]

  const recordsSettled = useVsRecordsSettled(data ? printedRecords(data) : [])
  const settled = shown.settled && drawn.settled && recordsSettled && !abilities.isPending
  usePrintWhenReady(Boolean(data) && settled)

  if (!data)
    return (
      <div className="space-y-3 p-4" data-print-hide>
        <p role={isError ? 'alert' : 'status'}>
          {isError
            ? 'The complete battle reference pack could not be prepared. Retry or return to your roster.'
            : 'Preparing battle reference pack…'}
        </p>
        {isError ? (
          <Button variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        ) : null}
        <Button variant="outline" onClick={onClose}>
          Return to roster
        </Button>
      </div>
    )

  const stratagems = [...data.cards.core, ...data.cards.stratagems]
  const budget = pointsBudgetOf(input)
  const warnings = [
    ...(input.draft ? ['Unsaved draft on this device.'] : []),
    ...(input.price.errors.length ? ['Resolve roster validation messages before playing this list.'] : []),
    ...(enforces(input.waivedRules, 'points-limit') && input.price.points > budget ? ['Over the points limit.'] : []),
    ...(input.price.unhandled.length ? ['Some restrictions could not be checked. Read the source rules before playing.'] : []),
    ...waivedFormatRules(input.limit, input.waivedRules, input.pointsBudget).map((rule) => `Waived rule: ${rule.label}`),
    ...pickedOptionalRules(input.limit, input.optionalRules).map((rule) => `Optional rule: ${rule.label}`),
    ...(input.price.borrowedDetachment
      ? [`Borrowed disposition from ${input.price.borrowedDetachment}; its detachment rules are not included.`]
      : []),
  ]
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-roster-print-screen>
      <div className="flex gap-2 p-3" data-print-hide>
        <Button variant="outline" onClick={onClose}>
          Return to roster
        </Button>
        <Button disabled={!settled} onClick={() => window.print()}>
          Print battle reference pack
        </Button>
      </div>
      <div data-battle-reference-pack>
        <header className="pack-masthead">
          <p className="pack-kicker">Battle reference pack</p>
          <h1>{input.name || 'Roster'}</h1>
          <p className="pack-headline">
            {data.faction.displayName} ·{' '}
            {input.price.detachments
              .map((detachment) => `${detachment.name}${detachment.points === null ? '' : ` (${detachment.points} DP)`}`)
              .join(' + ')}
            {input.price.disposition
              ? ` · ${factionDisposition(data.faction, input.price.disposition)?.name ?? input.price.disposition}`
              : ''}{' '}
            · {input.price.points} / {budget} pts · {countLabel(data.groups.length, 'unit')} ·{' '}
            {countLabel(
              input.price.units.reduce((count, unit) => count + unit.size.models, 0),
              'model',
            )}
          </p>
          {warnings.length ? (
            <ul className="pack-warnings">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <p className="pack-fineprint">
            {rulesVersionLabel({ ...data.faction, edition: input.price.edition ?? data.faction.edition })}
            {data.cards.dataslate ? ` · ${data.cards.dataslate}` : ''} · Catalogue revision{' '}
            <span className="break-all">{input.price.revision}</span> ·{' '}
            {input.url ? (
              <>
                <a href={input.url}>{input.url}</a> (keeps the roster’s access restrictions)
              </>
            ) : (
              'Draft on this device; save it for a roster link'
            )}
            . Records the army at printing time; reference data can change.
          </p>
        </header>
        {data.groups.map(({ host, joined, transport }, index) => (
          <section className="pack-unit" id={`pack-unit-${host.key}`} key={host.key} data-print-unit={host.name}>
            {[host, ...joined].map((unit) => (
              <article key={unit.key} className="pack-sheet" data-print-datasheet={unit.name}>
                <header>
                  <h2>
                    <span className="pack-number">{index + 1}</span>
                    {title(unit)}
                  </h2>
                  <p>
                    {countLabel(unit.size.models, 'model')} · {unit.points} pts
                    {hasWarlordToggle(unit.toggles) ? ' · Warlord' : ''}
                    {unit === host ? '' : ` · ${ATTACHMENT_LABELS[unit.attachment?.kind ?? 'support'].joining} ${title(host)}`}
                  </p>
                </header>
                {unit === host && transport ? (
                  <p className="pack-embark" data-print-embark>
                    <span>Starts embarked in</span> {title(transport)} (unit {transport.number})
                  </p>
                ) : null}
                {unit.wargear.length ? (
                  <p className="pack-wargear">
                    <span>Wargear</span> {unit.wargear.map((piece) => `${piece.count}× ${piece.name}`).join(', ')}
                  </p>
                ) : null}
                {input.picks[unit.key]?.note ? (
                  <p className="pack-note ph-no-capture whitespace-pre-line" data-print-note>
                    <span>Note</span> {input.picks[unit.key]?.note}
                  </p>
                ) : null}
                <UnitPrintDatasheet catalogueId={unit.catalogueId} sheet={unit.sheets.selected!} />
                {unit.specials.map(({ name, label, option }) => (
                  <section key={`${label}:${name}`} className="pack-rule" data-print-special={name}>
                    <h3>
                      {name} ({label})
                    </h3>
                    <DatasheetUnit.Provider
                      value={data.detachments.find((detachment) => detachment.id === option?.detachment)?.owner ?? null}
                    >
                      {option?.vsDataId ? (
                        <SummaryById catalogueId={input.catalogueId} id={option.vsDataId} className={PRINTED_RULE} />
                      ) : option?.description ? (
                        <RuleText text={option.description} name={name} className={PRINTED_RULE} />
                      ) : (
                        <SummaryByName name={name} className={PRINTED_RULE} />
                      )}
                    </DatasheetUnit.Provider>
                  </section>
                ))}
              </article>
            ))}
          </section>
        ))}
        <div className="pack-appendix">
          <section className="pack-section">
            <h2>Army rules</h2>
            {data.faction.armyRules.length ? (
              data.faction.armyRules.map((rule, at) => (
                <section className="pack-rule" key={rule.name}>
                  <h3>{rule.name}</h3>
                  <PrintedSummary summary={armyRuleSummaries[at]} />
                </section>
              ))
            ) : (
              <p>No army rule description is available.</p>
            )}
            {data.detachments.map((detachment) => (
              <DatasheetUnit.Provider key={detachment.name} value={detachment.owner}>
                <section>
                  <h3 className="pack-subhead">{detachment.name}</h3>
                  {detachment.rules.length ? (
                    detachment.rules.map((rule) => (
                      <section className="pack-rule" key={rule.name}>
                        <h3>{rule.name}</h3>
                        {rule.vsDataId ? (
                          <SummaryById
                            catalogueId={input.catalogueId}
                            id={rule.vsDataId}
                            className={PRINTED_RULE}
                            fallback={<p>No description is available.</p>}
                          />
                        ) : rule.description ? (
                          <RuleText text={rule.description} name={rule.name} abilityId={rule.bsdataId} className={PRINTED_RULE} />
                        ) : (
                          <p>No description is available.</p>
                        )}
                      </section>
                    ))
                  ) : (
                    <p>No detachment rule description is available.</p>
                  )}
                </section>
              </DatasheetUnit.Provider>
            ))}
          </section>
          <section className="pack-section">
            <h2>Stratagems</h2>
            {stratagems.map((stratagem) => {
              const written = data.cards.written.find((card) => card.key === currentStratagemId(stratagem.key))
              return (
                <section className="pack-rule pack-stratagem" key={stratagem.key}>
                  <h3>
                    <span>{stratagem.name}</span>
                    <span className="pack-cp">{stratagem.cp} CP</span>
                  </h3>
                  <p className="pack-meta">
                    {[stratagem.detachment, written?.type, ...stratagemTiming(stratagem)].filter(Boolean).join(' · ')}
                  </p>
                  <SummaryById
                    catalogueId={input.catalogueId}
                    id={currentStratagemId(stratagem.key)}
                    className={PRINTED_RULE}
                    fallback={<p>No description is available.</p>}
                  />
                </section>
              )
            })}
          </section>
          <section className="pack-section">
            <h2>Abilities and weapon rules</h2>
            {appendix.map((rule) => (
              <section className="pack-rule" key={rule.key}>
                <h3>{rule.names.join(', ')}</h3>
                {'record' in rule ? (
                  <RecordSummary record={rule.record} fallback={NO_DESCRIPTION} />
                ) : 'vsDataId' in rule ? (
                  <SummaryById catalogueId={rule.catalogueId} id={rule.vsDataId} className={PRINTED_RULE} fallback={NO_DESCRIPTION} />
                ) : (
                  <PrintedSummary summary={appendixSummaries.get(rule.key)} fallback={NO_DESCRIPTION} />
                )}
              </section>
            ))}
          </section>
        </div>
        {/* A printed pack leaves the app and its sources page, so it names where its words and prices came from. */}
        <p>Rules summaries from VS Data; prices from VS Data and the BSData Munitorum Field Manual. Data sources: praetorium.gg/sources</p>
      </div>
    </div>
  )
}

/**
 * Each Enhancement and upgrade the unit takes with the option it took, which holds its VS Data record. The priced names
 * drop an upgrade's mark, so an option is joined by its own name, then by its slug, and each option to one name only.
 */
function printSpecials(unit: Price['units'][number]) {
  const choices: readonly LoadoutChoice[] = unit.choices
  const selected = (kind: 'enhancement' | 'upgrade', label: string, names: readonly string[]) => {
    const options = choices
      .filter((choice) => choice.kind === kind)
      .flatMap((choice) => choice.options.filter((option) => option.count > 0))
    const taken = new Set<(typeof options)[number]>()
    return names.map((name) => {
      const open = options.filter((candidate) => !taken.has(candidate))
      const option = open.find((each) => each.name === name) ?? open.find((each) => routeSlug(each.name) === routeSlug(name))
      if (option) taken.add(option)
      return { name, label, option }
    })
  }
  return [...selected('enhancement', 'Enhancement', unit.enhancements), ...selected('upgrade', 'Upgrade', unit.upgrades)]
}

const NO_DESCRIPTION = <p>No description is available.</p>

/** A summary the pack reads itself, at its size: a skeleton while asked for, `fallback` where there is none. */
function PrintedSummary({ summary, fallback = null }: { summary: RuleSummary | null | undefined; fallback?: ReactNode }) {
  if (summary === undefined) return <RuleSummarySkeleton className={PRINTED_RULE} />
  return summary ? <RuleSummaryText summary={summary} className={PRINTED_RULE} /> : fallback
}

/** Whether `RuleText` reads a rule's summary, rather than showing only its fallback: its words are tokens, or it has none but a name. */
const summarised = (rule: SourcedRule) => hasTextTokens(rule.text) || (!rule.text && Boolean(rule.name))

/**
 * The summary of each rule as `RuleText` prints it (`useSourcedRuleSummaries`), through to the whole core rule a name
 * falls back to, and whether every one is answered, so the pack starts printing only once each has arrived. Undefined
 * while asked for; null where there is none or `RuleText` would read none.
 */
export function usePrintedSummaries(rules: readonly SourcedRule[]) {
  const asked = rules.filter(summarised)
  const found = useSourcedRuleSummaries(asked)
  const byRule = new Map(asked.map((rule, at) => [rule, found[at]]))
  return {
    summaries: rules.map((rule) => (summarised(rule) ? byRule.get(rule) : null)),
    settled: found.every((summary) => summary !== undefined),
  }
}

/**
 * A rule the appendix prints once, by the record it is: a VS Data weapon or core ability by `kind:id` in a rules version,
 * a VS Data ability by its id in the rules version of the book it is read in, else the catalogue's rule by its name and
 * text. A rule the catalogue prints text for reads that text, so a rules version's own wording stands over the current
 * release's record of the rule. `names` are the names it is printed under, as Anti-INFANTRY 4+ and Anti-VEHICLE 2+ are
 * one Anti record.
 */
type AppendixRule = { key: string; names: string[] } & AppendixSource
type AppendixSource = { record: string } | { vsDataId: string; catalogueId: string } | { text: string }

type PackUnit = { catalogueId: string; sheets: { selected?: Datasheet | null } }

/**
 * Every shared rule the pack's units and cards name, each once by its record: the units' keyword rules, the weapon
 * keywords and core abilities VS Data has a record of, and their faction abilities, then the cards' and detachments'
 * keyword rules, which are the roster's book's (`catalogueId`). A core or faction ability with neither text nor record is
 * left to its name on the datasheet.
 */
function appendixRules(
  pack: {
    groups: readonly { host: PackUnit; joined: readonly PackUnit[] }[]
    cards: { keywordRules: readonly { name: string; description: string }[] }
    detachments: readonly { keywordRules: readonly { name: string; description: string }[] }[]
  },
  catalogueId: string,
  has: (key: string) => boolean,
): AppendixRule[] {
  const rules = new Map<string, AppendixRule>()
  const add = (name: string, key: string, source: AppendixSource) => {
    const found = rules.get(key)
    // The rule's own text, met after its record, takes the record's place.
    if (!found || ('record' in found && 'text' in source)) rules.set(key, { key, names: found?.names ?? [], ...source })
    const names = rules.get(key)!.names
    if (!names.some((named) => named.toLowerCase() === name.toLowerCase())) names.push(name)
  }
  // A record is one rule within its rules version, as two versions can word one ability differently.
  const recordKey = (book: string, record: string) => `${catalogueEditionId(book) ?? ''}:${record}`
  const keyword = (book: string, { name, description }: { name: string; description: string }) => {
    const record = keywordRecordKey(name, has)
    const key = record ? recordKey(book, record) : `text:${name}\0${description}`
    add(name, key, record && !description ? { record } : { text: description })
  }
  for (const { host, joined } of pack.groups)
    for (const { catalogueId: book, sheets } of [host, ...joined]) {
      const sheet = sheets.selected
      if (!sheet) continue
      for (const rule of sheet.keywordRules) keyword(book, rule)
      const { ranged, melee } = datasheetProfilesByKind(sheet)
      for (const weapon of [...ranged, ...melee]) {
        const printed = weapon.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')?.value
        for (const { key, label } of profileKeywords(printed, has)) if (key) add(label, recordKey(book, key), { record: key })
      }
      for (const ability of sheet.abilities) {
        if (ability.kind !== 'core' && ability.kind !== 'faction') continue
        const record = abilityRecordKey(ability) ?? (ability.kind === 'core' ? keywordRecordKey(ability.name, has) : null)
        if (ability.description) {
          const key = record ? recordKey(book, record) : `text:${ability.name}\0${ability.description}`
          add(ability.name, key, { text: ability.description })
        } else if (record) add(ability.name, recordKey(book, record), { record })
        else if (ability.vsDataId) {
          const vsDataId = ability.vsDataId
          add(ability.name, `vs:${catalogueEditionId(book) ?? ''}:${vsDataId}`, { vsDataId, catalogueId: book })
        }
      }
    }
  for (const rule of [...pack.cards.keywordRules, ...pack.detachments.flatMap((detachment) => detachment.keywordRules)])
    keyword(catalogueId, rule)
  return [...rules.values()]
}

/**
 * Whether VS Data has answered for each rule printed by id: in the rules version of its book, and in the current one
 * where its own release does not publish it, as `SummaryById` reads it.
 */
function useVsRecordsSettled(records: readonly { catalogueId: string; id: string }[]) {
  const editions = [...new Set(records.map((record) => catalogueEditionId(record.catalogueId)))]
  const answers = useQueries({ queries: editions.map((edition) => ruleUnitsQuery(edition)) })
  const asked = answers.some((answer) => answer.isPending)
  const unpublished = records.some((record) => {
    const edition = catalogueEditionId(record.catalogueId)
    return edition !== null && !answers[editions.indexOf(edition)]?.data?.abilities[record.id]
  })
  const current = useQuery({ ...ruleUnitsQuery(null), enabled: unpublished && !asked })
  return !asked && !(unpublished && current.isPending)
}

/** A unit's printed datasheet, its abilities finding their summaries through the unit where their text alone does not. */
function UnitPrintDatasheet({ catalogueId, sheet }: { catalogueId: string; sheet: Parameters<typeof RosterPrintDatasheet>[0]['sheet'] }) {
  const unitKey = datasheetUnit(catalogueId, sheet.id)
  return (
    <DatasheetUnit.Provider value={unitKey}>
      <RosterPrintDatasheet sheet={sheet} catalogueId={catalogueId} />
    </DatasheetUnit.Provider>
  )
}
