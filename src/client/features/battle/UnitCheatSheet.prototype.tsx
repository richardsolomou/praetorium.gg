/**
 * PROTOTYPE, throwaway (branch prototype/unit-cheat-sheet): two variants of a per-phase unit cheat sheet on the battle
 * page, switched with `?variant=A|B` and the dev-only floating bar.
 *
 * A "Units tab": a Stratagems N / Units N toggle heads the stratagems, in the panel and in the phone's CP sheet. Units
 *   lists the units with something for the current phase and turn: each ability's name, its VS Data summary, and its
 *   compiled effect as a tinted badge (green offensive, amber defensive).
 * B "Section under Stratagems": no toggle. Stratagems, then "Your units this phase" / "Their units this phase", a row
 *   per unit with its abilities as chips showing the effect line, or the name where there is none; a chip opens the summary.
 * Both end on a collapsed "Always on · N" row.
 *
 * Both read real data (`unitCheatSheet.prototype.ts`).
 */
import { useQueries } from '@tanstack/react-query'
import { ChevronDown, Shield as ShieldIcon, Swords } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { KEYWORD_TAG_CLASS } from '../../components/Keyword'
import { RuleText } from '../../components/RuleText'
import { blocksText } from '../../components/RuleSummaryText'
import { DatasheetUnit, datasheetUnit, useSourcedRuleSummaries, useVsDataSummaries } from '../../components/UnitFromVsData'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army, Side } from '../../sides'
import type { BattleView } from '../../../core/battleView'
import type { Phase } from '../../../core/battlePhases'
import { isNewOrders } from '../../../core/battle'
import { phaseName } from '../../../core/reminders'
import { storedBattleToken } from '../../../contracts/battles'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { ArmyLoadout } from './ArmyLoadout'
import { CARD_NAME, CARD_NAME_LINK, tint } from './battleTints'
import { stratagemVisibleNow } from './stratagemVisibility'
import { survivingUnits } from './threats'
import { type CheatAbility, type CheatUnit, cheatSheet, mergeSame, nowAndAlways, type Projection, tagCounts } from './unitCheatSheet.prototype'

export const CHEAT_VARIANTS = [
  { key: 'A', name: 'Units tab' },
  { key: 'B', name: 'Section under Stratagems' },
] as const
export type CheatVariant = (typeof CHEAT_VARIANTS)[number]['key']

type ArmyCheat = { army: Army; catalogueId: string; units: CheatUnit[]; loading: boolean }

