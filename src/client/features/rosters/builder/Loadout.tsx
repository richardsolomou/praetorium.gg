import { useQuery } from '@tanstack/react-query'
import { DatasheetSaves } from '../../../components/InvulnerableSaves'
import { usePostHog } from '@posthog/react'
import { cloneElement, type ReactElement, type ReactNode, useEffect, useMemo, useRef } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { RosterPick } from '../../../../core/roster'
import { isUnitCompositionChoice, VS_ALLEGIANCE, VS_MODELS } from '../../../../core/unitChoices'
import { primaryUnitProfile, weaponProfileGroupName, weaponProfileGroups } from '../../../datasheet'
import { uniqueBy } from '../../../../core/collections'
import { wargearKey } from '../../../../core/wargearNames'
import { useCompactLoadout } from './compactLoadout'
import { datasheetLoad, factionQuery, type Fielded, loadoutDatasheetsQuery } from '../../../queries'
import { useSettled } from '../../../useSettled'
import { UnitProfile, type WeaponMark, WeaponProfiles, WeaponSummary } from '../../../components/DatasheetProfiles'
import {
  type LoadoutChoice,
  type LoadoutModel,
  type LoadoutUnit,
  type WeaponProfileData,
  profilesCarry,
  viewedWeapons,
  orderedChoices,
  unmodeledGrantedWeapons,
  weaponTotals,
  type SpreadUpdate,
  wholeSquadTakes,
} from './loadoutModel'
import {
  EitherChoice,
  LoadoutLoading,
  type OptionNote,
  SpecialChoice,
  SpreadChoice,
  type StandingWargear,
  WargearRow,
} from './LoadoutControls'
import { ModelCard } from './ModelCard'
import { SwapCard } from './SwapCard'
import { vsTakesSpread, vsTakesSteps } from './usePicks'
import { BANDS, bandOf, drawsAsSwaps } from './weaponSwaps'
import { CountedSwapCard } from './CountedSwapCard'
import { drawsCounted } from './countedSwaps'
import { DatasheetUnit, datasheetUnit, useVsDataUnit } from '../../../components/UnitFromVsData'
import { BattleChoices, useBattleChoices } from './BattleChoices'
import { detachmentRuleOwners } from './useDetachmentRules'
import type { ReminderControls } from '../ReminderButton'
import { Problem } from '../../../components/Problem'
import { isVsOnlyEntry } from '../../../../shared/vsDataPoints'

type Props = {
  catalogueId: string
  unit: LoadoutUnit | null
  loading?: boolean
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  onChoose: (key: string, optionId: string) => void
  onSpread: (key: string, update: SpreadUpdate) => void
  editable?: boolean
  embedded?: boolean
  /** Only what the player can change: no stat line, saves, or weapons and models that come with no choice. */
  controlsOnly?: boolean
  controlsDisabled?: boolean
  showOptions?: boolean
  reference?: ReactElement<{ providedSheet?: Datasheet | null }>
  /** A persisted read-only roster can be resolved without sending its picks. */
  persistedRoster?: { id: string }
  /** A list a battle or sealed event froze, read on the rules version it was fielded under. */
  fielded?: Fielded
  /** Shown in place of the loadout when its datasheet cannot be read. */
  unavailable?: ReactNode
  reminders?: ReminderControls
  /** Something to say beside an option, such as what it would do in a combat simulation. */
  optionNote?: OptionNote
  /** The roster's own fields for this unit, scrolled with the loadout. */
  header?: ReactNode
  /** Shown below everything else the pane holds. */
  footer?: ReactNode
  /** Whose in-battle picks the pane offers, as a list or an army in a battle, showing the profiles as each leaves them. */
  battleChoices?: string
  /** What a battle's survivors still carry, so wargear nobody standing holds reads as gone. */
  standing?: StandingWargear
}

