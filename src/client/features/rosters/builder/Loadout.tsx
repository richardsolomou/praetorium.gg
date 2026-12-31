import { useQuery } from '@tanstack/react-query'
import { DatasheetSaves } from '../../../components/InvulnerableSaves'
import { usePostHog } from '@posthog/react'
import { cloneElement, type ReactElement, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react'
import { EditPencil } from './EditPencil'
import { CustomSaves, CustomStatline, customWeaponFigures } from './CustomStats'
import { customWeaponAbilities } from './CustomWeaponAbilities'
import { markedCustomFigures } from '../customUnitEdits'
import { type CustomUnit, isCustomPick } from '../../../../core/customUnits'
import type { Datasheet } from '../../../../contracts/catalogue'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { RosterPick } from '../../../../core/roster'
import { isUnitCompositionChoice, VS_ALLEGIANCE, VS_MODELS } from '../../../../core/unitChoices'
import { primaryUnitProfile, weaponProfileGroupName, weaponProfileGroups } from '../../../datasheet'
import { uniqueBy } from '../../../../core/collections'
import { wargearKey } from '../../../../core/wargearNames'
import { optionsWithSharedLimits } from '../../../../shared/vsDataUnitLines'
import { useCompactLoadout } from './compactLoadout'
import { datasheetLoad, factionQuery, type Fielded, loadoutDatasheetsQuery, type QueryData } from '../../../queries'
import { useSettled } from '../../../useSettled'
import {
  distinctUnitLines,
  UnitLines,
  WeaponControl,
  type WeaponMark,
  WeaponProfiles,
  WeaponSlotLabel,
  WeaponSummary,
} from '../../../components/DatasheetProfiles'
import {
  BANDS,
  bandOf,
  type LoadoutChoice,
  type LoadoutModel,
  type LoadoutUnit,
  type WeaponProfileData,
  lineChoosesMelee,
  profilesCarry,
  viewedWeapons,
  orderedChoices,
  improvedOnCard,
  unmodeledGrantedWeapons,
  weaponTotals,
  type SpreadUpdate,
  wholeSquadTakes,
} from './loadoutModel'
import {
  EitherChoice,
  LoadoutLoading,
  optionAbilities,
  type OptionNote,
  SaidAbilities,
  SpecialChoice,
  SpreadChoice,
  standingMark,
  type StandingWargear,
  WargearRow,
} from './LoadoutControls'
import { ModelCard } from './ModelCard'
import { vsPriceChange, vsTakesSpread, vsTakesSteps, type WargearPress } from './usePicks'
import { ChoiceCard } from './ChoiceCard'
import { drawsCounted } from './loadoutChoices'
import { DatasheetUnit, datasheetUnit, useVsDataUnit } from '../../../components/UnitFromVsData'
import { BattleChoices, type ChoiceBattle, useBattleChoices } from './BattleChoices'
import { detachmentRuleOwners } from './useDetachmentRules'
import type { ReminderControls } from '../ReminderButton'
import { Problem } from '../../../components/Problem'
import { usePickBases, type PickBases } from './BaseSizes'

type Props = {
  catalogueId: string
  /** The list's own book, where `catalogueId` is the pick's, as an allied pick's is. */
  listCatalogueId?: string
  unit: LoadoutUnit | null
  loading?: boolean
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  /** The battle the list is fielded in, whose losses order the in-battle choices of an attached unit they cut apart. */
  choiceBattle?: ChoiceBattle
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
  unavailable?: ReactNode
  reminders?: ReminderControls
  optionNote?: OptionNote
  footer?: ReactNode
  /** With `onChange` the statline and weapons change in place; without, the changed figures are marked. */
  customStats?: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void }
  onBases?: (bases: PickBases | null) => void
  /** Whose in-battle picks the pane offers, as a list or an army in a battle, showing the profiles as each leaves them. */
  battleChoices?: string
  /** What a battle's survivors still carry, so wargear nobody standing holds reads as gone. */
  standing?: StandingWargear
  /** Whether a read loadout says the places its weapons were taken for; a battle's, counting survivors, does not. */
  slotLabels?: boolean
  rosterEditor?: boolean
  /** Whose rules each detachment's are, where the caller knows them better than `catalogueId`'s faction does: a frozen army's. */
  detachmentRuleOwners?: Readonly<Record<string, string>>
  /** Switches the list from Read to Edit; given only while the player reads a list they can edit. */
  onEdit?: () => void
}

