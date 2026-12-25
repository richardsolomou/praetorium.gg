import type { ReactNode } from 'react'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { Datasheet } from '../../../contracts/catalogue'
import { datasheetProfilesByKind } from '../../../core/datasheetStructure'
import { distinctUnitLines, UnitLines, WeaponSummary } from '../../components/DatasheetProfiles'
import { DatasheetSaves } from '../../components/InvulnerableSaves'
import { DatasheetUnit, datasheetUnit } from '../../components/UnitFromVsData'
import { primaryUnitProfile } from '../../datasheet'
import { DatasheetPanel } from './builder/DatasheetPanel'
import type { DetachmentRule } from './builder/useDetachmentRules'
import { type StandingWargear, standingMark } from './builder/LoadoutControls'

/**
 * A Combat Patrol unit's datasheet, laid out as `Loadout` lays out any other unit a player only reads: its stat lines and
 * saves, what it carries, then its abilities and keywords. The patrol brings the sheet, so nothing here is asked for.
 */
export function PatrolDatasheet({
  catalogueId,
  sheet,
  models,
  standing,
  detachmentRules,
  embedded = false,
}: {
  catalogueId: string
  sheet: Datasheet
  /** Its kinds of model with what each carries, under the weapons. */
  models?: ReactNode
  /** What a battle knows of its models still standing. */
  standing?: StandingWargear
  /** Its patrol's Detachment rules, listed as any other list's are on its units. */
  detachmentRules?: readonly DetachmentRule[]
  /** Drawn inside a dialog that scrolls on its own. */
  embedded?: boolean
}) {
  const { ranged, melee } = datasheetProfilesByKind(sheet)
  const profile = primaryUnitProfile(sheet)
  const mark = standing && standingMark(standing)
  const unitKey = datasheetUnit(catalogueId, sheet.id)
  const content = (
    <div className="w-full min-w-0 space-y-4">
      <div className="space-y-1.5">
        {profile ? <UnitLines profile={profile} lines={distinctUnitLines(sheet)} keywordRules={sheet.keywordRules} /> : null}
        <DatasheetSaves sheet={sheet} look="panel" />
      </div>
      <div>
        <h2 className="rubric mb-3">Loadout</h2>
        <div className="space-y-4">
          {ranged.length ? <WeaponSummary title="Ranged" label weapons={ranged} rules={sheet.keywordRules} mark={mark} /> : null}
          {melee.length ? <WeaponSummary title="Melee" label weapons={melee} rules={sheet.keywordRules} mark={mark} /> : null}
          {models}
        </div>
      </div>
      <DatasheetPanel
        catalogueId={catalogueId}
        entryId={sheet.id}
        detachmentIds={NONE}
        picks={NONE}
        pickIndex={null}
        embedded
        providedSheet={sheet}
        detachmentRules={detachmentRules}
      />
    </div>
  )
  return (
    <DatasheetUnit.Provider value={unitKey}>
      {embedded ? (
        <div className="min-w-0 p-(--gutter) [--gutter:--spacing(2.5)]">{content}</div>
      ) : (
        <ScrollArea className="min-h-0 min-w-0 max-w-full flex-1 overflow-hidden [&_[data-slot=scroll-area-viewport]]:touch-pan-y [&_[data-slot=scroll-area-viewport]]:touch-pinch-zoom [&_[data-slot=scroll-area-viewport]]:!overflow-x-hidden [&_[data-slot=scroll-area-viewport]]:overscroll-x-none [&_[data-slot=scroll-area-viewport]]:p-(--gutter) [--gutter:--spacing(2.5)]">
          {content}
        </ScrollArea>
      )}
    </DatasheetUnit.Provider>
  )
}

const NONE: never[] = []