/**
 * What the selected unit is carrying.
 *
 * While building, a card per kind of model, the way a datasheet reads, and below them
 * whatever the unit chooses as a whole. Read-only, every gun the unit fires in one list
 * and the melee weapons by model, since each model fights with only one. Deciding which
 * of the two places a choice belongs to is this file's only real work — the controls themselves live in `LoadoutControls.tsx` and
 * the reasoning behind them in `loadoutModel.ts`.
 */
export function Loadout({
  catalogueId,
  unit,
  loading = false,
  detachmentIds,
  picks,
  pickIndex,
  onChoose,
  onSpread,
  editable = true,
  embedded = false,
  controlsOnly = false,
  controlsDisabled = false,
  showOptions = true,
  reference,
  persistedRoster,
  fielded = false,
  unavailable,
  reminders,
  optionNote,
  header,
  footer,
  battleChoices,
  standing,
}: Props) {
  const posthog = usePostHog()
  const capturedAt = useRef(0)
  // Only once the player stops changing the list, so a held stepper asks once.
  const detachments = useSettled(detachmentIds)
  const { data: faction } = useQuery({ ...factionQuery(catalogueId), enabled: Boolean(catalogueId) })
  const ruleOwners = useMemo(() => detachmentRuleOwners(catalogueId, faction), [catalogueId, faction])
  const settledPicks = useSettled(picks)

  // A pane that swapped units keeps nothing from the last one; one that only had a
  // count changed keeps what it was showing, so the profiles do not blink.
  const forSameUnit = (previousQuery?: { queryKey: readonly unknown[] }) => previousQuery?.queryKey[2] === unit?.entryId
  // A unit only VS Data defines has no catalogue datasheet to load.
  const vsOnly = Boolean(unit && isVsOnlyEntry(unit.entryId))
  const request = loadoutDatasheetsQuery(catalogueId, unit?.entryId ?? '', detachments, settledPicks, pickIndex, persistedRoster, fielded)
  const {
    data: sheets,
    dataUpdatedAt,
    isError,
    isPending,
  } = useQuery({
    ...request,
    enabled: request.enabled && !vsOnly && (pickIndex === null || settledPicks[pickIndex]?.entryId === unit?.entryId),
    placeholderData: (previous, previousQuery) => (forSameUnit(previousQuery) ? previous : undefined),
  })
  useEffect(() => {
    const measured = sheets && datasheetLoad(sheets)
    if (!sheets || !measured || dataUpdatedAt <= capturedAt.current) return
    capturedAt.current = dataUpdatedAt
    const frame = requestAnimationFrame(() => {
      posthog.capture('roster_datasheet_rendered', {
        unit_count: picks.length,
        request_duration_ms: Math.round(measured.request),
        render_duration_ms: Math.round(performance.now() - measured.resolvedAt),
        editable,
        datacard_join: sheets.datacardJoin,
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [dataUpdatedAt, editable, picks.length, posthog, sheets])
  const { sheet: battleSheet, ...battle } = useBattleChoices({
    scope: battleChoices,
    catalogueId,
    entryId: unit?.entryId,
    detachmentIds: detachments,
    picks: settledPicks,
    pickIndex,
    fielded,
  })
  const sheet = useMemo(() => battleSheet(sheets?.selected), [battleSheet, sheets?.selected])
  const unitOptions = useVsDataUnit(catalogueId, unit?.entryId ?? '', Boolean(unit?.entryId))?.options
  // Every weapon the unit could take, priced and modified as this list would have
  // it: an enhancement that adds to a weapon's Attacks is part of the choice, so it
  // has to be visible before the choice is made rather than after.
  const availableSheet = useMemo(() => battleSheet(sheets?.available), [battleSheet, sheets?.available])

  if (loading) return <LoadoutLoading />
  if (!unit) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="max-w-52 text-center text-xs text-faint">Select a unit from the roster to see its loadout.</p>
      </div>
    )
  }
  if (!sheet || !availableSheet) {
    return isError || !isPending || vsOnly ? (
      (unavailable ?? <Problem className="p-3 text-xs">This loadout could not be loaded. Try again shortly.</Problem>)
    ) : (
      <LoadoutLoading />
    )
  }

  const weapons = availableSheet.profiles.filter((profile) => profile.type === 'Ranged Weapons' || profile.type === 'Melee Weapons')
  const rules = battle.keywordRules(availableSheet.keywordRules)
  const abilities = availableSheet.abilities

  const equippedRanged = weaponTotals(sheet.profiles.filter((profile) => profile.type === 'Ranged Weapons'))
  const equippedMelee = weaponTotals(sheet.profiles.filter((profile) => profile.type === 'Melee Weapons'))
  const extraRanged = unmodeledGrantedWeapons(equippedRanged, unit.models, unit.choices)
  const extraMelee = unmodeledGrantedWeapons(equippedMelee, unit.models, unit.choices)
  const profile = primaryUnitProfile(sheet, sheets?.carriers)

  const viewed = showOptions ? null : viewedWeapons(unit, weapons, sheet.profiles)
  const mark: WeaponMark | undefined = standing
    ? (profiles) => {
        const carries = (piece: string) => profilesCarry(profiles, piece)
        return { fallen: standing.fallen(carries), sought: standing.sought(carries), left: standing.left(carries) }
      }
    : undefined
  const { models, loose } = divide(unit)
  const cards = controlsOnly ? unit.models.filter((model) => model.rows.length || models.has(model)) : unit.models
  const pick = pickIndex === null ? undefined : picks[pickIndex]
  // A VS Data pick saves every option's counts, and its models', as a BSData pick saves a group's spread.
  const saved = pick?.vs && unit && 'vs' in unit ? { ...pick.vs.options, [VS_MODELS]: pick.vs.models } : pick?.spreads
  // Read-only views list the unit's weapons by type, so only choices that are not wargear stay below them.
  const visibleLoose = showOptions
    ? loose
    : loose.filter((choice) => choice.kind && choice.options.some((option) => option.count || choice.chosen === option.id))
  const described = { weapons, abilities, rules }
  // The unit's own choices: wargear it answers as a whole belongs with the loadout; Enhancements, upgrades and an
  // allegiance are not wargear, so each has its own section.
  const ordered = orderedChoices(visibleLoose, weapons)
  const wargearLoose = ordered.filter((choice) => !choice.kind && choice.key !== VS_ALLEGIANCE)
  const specialLoose = ordered.filter((choice) => choice.kind)
  // An Enhancement the unit carries without choosing it reads as a chosen one, with nothing to change.
  const fixed: LoadoutChoice[] = (unit.fixedEnhancements ?? []).map((enhancement) => ({
    key: `fixed-enhancement:${enhancement.name}`,
    name: 'Enhancement',
    kind: 'enhancement',
    chosen: enhancement.name,
    optional: false,
    carried: true,
    room: 1,
    uniform: false,
    owner: null,
    options: [{ ...enhancement, id: enhancement.name, count: 1, min: 1, max: 1 }],
  }))
  const specials = [...specialLoose, ...fixed]
  const allegiance = ordered.filter((choice) => !choice.kind && choice.key === VS_ALLEGIANCE)
  const hasLoadout = (unit.models.length ? cards.length > 0 : !controlsOnly) || wargearLoose.length > 0
  /** One of the unit's own choices, its label shown where its section's heading does not already say it. */
  const looseChoice = (choice: LoadoutUnit['choices'][number], labelled = true) =>
    choice.kind ? (
      <SpecialChoice
        key={choice.key}
        choice={choice}
        unitName={unit.name}
        labelled={labelled}
        editable={editable}
        controlsDisabled={controlsDisabled}
        onChoose={onChoose}
        showOptions={showOptions}
        reminders={reminders}
        detachmentRuleOwners={ruleOwners}
      />
    ) : choice.room > 1 && !choice.uniform ? (
      <SpreadChoice
        key={choice.key}
        choice={choice}
        editable={editable}
        controlsDisabled={controlsDisabled}
        onSpread={onSpread}
        weapons={weapons}
        abilities={availableSheet.abilities}
        rules={rules}
        showOptions={showOptions}
        optionNote={optionNote}
        saved={saved?.[choice.key]}
      />
    ) : (
      <EitherChoice
        key={choice.key}
        choice={choice}
        unitName={unit.name}
        labelled={labelled}
        editable={editable}
        controlsDisabled={controlsDisabled}
        // A squad that must match answers once, and every model follows.
        onChoose={choice.uniform ? (key, optionId) => onSpread(key, () => wholeSquadTakes(choice, optionId)) : onChoose}
        weapons={weapons}
        abilities={availableSheet.abilities}
        rules={rules}
        showOptions={showOptions}
        optionNote={optionNote}
      />
    )
  const Container = embedded ? 'div' : ScrollArea
  const unitKey = datasheetUnit(catalogueId, unit.entryId)

  return (
    <DatasheetUnit.Provider value={unitKey}>
      <div className={`flex min-w-0 flex-col ${embedded ? '' : 'h-full'}`}>
        <Container
          className={
            embedded
              ? 'min-w-0 p-2.5'
              : 'min-h-0 min-w-0 max-w-full flex-1 overflow-hidden [&_[data-slot=scroll-area-viewport]]:touch-pan-y [&_[data-slot=scroll-area-viewport]]:!overflow-x-hidden [&_[data-slot=scroll-area-viewport]]:overscroll-x-none [&_[data-slot=scroll-area-viewport]]:p-2.5'
          }
        >
          <div className="w-full min-w-0 space-y-4">
            {header}
            {controlsOnly ? null : (
              <div className="space-y-1.5">
                {profile ? <UnitProfile profile={profile} invulnerable={false} /> : null}
                {profile ? (
                  <DatasheetSaves sheet={{ id: unit.entryId, profiles: [profile], bearerSaves: sheet.bearerSaves }} look="panel" />
                ) : null}
                <BattleChoices
                  choices={battle.choices}
                  chosen={battle.chosen}
                  onChoose={battle.choose}
                  rules={rules}
                  owners={{ abilities, detachments: ruleOwners, catalogueId }}
                />
              </div>
            )}
            {viewed ? (
              // Read, a loadout is the weapons the unit holds under the headings building it uses, listed rather than chosen.
              // Not a section of its own, so a model's card is the only section a weapon sits in.
              <div>
                <h2 className="rubric mb-3">Loadout</h2>
                <div className="space-y-4">
                  {viewed.ranged.length ? <WeaponSummary title="Ranged" label weapons={viewed.ranged} rules={rules} mark={mark} /> : null}
                  <MeleeByModel groups={viewed.melee} rules={rules} mark={mark} />
                </div>
              </div>
            ) : hasLoadout ? (
              <div>
                <h2 className="rubric mb-3">Loadout</h2>
                <div className="space-y-6">
                  {unit.models.length ? (
                    <div className="space-y-6">
                      {cards.map((model) =>
                        // A VS Data pick's cards read as the weapons they hold: a lone model's either-or swaps each weapon once,
                        // anything else counted against what it takes away. A catalogue pick keeps the card that counts each row.
                        editable && showOptions && !models.get(model) && drawsCounted(model, unit.choices) ? (
                          drawsAsSwaps(model, unit.choices) ? (
                            <SwapCard
                              // Two Lieutenants share their model ids, so the unit's place keeps one's Undo off the other.
                              key={`${pickIndex}:${model.members.map((member) => member.id).join('/')}`}
                              model={model}
                              named={cards.length > 1}
                              choices={unit.choices}
                              weapons={weapons}
                              abilities={abilities}
                              rules={rules}
                              onChoose={onChoose}
                              takes={pick ? (steps) => vsTakesSteps(pick, unit, steps) : undefined}
                              controlsDisabled={controlsDisabled}
                              points={unit.points}
                              optionNote={optionNote}
                            />
                          ) : (
                            <CountedSwapCard
                              key={model.members.map((member) => member.id).join('/')}
                              model={model}
                              named={cards.length > 1}
                              choices={unit.choices}
                              weapons={weapons}
                              abilities={abilities}
                              rules={rules}
                              onChoose={onChoose}
                              onSpread={onSpread}
                              takesSpread={pick ? (key, update) => vsTakesSpread(pick, unit, key, update) : undefined}
                              takesSteps={pick ? (steps) => vsTakesSteps(pick, unit, steps) : undefined}
                              editable={editable}
                              controlsDisabled={controlsDisabled}
                              optionNote={optionNote}
                            />
                          )
                        ) : (
                          <ModelCard
                            // A datasheet can name two kinds of model the same, so what tells
                            // the cards apart is the models they hold rather than the heading.
                            key={model.members.map((member) => member.id).join('/')}
                            model={model}
                            models={unit.models}
                            unitOptions={unitOptions}
                            unitModels={unit.size.models}
                            choices={unit.choices}
                            stands={models.get(model) ?? null}
                            onChoose={onChoose}
                            onSpread={onSpread}
                            editable={editable}
                            controlsDisabled={controlsDisabled}
                            showOptions={showOptions}
                            optionNote={optionNote}
                            saved={saved}
                            standing={standing}
                            {...described}
                          />
                        ),
                      )}
                      {!controlsOnly && extraRanged.length + extraMelee.length > 0 ? (
                        <CarriedWeapons weapons={[...extraRanged, ...extraMelee]} abilities={abilities} rules={rules} />
                      ) : null}
                    </div>
                  ) : controlsOnly ? null : (
                    <CarriedWeapons weapons={[...equippedRanged, ...equippedMelee]} abilities={abilities} rules={rules} />
                  )}
                  {wargearLoose.length ? <div className="grid gap-5">{wargearLoose.map((choice) => looseChoice(choice))}</div> : null}
                </div>
              </div>
            ) : null}
            {specials.length ? (
              <section>
                <h2 className="rubric mb-3">
                  {specials.some((choice) => choice.kind === 'enhancement')
                    ? specials.some((choice) => choice.kind === 'upgrade')
                      ? 'Enhancements and upgrades'
                      : 'Enhancements'
                    : 'Unit upgrades'}
                </h2>
                <div className="grid gap-5">
                  {specialLoose.map((choice) => looseChoice(choice, specials.length > 1))}
                  {fixed.map((choice) => (
                    <SpecialChoice
                      key={choice.key}
                      choice={choice}
                      unitName={unit.name}
                      labelled={specials.length > 1}
                      editable={false}
                      onChoose={onChoose}
                      reminders={reminders}
                      detachmentRuleOwners={ruleOwners}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {allegiance.length ? (
              <section>
                <h2 className="rubric mb-3">Allegiance</h2>
                <div className="grid gap-5">{allegiance.map((choice) => looseChoice(choice, false))}</div>
              </section>
            ) : null}
            {sheet && reference ? cloneElement(reference, { providedSheet: sheet }) : null}
            {footer}
          </div>
        </Container>
      </div>
    </DatasheetUnit.Provider>
  )
}

type Stood = { choice: LoadoutUnit['choices'][number]; option: LoadoutUnit['choices'][number]['options'][number] }

/**
 * Which choices belong to a model's own card, and which to the unit as a whole.
 *
 * Every choice a model carries is drawn inside that model's card, so what is left
 * over belongs to the unit — and a group whose every option is a card of its own is
 * answered by those cards rather than asked again below them. One question, one
 * control, whichever of the two places it ends up in.
 */
function divide(unit: LoadoutUnit): { models: Map<LoadoutModel, Stood>; loose: LoadoutUnit['choices'] } {
  const standingFor = (model: LoadoutModel): Stood | null => {
    const [member, ...rest] = model.members
    if (!member || rest.length || !member.choiceKey) return null
    if (model.rows.some((row) => row.optionId === member.id)) return null
    const choice = unit.choices.find((candidate) => candidate.key === member.choiceKey && !candidate.kind)
    const option = choice?.options.find((candidate) => candidate.id === member.id)
    return choice && option ? { choice, option } : null
  }

  const stood = new Map(unit.models.flatMap((model) => (standingFor(model) ? [[model, standingFor(model)!] as const] : [])))
  const modelled = new Set(unit.models.flatMap((model) => model.rows.map((row) => row.choiceKey)))
  const carded = new Set([...stood.values()].map((found) => found.option.id))
  const loose = unit.choices.filter(
    (choice) =>
      !(unit.size.options?.length && isUnitCompositionChoice(choice)) &&
      !modelled.has(choice.key) &&
      !choice.options.every((option) => carded.has(option.id)),
  )

  // A card only counts its own option where the group is not drawn below as well.
  const models = new Map([...stood].filter(([, found]) => !loose.includes(found.choice)))
  return { models, loose }
}

/**
 * Weapons a unit carries with no choice, in the rows and under the Ranged and Melee headings a card with choices uses, so
 * every unit reads alike whether it has options or not; compact, each row is tagged and its profiles folded instead.
 */
function CarriedWeapons({
  weapons,
  abilities,
  rules,
}: {
  weapons: WeaponProfileData[]
  abilities: Datasheet['abilities']
  rules: Datasheet['keywordRules']
}) {
  const compact = useCompactLoadout()
  const rows = uniqueBy(
    weaponProfileGroups(weapons).map((profiles) => {
      const name = weaponProfileGroupName(profiles)
      return { name, count: profiles[0]!.count ?? 1, band: bandOf(name, weapons) }
    }),
    (row) => wargearKey(row.name),
  )
  return (
    <ul className="space-y-3">
      {BANDS.flatMap((band) => {
        const inBand = rows.filter((row) => row.band === band)
        if (!inBand.length) return []
        return [
          ...(compact
            ? []
            : [
                <li key={band} className="eyebrow text-faint">
                  {band}
                </li>,
              ]),
          ...inBand.map((row) => (
            <WargearRow
              key={row.name}
              name={row.name}
              count={row.count}
              weapons={weapons}
              abilities={abilities}
              rules={rules}
              highlightSelection={false}
            />
          )),
        ]
      })}
    </ul>
  )
}

function MeleeByModel({
  groups,
  rules,
  mark,
}: {
  groups: ReturnType<typeof viewedWeapons>['melee']
  rules: Datasheet['keywordRules']
  mark?: WeaponMark
}) {
  const [whole] = groups
  if (!whole?.weapons.length) return null
  const choose = (count: number) => (
    <span className="font-rules text-xs font-normal normal-case text-info">{count > 1 ? 'Choose one each' : 'Choose one'}</span>
  )
  const byModel = groups.some((group) => group.name)
  if (!byModel && !whole.choose) return <WeaponSummary title="Melee" label weapons={whole.weapons} rules={rules} mark={mark} />
  return (
    <section>
      <p className="eyebrow flex items-baseline justify-between gap-2 text-faint">
        <span>Melee</span>
        {byModel ? <span className="font-rules text-xs font-normal normal-case text-faint">One per model</span> : choose(whole.count)}
      </p>
      <div className="mt-2 space-y-3">
        {groups.map((group) => {
          const states = weaponProfileGroups(group.weapons).map((profiles) => mark?.(profiles))
          const fallen = states.every((state) => state?.fallen)
          return (
            <div key={group.key} data-sought={states.some((state) => state?.sought) || undefined} className="scroll-mt-2.5">
              {group.name ? (
                <p className={`eyebrow mb-1.5 flex items-baseline justify-between gap-2 text-bone ${fallen ? 'opacity-50' : ''}`}>
                  <span className={`min-w-0 ${fallen ? 'line-through' : ''}`}>
                    {group.name}
                    {group.choose ? <span className="ml-2">{choose(group.count)}</span> : null}
                  </span>
                  <span className="readout normal-case text-dim">{group.count}</span>
                </p>
              ) : null}
              <div className="border-t border-edge">
                <WeaponProfiles weapons={group.weapons} rules={rules} mark={mark} />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
