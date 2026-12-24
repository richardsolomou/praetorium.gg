import { Fragment, type ReactNode } from 'react'
import type { Datasheet } from '../../../contracts/catalogue'
import { abilityRecordKey } from '../../../core/datasheet'
import { splitWeaponKeywords } from '../../../core/ruleReference'
import { printedWeaponName } from '../../../core/wargearNames'
import {
  datasheetCharacteristicKindOf,
  datasheetProfilesByKind,
  isWrittenInvulnerableSave,
  statlineValues,
} from '../../../core/datasheetStructure'
import type { RuleSummary } from '../../../contracts/rules'
import { SummaryById } from '../../components/RuleText'
import { RuleSummarySkeleton, RuleSummaryText } from '../../components/RuleSummaryText'
import { datasheetUnit, type SourcedRule } from '../../components/UnitFromVsData'
import { useAbilitySummary } from '../../ruleSummaries'
import { InvulnerableSaves, useInvulnerableSaves } from '../../components/InvulnerableSaves'
import { conditionalName, unitKeywordsText } from '../../components/Keyword'
import { abilityPicks, ruleProfileSections, weaponProfileGroups, weaponShapedProfile } from '../../datasheet'

type Profile = Datasheet['profiles'][number]
type Ability = Datasheet['abilities'][number]

/** A rule's summary as the pack read it: undefined while asked for, null where there is none or its text names none. */
export type PrintedSummaryOf = (rule: SourcedRule) => RuleSummary | null | undefined

/** One rule's identity among those the pack reads, so the datasheet finds the summary the pack waited for. */
export const printedRuleKey = (rule: SourcedRule) => JSON.stringify([rule.owner, rule.text, rule.name ?? null, rule.abilityId ?? null])

const abilityRule = (owner: string, ability: Ability): SourcedRule => ({
  text: ability.description ?? '',
  owner,
  name: ability.name,
  abilityId: ability.id,
})
const profileRule = (owner: string, profile: Profile, value: Profile['values'][number]): SourcedRule => ({
  text: value.value,
  owner,
  name: profile.name,
  abilityId: profile.id,
})

/**
 * Every rule a datasheet prints by its text, under the unit `RuleText` would read it in: its own abilities with text and
 * its rule profiles' values. The pack reads these once and passes their summaries back (`PrintedSummaryOf`).
 */
export function datasheetPrintedRules(catalogueId: string, sheet: Datasheet): SourcedRule[] {
  const owner = datasheetUnit(catalogueId, sheet.id)
  return [
    ...sheet.abilities.flatMap((ability) =>
      ability.kind !== 'core' && ability.kind !== 'faction' && ability.description ? [abilityRule(owner, ability)] : [],
    ),
    ...ruleProfileSections(sheet.profiles).flatMap((section) =>
      section.profiles.flatMap((profile) =>
        weaponShapedProfile(profile) ? [] : profile.values.map((value) => profileRule(owner, profile, value)),
      ),
    ),
  ]
}

/** A summary the pack reads itself, at its size: a skeleton while asked for, `fallback` where there is none. */
export function PrintedSummary({ summary, fallback = null }: { summary: RuleSummary | null | undefined; fallback?: ReactNode }) {
  if (summary === undefined) return <RuleSummarySkeleton className={PRINTED_RULE} />
  return summary ? <RuleSummaryText summary={summary} className={PRINTED_RULE} /> : fallback
}

/** Rules text at the pack's own size, since the screen's sets it larger and spaced for reading. */
export const PRINTED_RULE = 'mt-0 space-y-1 text-[length:inherit] leading-[inherit]'