/** Each army of a side with its surviving units' abilities, read as `ArmyThreats` reads the army. */
export function useSideCheat(side: Side, token: string): ArmyCheat[] {
  const stored = storedBattleToken(token)
  const reads = side.armies.map((army) => {
    const built = army.roster?.built
    const { rows, request } = survivingUnits(army.units, built?.picks)
    return { army, built, rows, request }
  })
  const answers = useQueries({
    queries: reads.map(({ army, built, request }) => ({
      ...combatantDatasheetsQuery({
        catalogueId: built?.catalogueId ?? '',
        detachmentIds: built?.detachmentIds ?? [],
        ...request,
        fielded: true,
        fieldedAt: army.roster?.fieldedAt,
        ...(stored && army.rosterSeq ? { battle: { token: stored, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
      }),
      enabled: request.pickIndices.length > 0,
    })),
  })
  return reads.map(({ army, built, rows }, at) => {
    const answer = answers[at]
    const catalogueId = built?.catalogueId ?? ''
    const units = cheatSheet(rows, (answer?.data ?? []) as Projection[], (sheet, pickIndex) =>
      datasheetUnit((pickIndex === null ? undefined : built?.picks?.[pickIndex]?.catalogueId) ?? catalogueId, sheet.id),
    )
    if (answer?.data && typeof window !== 'undefined')
      // For the report: how many abilities a phase was found for.
      (window as unknown as Record<string, unknown>)[`cheat:${army.playerName}`] = { counts: tagCounts(units), units }
    return { army, catalogueId, units, loading: Boolean(answer?.isPending && rows.length) }
  })
}

const ownTurnOf = (side: Side) => side.isActive

/** The units with something now, and those with abilities no phase was found for, over every army of the side. */
function sideLists(cheats: ArmyCheat[], phase: Phase, ownTurn: boolean) {
  const lists = cheats.map((cheat) => ({ cheat, ...nowAndAlways(cheat.units, phase, ownTurn) }))
  const sum = (key: 'now' | 'always') => lists.reduce((total, list) => total + list[key].length, 0)
  const abilities = (key: 'now' | 'always') =>
    lists.reduce((total, list) => total + list[key].reduce((count, unit) => count + unit.abilities.length, 0), 0)
  return { lists, units: sum('now'), alwaysAbilities: abilities('always') }
}

/** The VS Data summary of an ability, as plain text. */
function SummaryText({ ability, catalogueId, clamp = 'line-clamp-2' }: { ability: CheatAbility; catalogueId: string; clamp?: string }) {
  const { owner, name, abilityId, vsDataId } = ability.summary
  const byId = useVsDataSummaries(catalogueId, vsDataId ? [vsDataId] : [])
  const sourced = useSourcedRuleSummaries(vsDataId ? [] : [{ text: '', owner, name, ...(abilityId ? { abilityId } : {}) }])
  const summary = vsDataId ? byId(vsDataId) : sourced[0]
  if (summary === undefined) return <Skeleton className="mt-1 h-3 w-4/5" />
  if (!summary) return <p className="mt-0.5 text-2xs text-faint italic">No summary</p>
  return <p className={cn('mt-0.5 font-rules text-xs text-dim', clamp)}>{blocksText(summary.blocks)}</p>
}

const BADGE = {
  attacker: 'border-achieved/40 bg-achieved/10 text-achieved',
  defender: 'border-discarded/40 bg-discarded/10 text-discarded',
  penalty: 'border-edge bg-raised text-dim',
} as const

/** A compiled effect as a small badge: green where the unit attacks with it, amber where it defends with it, muted where it holds the unit back. */
function EffectBadge({ effect, className }: { effect: CheatAbility['effects'][number]; className?: string }) {
  return (
    <span className={cn('inline-block rounded-sm border px-1.5 text-2xs leading-5 font-medium', BADGE[effect.role], className)}>
      {effect.text}
    </span>
  )
}

/** The unit's datasheet over the battle, as the Units dialog shows it. */
function UnitSheetDialog({ army, unitKey, onClose, side }: { army: Army; unitKey: string | null; onClose: () => void; side: Side }) {
  const unit = army.units.find((candidate) => candidate.key === unitKey)
  return (
    <BattlePromptDialog
      open={Boolean(unit)}
      onOpenChange={(open) => (open ? null : onClose())}
      minimizedLabel={unit?.name ?? 'Datasheet'}
      resumeLabel="Return to datasheet"
    >
      <BattleDialogContent size="lg" fill className={tint(side.index).border}>
        <DialogHeader>
          <DialogTitle>{unit?.name}</DialogTitle>
          <DialogDescription>{army.playerName}</DialogDescription>
        </DialogHeader>
        <DialogBody className="p-0">{unit ? <ArmyLoadout army={army} unit={unit} /> : null}</DialogBody>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

function useSheet(side: Side) {
  const [open, setOpen] = useState<{ army: Army; unitKey: string } | null>(null)
  const dialog = open ? <UnitSheetDialog army={open.army} unitKey={open.unitKey} side={side} onClose={() => setOpen(null)} /> : null
  return { open: (army: Army, unitKey: string) => setOpen({ army, unitKey }), dialog }
}

/** The unit's name, which opens its datasheet; the army's rules have none to open. */
function UnitName({ cheat, unit, open, className }: { cheat: ArmyCheat; unit: CheatUnit; open: (army: Army, key: string) => void; className?: string }) {
  return unit.unitKey ? (
    <button type="button" className={cn('text-left', CARD_NAME, CARD_NAME_LINK, className)} onClick={() => open(cheat.army, unit.unitKey!)}>
      {unit.name}
    </button>
  ) : (
    <span className={cn(CARD_NAME, 'text-dim', className)}>{unit.name}</span>
  )
}

function AlwaysOn({ count, children }: { count: number; children: ReactNode }) {
  if (!count) return null
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={<Button variant="ghost" size="xs" className="ml-3 h-auto min-h-6 gap-1 py-1 text-parchment data-panel-open:[&_svg]:rotate-180" />}
      >
        Always on · <span className="readout">{count}</span>
        <ChevronDown className="transition-transform" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function Loading({ cheats }: { cheats: ArmyCheat[] }) {
  return cheats.some((cheat) => cheat.loading) ? (
    <div className="ml-3 space-y-2">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-3 w-4/5" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  ) : null
}

const nothing = (side: Side, phase: Phase) =>
  `No unit has an ability for ${side.isActive ? 'your' : 'the opponent’s'} ${phaseName(phase)} phase.`

/* ------------------------------------------------------------------------------------------------------------------ */
/* A: a Stratagems N / Units N toggle                                                                                  */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Rows grouped under each unit's name: ability name, effect badges, then its summary, muted. */
function UnitGroups({ cheat, units, side, open }: { cheat: ArmyCheat; units: CheatUnit[]; side: Side; open: (army: Army, key: string) => void }) {
  return (
    <>
      {units.map((unit) => (
        <div key={`${cheat.army.playerId}:${unit.key}`} className="space-y-1">
          <h4 className="flex items-baseline gap-1.5">
            <UnitName cheat={cheat} unit={unit} open={open} />
            {side.armies.length > 1 ? <span className="text-2xs text-faint">{cheat.army.playerName}</span> : null}
          </h4>
          <div className="ml-3 divide-y divide-edge border-y border-edge">
            {unit.abilities.map((ability) => (
              <div key={ability.key} className="px-1 py-1.5">
                <p className="text-sm leading-tight font-medium text-bone">{ability.name}</p>
                {ability.effects.length ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {ability.effects.map((effect) => (
                      <EffectBadge key={effect.text} effect={effect} />
                    ))}
                  </div>
                ) : null}
                <SummaryText ability={ability} catalogueId={cheat.catalogueId} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

/** How many stratagems the side's list shows now, as `Stratagems` counts them. */
const playableNow = (side: Side, phase: Phase) =>
  side.stratagems.filter((stratagem) => !isNewOrders(stratagem) && stratagemVisibleNow(stratagem, phase, side.isActive)).length

/**
 * The toggle that heads the side's stratagems. `heading` is what stands beside it, the CP count and its controls, which
 * the panel draws and the sheet leaves to its header.
 */
export function VariantAToggle({ view, side, stratagems, heading }: { view: BattleView; side: Side; stratagems: ReactNode; heading?: ReactNode }) {
  const cheats = useSideCheat(side, view.token)
  const [tab, setTab] = useState('stratagems')
  const sheet = useSheet(side)
  const { lists, units, alwaysAbilities } = sideLists(cheats, view.phase, ownTurnOf(side))
  return (
    <Tabs value={tab} onValueChange={(next) => setTab(String(next))} className="flex flex-col gap-2" data-unit-cheat="A">
      {heading ? <div className="flex min-h-9 items-center gap-x-2">{heading}</div> : null}
      <div className="flex items-center gap-x-2">
        <TabsList className="grid grid-cols-2">
          <TabsTrigger value="stratagems" className="gap-1.5 px-3">
            Stratagems <span className="readout text-xs text-faint">{playableNow(side, view.phase)}</span>
          </TabsTrigger>
          <TabsTrigger value="units" className="gap-1.5 px-3">
            Units <span className="readout text-xs text-faint">{units}</span>
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="stratagems" keepMounted>
        {stratagems}
      </TabsContent>
      <TabsContent value="units" className="space-y-3">
        <Loading cheats={cheats} />
        {lists.map(({ cheat, now }) => (
          <UnitGroups key={cheat.army.playerId} cheat={cheat} units={now} side={side} open={sheet.open} />
        ))}
        {!units && !cheats.some((cheat) => cheat.loading) ? <p className="ml-3 text-sm text-dim">{nothing(side, view.phase)}</p> : null}
        <AlwaysOn count={alwaysAbilities}>
          {lists.map(({ cheat, always }) => (
            <UnitGroups key={cheat.army.playerId} cheat={cheat} units={always} side={side} open={sheet.open} />
          ))}
        </AlwaysOn>
        {sheet.dialog}
      </TabsContent>
    </Tabs>
  )
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* B: a section under Stratagems, a unit per row with effect chips                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

/** When an ability acts, as a stratagem's dialog says its timing: "Your Shooting phase · Fight phase". */
const windowsLabel = (ability: CheatAbility) =>
  ability.windows.length
    ? ability.windows
        .map(({ phase, turn }) => `${turn === 'your-turn' ? 'Your ' : turn === 'opponent-turn' ? 'Opponent’s ' : ''}${phaseName(phase)} phase`)
        .map((label) => label.replace(/^./, (first) => first.toUpperCase()))
        .join(' · ')
    : 'Always on'

/**
 * Ability chips as the datasheet draws them (`chip`, `KEYWORD_TAG_CLASS`): Field Green where the unit attacks with it,
 * Chart Blue (secondary information) where it shields the unit, the plain Runner chip where it holds the unit back, and
 * Bone where only the ability's name can be shown. Offence and defence also carry an icon, so state never rests on colour.
 */
const CHIP = 'chip min-h-6 justify-start gap-1 py-0.5 text-left leading-tight whitespace-normal hover:text-bone [&_svg]:size-3 [&_svg]:shrink-0'
const CHIP_TONE = {
  attacker: KEYWORD_TAG_CLASS,
  defender: 'border-info/50 bg-info/10 text-info',
  penalty: 'text-dim',
  named: 'text-bone',
} as const
const ROLE_ICON = { attacker: Swords, defender: ShieldIcon } as const

function EffectChip({ role, children, ...props }: { role: keyof typeof CHIP_TONE } & ComponentProps<'span'>) {
  const Icon = role === 'attacker' || role === 'defender' ? ROLE_ICON[role] : null
  return (
    <span {...props} className={cn(CHIP_TONE[role], CHIP, props.className)}>
      {Icon ? <Icon aria-hidden /> : null}
      {children}
    </span>
  )
}

/** The ability's VS Data summary, read as the datasheet reads it (`RuleText` under the unit's `DatasheetUnit`). */
function AbilitySummary({ ability, catalogueId }: { ability: CheatAbility; catalogueId: string }) {
  const { owner, name, abilityId, vsDataId } = ability.summary
  return (
    <DatasheetUnit.Provider value={owner}>
      <RuleText
        text=""
        name={name}
        abilityId={abilityId}
        vsDataId={vsDataId}
        catalogueId={vsDataId ? catalogueId : undefined}
        className="mt-2"
        fallback={<p className="mt-2 text-sm text-dim">No description is available for this ability.</p>}
      />
    </DatasheetUnit.Provider>
  )
}

/** An ability as a chip; pressing it opens its summary, as a stratagem's name opens its card. */
function AbilityChip({ cheat, ability, unit, side }: { cheat: ArmyCheat; ability: CheatAbility; unit: CheatUnit; side: Side }) {
  const role = ability.effects[0]?.role ?? 'named'
  const name = ability.name.replace(/\s*\(Once per [^)]*\)$/i, '')
  return (
    <BattlePromptDialog minimizedLabel={ability.name} resumeLabel="Return to ability">
      <DialogTrigger render={<button type="button" aria-label={`About ${ability.name}`} className="max-w-full" />}>
        <EffectChip role={role}>{ability.effects.length ? ability.effects.map((each) => each.text).join(' · ') : name}</EffectChip>
      </DialogTrigger>
      <BattleDialogContent size="md" className={tint(side.index).border}>
        <DialogHeader>
          <DialogTitle>{ability.name}</DialogTitle>
          <DialogDescription>
            {unit.name} · {windowsLabel(ability)}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {ability.effects.length ? (
            <div className="flex flex-wrap gap-1">
              {ability.effects.map((each) => (
                <EffectChip key={each.text} role={each.role}>
                  {each.text}
                </EffectChip>
              ))}
            </div>
          ) : null}
          <AbilitySummary ability={ability} catalogueId={cheat.catalogueId} />
        </DialogBody>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

/** A unit per hairline row, as the stratagems above: its name opens its datasheet, its chips flow after it. */
function ChipRows({ cheat, units, side, sheet }: { cheat: ArmyCheat; units: CheatUnit[]; side: Side; sheet: ReturnType<typeof useSheet> }) {
  return (
    <div className="ml-3 divide-y divide-edge border-y border-edge">
      {units.map((unit) => (
        <div key={unit.key} className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 px-1 py-1.5">
          <span className="flex min-w-0 items-baseline gap-1">
            <UnitName cheat={cheat} unit={unit} open={sheet.open} />
            {(unit.count ?? 1) > 1 ? <span className="readout text-xs text-faint">×{unit.count}</span> : null}
          </span>
          <span className="flex min-w-0 flex-wrap gap-1">
            {unit.abilities.map((ability) => (
              <AbilityChip key={ability.key} cheat={cheat} ability={ability} unit={unit} side={side} />
            ))}
          </span>
        </div>
      ))}
    </div>
  )
}

export function VariantBSection({ view, side }: { view: BattleView; side: Side }) {
  const cheats = useSideCheat(side, view.token)
  const sheet = useSheet(side)
  const { lists, units, alwaysAbilities } = sideLists(cheats, view.phase, ownTurnOf(side))
  const loading = cheats.some((cheat) => cheat.loading)
  return (
    // A group under the stratagem groups, headed and ruled as they are, so the two read as one list.
    <section data-unit-cheat="B" className="space-y-1.5 pt-1.5">
      <h3 className="flex items-baseline gap-1.5 text-sm font-medium text-dim">
        {side.played && side.isViewer ? 'Your units this phase' : 'Their units this phase'}
        <span className="readout text-xs text-faint">{units}</span>
      </h3>
      <Loading cheats={cheats} />
      {lists.map(({ cheat, now }) => (now.length ? <ChipRows key={cheat.army.playerId} cheat={cheat} units={mergeSame(now)} side={side} sheet={sheet} /> : null))}
      {!units && !loading ? <p className="ml-3 text-xs text-dim">{nothing(side, view.phase)}</p> : null}
      {alwaysAbilities ? (
        <Collapsible>
          {/* Opens as "Show N not playable now" does, with the chevron every disclosure leads with. */}
          <CollapsibleTrigger render={<Button variant="ghost" size="xs" className="ml-3 h-auto min-h-6 gap-1 py-1 text-parchment" />}>
            <DisclosureChevron className="size-3.5 text-parchment" />
            Always on <span className="readout text-faint">{alwaysAbilities}</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-1.5">
            {lists.map(({ cheat, always }) =>
              always.length ? <ChipRows key={cheat.army.playerId} cheat={cheat} units={mergeSame(always)} side={side} sheet={sheet} /> : null,
            )}
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      {sheet.dialog}
    </section>
  )
}
