import type { ReactNode } from 'react'
import type { Datasheet } from '../../../contracts/catalogue'
import { abilityRecordKey } from '../../../core/datasheet'
import { splitWeaponKeywords } from '../../../core/ruleReference'
import {
  datasheetCharacteristicKindOf,
  datasheetProfilesByKind,
  isWrittenInvulnerableSave,
  statlineValues,
} from '../../../core/datasheetStructure'
import { RuleText, SummaryById } from '../../components/RuleText'
import { RuleSummarySkeleton, RuleSummaryText } from '../../components/RuleSummaryText'
import { useAbilitySummary } from '../../ruleSummaries'
import { InvulnerableSaves, useInvulnerableSaves } from '../../components/InvulnerableSaves'
import { conditionalName, unitKeywordsText } from '../../components/Keyword'
import { ruleProfileSections, weaponProfileGroups, weaponShapedProfile } from '../../datasheet'

type Profile = Datasheet['profiles'][number]

/** Rules text at the pack's own size, since the screen's sets it larger and spaced for reading. */
export const PRINTED_RULE = 'mt-0 space-y-1 text-[length:inherit] leading-[inherit]'

const shownValue = (value: Profile['values'][number]) => value.value.trim() || '—'
// Split as the keyword tooltips and the pack's appendix read them (`profileKeywords`), so each prints once by its own name.
const keywordsOf = (profile: Profile) =>
  splitWeaponKeywords(profile.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')?.value).join(', ')
// Multi-profile weapons carry their mode in the name, after a leading marker the datacards use for indentation.
const weaponName = (weapon: Profile) => weapon.name.replace(/^[^\p{L}\p{N}]+/u, '')
const statsOf = (profile: Profile) => profile.values.filter((value) => datasheetCharacteristicKindOf(value) !== 'keywords')

/** A VS Data weapon or core ability by its `kind:id`, at the pack's size: a skeleton while asked for, `fallback` where none. */
export function RecordSummary({ record, fallback = null }: { record: string; fallback?: ReactNode }) {
  const summary = useAbilitySummary({ key: record })
  if (summary === undefined) return <RuleSummarySkeleton className={PRINTED_RULE} />
  return summary ? <RuleSummaryText summary={summary} className={PRINTED_RULE} /> : fallback
}

/** What one of a unit's own abilities prints: its text's summary, else its VS Data record's, by id or `kind:id`. */
function OwnAbilityRule({ ability, catalogueId }: { ability: Datasheet['abilities'][number]; catalogueId: string }) {
  if (ability.description)
    return <RuleText text={ability.description} className={PRINTED_RULE} name={ability.name} abilityId={ability.id} />
  // An ability VS Data alone gives a pick, as its wargear's, has no text of the catalogue's but is read by its own record.
  if (ability.vsDataId) return <SummaryById catalogueId={catalogueId} id={ability.vsDataId} className={PRINTED_RULE} />
  const record = abilityRecordKey(ability)
  return record ? <RecordSummary record={record} /> : null
}

/**
 * One datasheet as a printed table rather than the screen's cards: statlines, then every equipped weapon on one row
 * each, then the unit's own abilities. Core and faction abilities are only named, since the pack prints them once.
 * `catalogueId` is the book the unit is in, whose rules version its VS Data abilities are read in.
 */
export function RosterPrintDatasheet({ sheet, catalogueId }: { sheet: Datasheet; catalogueId: string }) {
  const { unit, ranged, melee } = datasheetProfilesByKind(sheet)
  // VS Data's typed saves, by the sheet's own VS Data unit where its entry names none, as a unit only VS Data defines.
  const saves = useInvulnerableSaves({ id: sheet.id, vsUnitId: sheet.vsUnitId, profiles: unit, bearerSaves: sheet.bearerSaves })
  // The printed save stands for the catalogue's ability writing it out.
  const listed = sheet.abilities.filter((ability) => !saves.length || !isWrittenInvulnerableSave(ability.name))
  const own = listed.filter((ability) => ability.kind !== 'core' && ability.kind !== 'faction')
  const shared = listed.filter((ability) => ability.kind === 'core' || ability.kind === 'faction')
  const extras = ruleProfileSections(sheet.profiles)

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
      {own.length || shared.length || extras.length ? (
        <dl className="pack-abilities">
          {own.map((ability) => (
            <div key={ability.id}>
              <dt>
                {ability.name}
                {ability.source ? ` (${ability.source})` : ''}
              </dt>
              <dd>
                <OwnAbilityRule ability={ability} catalogueId={catalogueId} />
              </dd>
            </div>
          ))}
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
                        <RuleText key={value.name} text={value.value} className={PRINTED_RULE} name={profile.name} abilityId={profile.id} />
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