const shownValue = (value: Profile['values'][number]) => value.value.trim() || '—'
// Split as the keyword tooltips and the pack's appendix read them (`profileKeywords`), so each prints once by its own name.
const keywordsOf = (profile: Profile) =>
  splitWeaponKeywords(profile.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')?.value).join(', ')
// Multi-profile weapons carry their mode in the name, after a leading marker the datacards use for indentation.
const weaponName = (weapon: Profile) => printedWeaponName(weapon.name).replace(/^[^\p{L}\p{N}]+/u, '')
const statsOf = (profile: Profile) => profile.values.filter((value) => datasheetCharacteristicKindOf(value) !== 'keywords')

/** A VS Data weapon or core ability by its `kind:id`, at the pack's size: a skeleton while asked for, `fallback` where none. */
export function RecordSummary({ record, fallback = null }: { record: string; fallback?: ReactNode }) {
  const summary = useAbilitySummary({ key: record })
  if (summary === undefined) return <RuleSummarySkeleton className={PRINTED_RULE} />
  return summary ? <RuleSummaryText summary={summary} className={PRINTED_RULE} /> : fallback
}

/** What one of a unit's own abilities prints: its text's summary, else its VS Data record's, by id or `kind:id`. */
function OwnAbilityRule({
  ability,
  catalogueId,
  owner,
  summaryOf,
}: {
  ability: Ability
  catalogueId: string
  owner: string
  summaryOf: PrintedSummaryOf
}) {
  if (ability.description) return <PrintedSummary summary={summaryOf(abilityRule(owner, ability))} />
  // An ability VS Data alone gives a pick, as its wargear's, has no text of the catalogue's but is read by its own record.
  if (ability.vsDataId) return <SummaryById catalogueId={catalogueId} id={ability.vsDataId} className={PRINTED_RULE} />
  const record = abilityRecordKey(ability)
  return record ? <RecordSummary record={record} /> : null
}

/**
 * One datasheet as a printed table rather than the screen's cards: statlines, then every equipped weapon on one row
 * each, then the unit's own abilities. Core and faction abilities are only named, since the pack prints them once.
 * `catalogueId` is the book the unit is in, whose rules version its VS Data abilities are read in. The rules it prints
 * by their text show the summaries the pack read for `datasheetPrintedRules`, so it prints once each is in.
 */
export function RosterPrintDatasheet({
  sheet,
  catalogueId,
  summaryOf,
  written,
}: {
  sheet: Datasheet
  catalogueId: string
  summaryOf: PrintedSummaryOf
  /** The abilities the player wrote for the unit, printed after its own, named as customised. */
  written?: readonly { name: string; description: string }[]
}) {
  const owner = datasheetUnit(catalogueId, sheet.id)
  const { unit, ranged, melee } = datasheetProfilesByKind(sheet)
  // VS Data's typed saves, by the sheet's own VS Data unit where its entry names none, as a unit only VS Data defines.
  const saves = useInvulnerableSaves({
    id: sheet.id,
    vsUnitId: sheet.vsUnitId,
    profiles: unit,
    bearerSaves: sheet.bearerSaves,
    customSaves: sheet.customSaves,
  })
  // The printed save stands for the catalogue's ability writing it out.
  const listed = sheet.abilities.filter((ability) => !saves.length || !isWrittenInvulnerableSave(ability.name))
  const own = listed.filter((ability) => ability.kind !== 'core' && ability.kind !== 'faction')
  const shared = listed.filter((ability) => ability.kind === 'core' || ability.kind === 'faction')
  const extras = ruleProfileSections(sheet.profiles)
  // A pick prints with its options after it, each named for it, so none reads as always active.
  const { picks, always } = abilityPicks(own)
  const removed = sheet.removedAbilities ?? []
  const printed = [
    ...always.map((ability) => ({ ability, name: ability.name })),
    ...picks.flatMap(({ ability, options }) => [
      { ability, name: ability.name },
      ...options.map((option) => ({ ability: option, name: `${ability.name}: ${option.name}` })),
    ]),
  ]

  return (
    <>
      {unit.length ? <StatTable profiles={unit} /> : null}
      {saves.length ? <InvulnerableSaves saves={saves} look="print" /> : null}
      {ranged.length || melee.length ? (
        <table className="pack-weapons">
          <thead>
            <tr>
              <th scope="col">Weapon</th>
              {['Range', 'A', 'BS/WS', 'S', 'AP', 'D'].map((name) => (
                <th scope="col" key={name}>
                  {name}
                </th>
              ))}
              <th scope="col">Keywords</th>
            </tr>
          </thead>
          <WeaponRows label="Ranged" weapons={ranged} />
          <WeaponRows label="Melee" weapons={melee} />
        </table>
      ) : null}
      {own.length || written?.length || removed.length || shared.length || extras.length ? (
        <dl className="pack-abilities">
          {printed.map(({ ability, name }) => (
            <div key={ability.id}>
              <dt>
                {name}
                {ability.source ? ` (${ability.source})` : ''}
              </dt>
              <dd>
                <OwnAbilityRule ability={ability} catalogueId={catalogueId} owner={owner} summaryOf={summaryOf} />
              </dd>
            </div>
          ))}
          {written?.map((ability, at) => (
            // The player names abilities freely, so two can share a name.
            // oxlint-disable-next-line react/no-array-index-key
            <div key={`written:${at}`} className="ph-no-capture" data-print-custom-ability>
              <dt>{ability.name} (Custom)</dt>
              <dd className="whitespace-pre-line">{ability.description}</dd>
            </div>
          ))}
          {removed.length ? (
            <div data-print-removed-abilities>
              <dt>Removed (Custom)</dt>
              <dd>
                {removed.map(({ ability }, at) => (
                  <Fragment key={ability.id}>
                    {at ? ', ' : null}
                    <s>{ability.name}</s>
                  </Fragment>
                ))}
              </dd>
            </div>
          ) : null}
          {extras.flatMap((section) =>
            section.profiles.map((profile) => (
              <div key={profile.id}>
                <dt>{profile.name === section.title ? profile.name : `${section.title}: ${profile.name}`}</dt>
                <dd>
                  {weaponShapedProfile(profile)
                    ? statsOf(profile)
                        .map((value) => `${value.name} ${shownValue(value)}`)
                        .join(' · ')
                    : profile.values.map((value) => (
                        <PrintedSummary key={value.name} summary={summaryOf(profileRule(owner, profile, value))} />
                      ))}
                </dd>
              </div>
            )),
          )}
          {shared.length ? (
            <div>
              <dt>Shared abilities</dt>
              <dd>
                {shared
                  .map((ability) =>
                    ability.condition ? `${conditionalName(ability.name, ability.condition)} (only ${ability.condition})` : ability.name,
                  )
                  .join(', ')}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      <p className="pack-keywords">
        <span>Keywords</span> {unitKeywordsText(sheet)}
      </p>
    </>
  )
}

/** Every unit profile in one table, named only when the datasheet has more than one; the invulnerable saves print below it. */
function StatTable({ profiles }: { profiles: Profile[] }) {
  const shown = (profile: Profile) => statlineValues(profile.values)
  const columns = shown(profiles[0]!).map((value) => value.name)
  const named = profiles.length > 1
  return (
    <table className="pack-stats">
      <thead>
        <tr>
          {named ? <th scope="col">Model</th> : null}
          {columns.map((name) => (
            <th scope="col" key={name}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {profiles.map((profile) => (
          <tr key={profile.id}>
            {named ? <th scope="row">{profile.name}</th> : null}
            {shown(profile).map((value) => (
              <td key={value.name}>{shownValue(value)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function WeaponRows({ label, weapons }: { label: string; weapons: Profile[] }) {
  if (!weapons.length) return null
  return (
    <tbody>
      <tr className="pack-weapon-kind">
        <th scope="rowgroup" colSpan={8}>
          {label}
        </th>
      </tr>
      {weaponProfileGroups(weapons).flatMap((profiles) => {
        const first = profiles[0]!
        const count = first.count && first.count > 1 ? `${first.count}× ` : ''
        return profiles.map((weapon) => (
          <tr key={weapon.id}>
            <th scope="row">
              {count}
              {weaponName(weapon)}
            </th>
            {statsOf(weapon).map((value) => (
              <td key={value.name}>{shownValue(value)}</td>
            ))}
            <td>{keywordsOf(weapon)}</td>
          </tr>
        ))
      })}
    </tbody>
  )
}