/**
 * What takes focus when the loadout's pencil opens Edit: menus, selects, pressable option cards and stepper buttons, but
 * never the rule and profile buttons inside the cards or a menu's hidden input.
 */
const WARGEAR_CONTROL = [
  '[aria-haspopup]',
  '[role=combobox]',
  'select',
  'input',
  '[role=button]',
  '[aria-pressed]',
  '[data-stepper] button',
]
  .map((control) => `${control}:not(:disabled, [tabindex="-1"], [aria-hidden="true"])`)
  .join(', ')

/**
 * Built, a card per kind of model with the unit's own choices below; read, every gun in one list and the melee weapons
 * by model, since each model fights with only one.
 */
const NOTHING_SAID: readonly string[] = []

export function Loadout({
  catalogueId,
  listCatalogueId,
  unit,
  loading = false,
  detachmentIds,
  picks,
  choiceBattle,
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
  onBases,
  optionNote,
  footer,
  customStats,
  battleChoices,
  standing,
  slotLabels = true,
  rosterEditor = false,
  detachmentRuleOwners: givenRuleOwners,
  onEdit,
}: Props) {
  const { wargear, focusWargear } = useWargearFocus(showOptions, controlsDisabled)
  // Only once the player stops changing the list, so a held stepper asks once.
  const detachments = useSettled(detachmentIds)
  const { data: faction } = useQuery({ ...factionQuery(catalogueId), enabled: Boolean(catalogueId) && !givenRuleOwners })
  const ruleOwners = useMemo(() => givenRuleOwners ?? detachmentRuleOwners(catalogueId, faction), [givenRuleOwners, catalogueId, faction])
  const settledPicks = useSettled(picks)

  // One that only had a count changed keeps what it was showing, so the profiles do not blink, while a swapped unit keeps nothing.
  const forSameUnit = (previousQuery?: { queryKey: readonly unknown[] }) => previousQuery?.queryKey[2] === unit?.entryId
  // A unit only VS Data defines is asked for too: the server reads its views from its VS build alone (`vsOnlyLoadout`),
  // and `unavailable` stands in only where that read has none.
  const request = loadoutDatasheetsQuery(
    catalogueId,
    unit?.entryId ?? '',
    detachments,
    settledPicks,
    pickIndex,
    persistedRoster,
    fielded,
    listCatalogueId,
  )
  const {
    data: sheets,
    dataUpdatedAt,
    isError,
    isPending,
    isPlaceholderData,
  } = useQuery({
    ...request,
    enabled: request.enabled && (pickIndex === null || settledPicks[pickIndex]?.entryId === unit?.entryId),
    placeholderData: (previous, previousQuery) => (forSameUnit(previousQuery) ? previous : undefined),
  })
  // The steppers read the figures the datasheet prints, which the unit's own changes replace, from the pick without them.
  const readsCustom = Boolean(customStats)
  const printedPicks = useMemo(
    () => (readsCustom && pickIndex !== null ? withoutCustomStats(settledPicks, pickIndex) : settledPicks),
    [readsCustom, pickIndex, settledPicks],
  )
  // Read from the picks even for a saved list another player reads: the saved read is the customised one, by the list's key.
  const printedRequest = loadoutDatasheetsQuery(
    catalogueId,
    unit?.entryId ?? '',
    detachments,
    printedPicks,
    pickIndex,
    undefined,
    fielded,
    listCatalogueId,
  )
  const { data: printedSheets } = useQuery({
    ...printedRequest,
    enabled: printedRequest.enabled && Boolean(customStats) && pickIndex !== null && settledPicks[pickIndex]?.entryId === unit?.entryId,
    placeholderData: (previous, previousQuery) => (forSameUnit(previousQuery) ? previous : undefined),
  })
  useRenderTiming(sheets, dataUpdatedAt, picks.length, editable)
  const { sheet: battleSheet, ...battle } = useBattleChoices({
    scope: battleChoices,
    // The simulator reads a unit's choices from its list's Detachments and rules, so it asks with the list's book rather
    // than an allied unit's own (`catalogueId`).
    catalogueId: listCatalogueId ?? catalogueId,
    entryId: unit?.entryId,
    detachmentIds: detachments,
    picks: settledPicks,
    battle: choiceBattle,
    pickIndex,
    fielded,
  })
  // The figures a customisation changes are marked as modified from the printed ones, in and out of customise mode.
  const customisation = customStats?.custom
  const markedCustom = useCallback(
    <S extends Pick<Datasheet, 'profiles'>>(read: S | null | undefined, printed: Pick<Datasheet, 'profiles'> | null | undefined) =>
      read && printed && customisation ? markedCustomFigures(read, printed, customisation) : read,
    [customisation],
  )
  const sheet = useMemo(
    () => markedCustom(battleSheet(sheets?.selected), printedSheets?.selected),
    [battleSheet, markedCustom, printedSheets?.selected, sheets?.selected],
  )
  const vsUnit = useVsDataUnit(catalogueId, unit?.entryId ?? '', Boolean(unit?.entryId))
  // A wargear row shows one option, so it says each limit the option shares in full rather than pointing to the unit's list.
  const unitOptions = useMemo(() => (vsUnit ? optionsWithSharedLimits(vsUnit) : undefined), [vsUnit])
  usePickBases(
    onBases,
    unit,
    pickIndex,
    vsUnit?.bases,
    isPlaceholderData ? undefined : sheets,
    Boolean(pickIndex !== null && settledPicks[pickIndex]?.vs),
  )
  // Priced and modified as this list would have it, so an enhancement that adds to a weapon's Attacks is visible before the choice is made.
  const availableSheet = useMemo(
    () => markedCustom(battleSheet(sheets?.available), printedSheets?.available),
    [battleSheet, markedCustom, printedSheets?.available, sheets?.available],
  )
  const onCustomChange = customStats?.onChange
  const customising = customisation && onCustomChange ? { custom: customisation, onChange: onCustomChange } : undefined
  const printedSheet = customising ? printedSheets?.selected : undefined
  const weaponControl = useMemo(() => {
    if (!customisation || !onCustomChange || !printedSheet) return null
    const edit = { custom: customisation, onChange: onCustomChange, printed: printedSheet }
    return { figure: customWeaponFigures(edit), abilities: customWeaponAbilities(edit) }
  }, [customisation, onCustomChange, printedSheet])

  if (loading) return <LoadoutLoading />
  if (!unit) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="max-w-52 text-center text-xs text-faint">Select a unit from the roster to see its loadout.</p>
      </div>
    )
  }
  if (!sheet || !availableSheet) {
    return isError || !isPending ? (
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
  // A card shows the copy an Enhancement improves in its weapon's own row, so only one no card carries is listed apart.
  const onCard = improvedOnCard(unit, weapons, sheet.profiles)
  const apart = (extra: WeaponProfileData[]) =>
    onCard ? extra.filter((weapon) => !onCard.improved.some(({ id }) => id === weapon.id)) : extra
  const extraRanged = apart(unmodeledGrantedWeapons(equippedRanged, unit.models, unit.choices))
  const extraMelee = apart(unmodeledGrantedWeapons(equippedMelee, unit.models, unit.choices))
  const profile = primaryUnitProfile(sheet, sheets?.carriers)
  const lines = distinctUnitLines(sheet)

  const read = showOptions ? null : viewedWeapons(unit, weapons, sheet.profiles, { slotLabels })
  const viewed = read && standing?.half ? viewedHalf(read, standing.half) : read
  const mark = standing && standingMark(standing)
  const { models, loose } = divide(unit)
  const cards = controlsOnly ? unit.models.filter((model) => model.rows.length || models.has(model)) : unit.models
  const pick = pickIndex === null ? undefined : picks[pickIndex]
  const saved = pick?.vs && unit && 'vs' in unit ? { ...pick.vs.options, [VS_MODELS]: pick.vs.models } : pick?.spreads
  // Read-only views list the unit's weapons by type, so only choices that are not wargear stay below them.
  const visibleLoose = showOptions
    ? loose
    : loose.filter((choice) => choice.kind && choice.options.some((option) => option.count || choice.chosen === option.id))
  // Wargear the unit answers as a whole belongs with the loadout, while Enhancements, upgrades and an allegiance each
  // have their own section.
  const ordered = orderedChoices(visibleLoose, weapons)
  const wargearLoose = ordered.filter((choice) => !choice.kind && choice.key !== VS_ALLEGIANCE)
  const specialLoose = ordered.filter((choice) => choice.kind)
  const fixed = fixedEnhancements(unit)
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
  // The saves of the lines the pane shows, wargear's and what the customisation sets among them.
  const savesSheet = profile
    ? { id: unit.entryId, profiles: lines.length > 1 ? lines : [profile], bearerSaves: sheet.bearerSaves, customSaves: sheet.customSaves }
    : null
  const unitKey = datasheetUnit(catalogueId, unit.entryId)

  return (
    <DatasheetUnit.Provider value={unitKey}>
      <div className={`flex min-w-0 flex-col ${embedded ? '' : 'h-full'}`}>
        <Container
          className={
            embedded
              ? 'min-w-0 p-(--gutter) [--gutter:--spacing(2.5)]'
              : 'min-h-0 min-w-0 max-w-full flex-1 overflow-hidden [&_[data-slot=scroll-area-viewport]]:touch-pan-y [&_[data-slot=scroll-area-viewport]]:touch-pinch-zoom [&_[data-slot=scroll-area-viewport]]:!overflow-x-hidden [&_[data-slot=scroll-area-viewport]]:overscroll-x-none [&_[data-slot=scroll-area-viewport]]:p-(--gutter) [--gutter:--spacing(2.5)]'
          }
        >
          <div className="w-full min-w-0 space-y-4">
            <WeaponControl.Provider value={weaponControl}>
              {controlsOnly ? null : (
                <div className="space-y-1.5">
                  {customising && printedSheet && profile ? (
                    <CustomStatline
                      sheet={sheet}
                      printed={printedSheet}
                      available={printedSheets?.available ?? undefined}
                      {...customising}
                    />
                  ) : profile ? (
                    <div>
                      <UnitLines profile={profile} lines={lines} keywordRules={rules} />
                      <DatasheetSaves sheet={{ ...sheet, id: unit.entryId }} underStrip={lines.length === 1} />
                    </div>
                  ) : null}
                  {customising && printedSheet && savesSheet ? (
                    <CustomSaves sheet={savesSheet} lines={sheet} printed={printedSheet} {...customising} />
                  ) : null}
                  <BattleChoices
                    choices={battle.choices}
                    chosen={battle.chosen}
                    onChoose={battle.choose}
                    locked={battle.locked}
                    refused={battle.refused}
                    unitPicks={battle.unitPicks}
                    {...(battle.openUnitPick ? { onUnitPress: battle.pressUnit, onOpenUnitPick: battle.openUnitPick } : {})}
                    rules={rules}
                    owners={{ abilities, detachments: ruleOwners, catalogueId }}
                  />
                </div>
              )}
              {viewed ? (
                <div>
                  <h2 className="rubric mb-3 flex items-center gap-1.5">
                    Loadout
                    {onEdit && unit.choices.some((choice) => !choice.kind && choice.key !== VS_ALLEGIANCE) ? (
                      <EditPencil
                        label={`Choose ${unit.name} wargear`}
                        tooltip="Choose wargear in Edit"
                        onClick={() => {
                          focusWargear()
                          onEdit()
                        }}
                      />
                    ) : null}
                  </h2>
                  <WeaponSlotLabel.Provider value={viewed.slotOf}>
                    <div className="space-y-4">
                      {viewed.ranged.length ? (
                        <WeaponSummary title="Ranged" label weapons={viewed.ranged} rules={rules} mark={mark} />
                      ) : null}
                      <MeleeByModel groups={viewed.melee} rules={rules} mark={mark} />
                    </div>
                  </WeaponSlotLabel.Provider>
                </div>
              ) : hasLoadout ? (
                <div ref={wargear} data-onboarding="roster-loadout">
                  <h2 className="rubric mb-3">Loadout</h2>
                  <div className="space-y-6">
                    {unit.models.length ? (
                      <div className="space-y-6">
                        {cards.map((model, at) => {
                          const card = {
                            model,
                            choices: unit.choices,
                            onChoose,
                            onSpread,
                            takesSpread: pick
                              ? (updates: Parameters<typeof vsTakesSpread>[2]) => vsTakesSpread(pick, unit, updates)
                              : undefined,
                            priceChange: pick
                              ? (presses: readonly WargearPress[], after?: readonly WargearPress[]) =>
                                  vsPriceChange(pick, unit, presses, after)
                              : undefined,
                            editable,
                            controlsDisabled,
                            optionNote,
                            improved: onCard?.model === model ? onCard.improved : undefined,
                            weapons,
                            abilities,
                            rules,
                          }
                          // A datasheet can name two kinds of model the same, so what tells the cards apart is the models they hold.
                          const key = model.members.map((member) => member.id).join('/')
                          // A catalogue pick keeps the card that counts each row, where a VS Data pick's cards read as its choices.
                          const drawn =
                            editable && showOptions && !models.get(model) && drawsCounted(model, unit.choices) ? (
                              <ChoiceCard
                                {...card}
                                named={cards.length > 1}
                                takesSteps={pick ? (steps) => vsTakesSteps(pick, unit, steps) : undefined}
                                rosterEditor={rosterEditor}
                              />
                            ) : (
                              <ModelCard
                                {...card}
                                models={unit.models}
                                unitOptions={unitOptions}
                                unitModels={unit.size.models}
                                stands={models.get(model) ?? null}
                                showOptions={showOptions}
                                saved={saved}
                                standing={standing}
                              />
                            )
                          // While editing, every card shows all it can take, so a rule an earlier one spells out is above it.
                          const said =
                            editable && showOptions
                              ? cards
                                  .slice(0, at)
                                  .flatMap((earlier) =>
                                    earlier.rows.flatMap((row) => optionAbilities(row, abilities).map((ability) => ability.id)),
                                  )
                              : NOTHING_SAID
                          return (
                            <SaidAbilities.Provider key={key} value={said}>
                              {drawn}
                            </SaidAbilities.Provider>
                          )
                        })}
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
                <section data-onboarding="roster-enhancements">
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
            </WeaponControl.Provider>
            {sheet && reference ? cloneElement(reference, { providedSheet: sheet }) : null}
            {footer}
          </div>
        </Container>
      </div>
    </DatasheetUnit.Provider>
  )
}

/**
 * The first wargear choice Edit draws in the pencil's place takes the focus, once the choices of a unit still being
 * priced are enabled; back in Read, it is dropped.
 */
function useWargearFocus(showOptions: boolean, disabled: boolean) {
  const wargear = useRef<HTMLDivElement>(null)
  const wanted = useRef(false)
  useEffect(() => {
    if (!showOptions) wanted.current = false
    if (!wanted.current || disabled) return
    // A menu passes its enabled state to its trigger a render after the loadout's, so the focus looks a frame later.
    const frame = requestAnimationFrame(() => {
      wanted.current = false
      wargear.current?.querySelector<HTMLElement>(WARGEAR_CONTROL)?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [showOptions, disabled])
  return {
    wargear,
    focusWargear: () => {
      wanted.current = true
    },
  }
}

function useRenderTiming(
  sheets: QueryData<typeof loadoutDatasheetsQuery> | undefined,
  updatedAt: number,
  unitCount: number,
  editable: boolean,
) {
  const posthog = usePostHog()
  const capturedAt = useRef(0)
  useEffect(() => {
    const measured = sheets && datasheetLoad(sheets)
    if (!sheets || !measured || updatedAt <= capturedAt.current) return
    capturedAt.current = updatedAt
    const frame = requestAnimationFrame(() => {
      posthog.capture('roster_datasheet_rendered', {
        unit_count: unitCount,
        request_duration_ms: Math.round(measured.request),
        render_duration_ms: Math.round(performance.now() - measured.resolvedAt),
        editable,
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [updatedAt, editable, unitCount, posthog, sheets])
}

/**
 * A half lists its melee weapons together, each with its own count, since the kinds of model are the whole unit's, and
 * asks for a choice only where a model of its own has one.
 */
function viewedHalf(read: ReturnType<typeof viewedWeapons>, half: NonNullable<StandingWargear['half']>) {
  const held = <Weapon extends WeaponProfileData>(profiles: readonly Weapon[]) =>
    profiles.filter((weapon) => !half.absent((piece) => profilesCarry([weapon], piece)))
  const melee = held(weaponTotals(read.melee.flatMap((group) => group.weapons)))
  return {
    ...read,
    ranged: held(read.ranged),
    melee: [
      {
        key: 'unit',
        name: '',
        count: half.models,
        weapons: melee,
        slotOf: read.slotOf,
        choose: read.melee.some((group) => group.choose) && (half.lines?.some((line) => lineChoosesMelee(line, melee)) ?? true),
      },
    ],
  }
}

/** An Enhancement the unit carries without choosing it reads as a chosen one, with nothing to change. */
const fixedEnhancements = (unit: LoadoutUnit): LoadoutChoice[] =>
  (unit.fixedEnhancements ?? []).map((enhancement) => ({
    key: `fixed-enhancement:${enhancement.id}`,
    name: 'Enhancement',
    kind: 'enhancement',
    chosen: enhancement.id,
    optional: false,
    carried: true,
    room: 1,
    uniform: false,
    owner: null,
    options: [{ ...enhancement, count: 1, min: 1, max: 1 }],
  }))

type Stood = { choice: LoadoutUnit['choices'][number]; option: LoadoutUnit['choices'][number]['options'][number] }

/**
 * A choice a model carries is drawn inside that model's card, and a group whose every option is a card of its own is
 * answered by those cards rather than asked again below.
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

/** Uses the rows and headings of a card with choices, so every unit reads alike whether it has options or not. */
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
              <div className="phone-bleed border-t border-edge">
                {/* A kind of model says only the places its own weapons were taken for. */}
                <WeaponSlotLabel.Provider value={group.slotOf}>
                  <WeaponProfiles weapons={group.weapons} rules={rules} mark={mark} />
                </WeaponSlotLabel.Provider>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Keeps its points and abilities, for the steppers' printed figures. */
function withoutCustomStats(picks: readonly RosterPick[], index: number): readonly RosterPick[] {
  const custom = picks[index]?.custom
  if (!custom?.units && !custom?.weapons) return picks
  const { units: _units, weapons: _weapons, ...rest } = custom
  // As the pick reads with no customisation left (`pricedCustom`), so the request stays the one it was before any change.
  return picks.map((pick, at) => {
    if (at !== index) return pick
    const { custom: _custom, ...printed } = pick
    return isCustomPick({ custom: rest }) ? { ...printed, custom: rest } : printed
  })
}
