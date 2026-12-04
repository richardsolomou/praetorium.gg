import { currentStratagemId } from '../../../core/legacyStratagemIds'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
import { DatasheetUnit, datasheetUnit, detachmentRulesOwner } from '../../components/UnitFromVsData'
import type { priceRoster } from '../../functions'
import { RuleText, SummaryById, SummaryByName } from '../../components/RuleText'
import { useVsDataSummaries } from '../../components/UnitFromVsData'
import { useRuleSummariesSettled } from '../../ruleSummaries'
import { ruleProfileSections, weaponShapedProfile } from '../../datasheet'
import { PRINTED_RULE, RosterPrintDatasheet } from './RosterPrintDatasheet'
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
      // An ability only BSData prints finds its summary through its unit, so the pack waits for the units as for summaries.
      await client.query(ruleUnitsQuery(catalogueEditionId(input.catalogueId)))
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
            return { ...unit, attachedTo: pick?.attachedTo, sheets, specials: printSpecials(unit) }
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
  const referencedRulesOf = (pack: Pack) => {
    return [
      ...new Map(
        [
          ...pack.groups.flatMap(({ host, joined }) =>
            [host, ...joined].flatMap((unit) => [
              ...unit.sheets.selected!.keywordRules,
              ...unit.sheets.selected!.abilities.flatMap((ability) =>
                (ability.kind === 'core' || ability.kind === 'faction') && ability.description
                  ? [{ name: ability.name, description: ability.description }]
                  : [],
              ),
            ]),
          ),
          ...pack.cards.keywordRules,
          ...pack.detachments.flatMap((detachment) => detachment.keywordRules),
        ].map((rule) => [`${rule.name}\0${rule.description}`, rule]),
      ).values(),
    ]
  }
  // Every rule the pack draws, so printing can wait until the device has each one's summary.
  const printedTexts = (pack: Pack) => [
    ...pack.groups.flatMap(({ host, joined }) =>
      [host, ...joined].flatMap(({ sheets, specials }) => [
        ...sheets.selected!.abilities.flatMap((ability) =>
          ability.kind !== 'core' && ability.kind !== 'faction' && ability.description ? [ability.description] : [],
        ),
        ...ruleProfileSections(sheets.selected!.profiles).flatMap((section) =>
          section.profiles.flatMap((profile) => (weaponShapedProfile(profile) ? [] : profile.values.map((value) => value.value))),
        ),
        ...specials.flatMap(({ option }) => (option?.description && !option.vsDataId ? [option.description] : [])),
      ]),
    ),
    ...pack.faction.armyRules.map((rule) => rule.description),
    ...pack.detachments.flatMap((detachment) =>
      detachment.rules.flatMap((rule) => (rule.description && !rule.vsDataId ? [rule.description] : [])),
    ),
    ...referencedRulesOf(pack).map((rule) => rule.description),
  ]
  // And every card it prints by VS Data id.
  const printedIds = (pack: Pack) => [
    ...pack.groups.flatMap(({ host, joined }) =>
      [host, ...joined].flatMap(({ specials }) => specials.flatMap(({ option }) => (option?.vsDataId ? [option.vsDataId] : []))),
    ),
    ...pack.detachments.flatMap((detachment) => detachment.rules.flatMap((rule) => (rule.vsDataId ? [rule.vsDataId] : []))),
    ...[...pack.cards.core, ...pack.cards.stratagems].map((stratagem) => currentStratagemId(stratagem.key)),
  ]

  // A rule with no text of its own prints VS Data's ability of its name, so the pack waits for those too.
  const named = Boolean(data && [...data.faction.armyRules, ...referencedRulesOf(data)].some((rule) => !rule.description))
  const abilities = useQuery({ ...ruleAbilitySummariesQuery(), enabled: named })
  const ids = data ? printedIds(data) : []
  const summaryOf = useVsDataSummaries(input.catalogueId, ids)
  const settled =
    useRuleSummariesSettled(data ? printedTexts(data) : []) &&
    !(named && abilities.isPending) &&
    ids.every((id) => summaryOf(id) !== undefined)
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
  const referencedRules = referencedRulesOf(data)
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
                <UnitPrintDatasheet catalogueId={input.catalogueId} sheet={unit.sheets.selected!} />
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
              data.faction.armyRules.map((rule) => (
                <section className="pack-rule" key={rule.name}>
                  <h3>{rule.name}</h3>
                  <RuleText text={rule.description} name={rule.name} className={PRINTED_RULE} />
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
            {referencedRules.map((rule) => (
              <section className="pack-rule" key={`${rule.name}\0${rule.description}`}>
                <h3>{rule.name}</h3>
                <RuleText text={rule.description} name={rule.name} className={PRINTED_RULE} />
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

function printSpecials(unit: Price['units'][number]) {
  const choices: readonly LoadoutChoice[] = unit.choices
  const selected = (kind: 'enhancement' | 'upgrade', label: string, names: readonly string[]) => {
    const options = choices
      .filter((choice) => choice.kind === kind)
      .flatMap((choice) => choice.options.filter((option) => option.count > 0))
    return names.map((name) => ({ name, label, option: options.find((option) => routeSlug(option.name) === routeSlug(name)) }))
  }
  return [...selected('enhancement', 'Enhancement', unit.enhancements), ...selected('upgrade', 'Upgrade', unit.upgrades)]
}

/** A unit's printed datasheet, its abilities finding their summaries through the unit where their text alone does not. */
function UnitPrintDatasheet({ catalogueId, sheet }: { catalogueId: string; sheet: Parameters<typeof RosterPrintDatasheet>[0]['sheet'] }) {
  const unitKey = datasheetUnit(catalogueId, sheet.id)
  return (
    <DatasheetUnit.Provider value={unitKey}>
      <RosterPrintDatasheet sheet={sheet} />
    </DatasheetUnit.Provider>
  )
}
