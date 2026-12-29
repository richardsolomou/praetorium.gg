import { useQuery } from '@tanstack/react-query'
import { Label } from '@/components/ui/label'
import { battleSizeOptionLabel, GAME_SIZES, isKotcLimit } from '../../../../core/battle'
import { Choice } from '../../../components/Choice'
import { SearchableSelect, type SearchableGroup, ungrouped } from '../../../components/SearchableSelect'
import { battleGroupsQuery } from '../../../queries'
import { patrolPlayable } from './patrol'
import type { BattleSetup } from './useBattleSetup'

/** King of the Colosseum is a duel, so a team battle isn't offered it. */
const sizeOptions = (teamBattle: boolean): SearchableGroup[] =>
  ungrouped(
    GAME_SIZES.filter((size) => !teamBattle || !isKotcLimit(size.limit)).map((size) => ({
      label: battleSizeOptionLabel(size),
      value: String(size.limit),
    })),
  )

export function BattleSizeSelect({
  id,
  limit,
  onChange,
  teamBattle = false,
  labelClassName,
  className,
}: {
  id: string
  limit: number | null
  onChange: (limit: number) => void
  teamBattle?: boolean
  labelClassName: string
  className: string
}) {
  return (
    <div>
      <Label htmlFor={id} className={labelClassName}>
        Battle size
      </Label>
      <SearchableSelect
        id={id}
        ariaLabel="Battle size"
        groups={sizeOptions(teamBattle)}
        value={limit === null ? '' : String(limit)}
        onValueChange={(value) => onChange(Number(value))}
        placeholder="Choose a battle size"
        searchPlaceholder="Search sizes…"
        className={className}
      />
    </div>
  )
}

const NO_PACK = 'none'

export function PackChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { view, references } = setup
  // A league's game keeps its group for good, so there is nothing to change first.
  const { data: groups } = useQuery(battleGroupsQuery(view.token))
  // A Detachment pack, as Combat Patrol, is a duel's alone; one already chosen stays listed so the table
  // can see it and choose another.
  const packs = [
    ...(references?.packs ?? []),
    ...(references?.detachmentPacks ?? []).filter((pack) => patrolPlayable(view.settings) || pack.id === view.settings.missionPackId),
  ]
  // Without the packs only None would show, one press from scoring a guided battle by hand.
  if (setup.loadingReferences) return <p className="text-sm text-dim">Loading the mission packs…</p>
  return (
    <>
      <Choice
        label="Mission pack"
        value={view.settings.missionPackId ?? NO_PACK}
        columns={1}
        disabled={setup.busy}
        options={[
          ...packs.map((pack) => ({
            value: pack.id,
            name: pack.name,
            detail: 'Deals your mission cards, asks what you scored and keeps your CP.',
          })),
          // An event's battle plays its event's pack, and a group's table counts battles with missions alone.
          ...(view.sealedEventToken || view.groupId
            ? []
            : [{ value: NO_PACK, name: 'None', detail: 'You score by hand: enter VP and CP from your own cards.' }]),
        ]}
        onChange={(value) => {
          const missionPackId = value === NO_PACK ? null : value
          if (missionPackId !== view.settings.missionPackId)
            setup.configure({
              missionPackId,
              twistId: null,
              twistPrimaryId: null,
              ...(missionPackId === null ? { terrainLayoutId: null } : {}),
            })
          onChosen()
        }}
      />
      {view.groupId && !view.sealedEventToken && !view.referee && groups?.locked === false ? (
        <p className="text-xs text-dim">To score by hand instead, first set Group to No group.</p>
      ) : null}
    </>
  )
}

const FROM_ARMIES = 'armies'

export function SizeChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { settings } = setup.view
  const inPlay = !setup.settingUp
  return (
    <>
      <Choice
        label="Battle size"
        value={settings.sizeFromRosters ? FROM_ARMIES : String(settings.limit)}
        columns={1}
        disabled={setup.busy}
        options={[
          ...(inPlay && !settings.sizeFromRosters
            ? []
            : [{ value: FROM_ARMIES, name: 'Set by the armies', detail: 'The bigger side’s lists decide it.' }]),
          ...GAME_SIZES.filter((size) => !settings.teamBattle || !isKotcLimit(size.limit)).map((size) => ({
            value: String(size.limit),
            name: battleSizeOptionLabel(size),
          })),
        ]}
        onChange={(value) => {
          setup.configure({ limit: value === FROM_ARMIES ? null : Number(value) })
          onChosen()
        }}
      />
      {setup.settingUp ? (
        <p className="text-xs text-dim">A list that doesn’t fit the size you name leaves the table, and you choose another.</p>
      ) : null}
    </>
  )
}
