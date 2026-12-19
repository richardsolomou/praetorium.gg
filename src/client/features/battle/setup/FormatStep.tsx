import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { battleSizeOptionLabel, GAME_SIZES, isKotcLimit } from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { Choice } from '../../../components/Choice'
import { ClockLimitChoice, clockLimitLabel } from '../../../components/ClockLimitChoice'
import { SearchableSelect, type SearchableGroup } from '../../../components/SearchableSelect'
import { gameReferencesQuery } from '../../../queries'
import type { SendCommand } from '../useCommand'
import { BATTLE_SIZE_CONTROL, CHOOSABLE, CHOSEN } from './chrome'
import { GroupChoice } from './GroupChoice'
import type { Configure } from './sections'
import { patrolPlayable } from './patrol'

/** Every matched-play size, named and priced, for the one control that asks for it; King of the Colosseum is a duel. */
const sizeOptions = (teamBattle: boolean): SearchableGroup[] => [
  {
    label: '',
    items: GAME_SIZES.filter((size) => !teamBattle || !isKotcLimit(size.limit)).map((size) => ({
      label: battleSizeOptionLabel(size),
      value: String(size.limit),
    })),
  },
]

/** The one control that asks for a battle size, for the table's and for a faction-only army's where the table sets none. */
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

/** How the battle is tracked, its size, mission pack, chess clock and group, which the whole table shares. */
export function FormatStep({
  view,
  send,
  configure,
  busy,
  sizeFixed,
}: {
  view: BattleView
  send: SendCommand
  configure: Configure
  busy: boolean
  /** Set by a sealed event or by the rosters, so the size has no control. */
  sizeFixed: boolean
}) {
  const { data: references } = useQuery(gameReferencesQuery())
  const manual = view.settings.manual === true
  const team = view.settings.teamBattle
  // A pack whose sides pick their primaries by Detachment, as Combat Patrol, is a duel's alone; one already chosen stays
  // listed so the table can see it and choose another.
  const packs = [
    ...(references?.packs ?? []),
    ...(references?.detachmentPacks ?? []).filter((pack) => patrolPlayable(view.settings) || pack.id === view.settings.missionPackId),
  ]
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {view.sealedEventToken ? null : (
        <div className="sm:col-span-2">
          <Choice
            label="How you track it"
            value={manual ? 'manual' : 'guided'}
            options={[
              {
                value: 'guided',
                name: 'Guided',
                count: 'Recommended',
                detail:
                  'Draws your mission cards, asks what you scored each turn and keeps your CP. The result, replay and stats go in your record.',
              },
              {
                value: 'manual',
                name: 'Manual',
                detail: 'A scoreboard. You enter scores and CP from your own cards, with no prompts or caps.',
              },
            ]}
            columns={2}
            disabled={busy}
            onChange={(tracking) => {
              if ((tracking === 'manual') !== manual)
                configure(
                  tracking === 'manual'
                    ? { manual: true, missionPackId: null, twistId: null, terrainLayoutId: null }
                    : { manual: false, missionPackId: references?.packs[0]?.id ?? null },
                )
            }}
          />
        </div>
      )}
      {sizeFixed ? null : (
        <BattleSizeSelect
          id={BATTLE_SIZE_CONTROL}
          limit={view.settings.limit}
          teamBattle={team}
          onChange={(limit) => configure({ limit })}
          labelClassName="text-sm font-medium text-dim"
          className="mt-1 h-11"
        />
      )}
      {packs.length > 1 && !manual ? (
        <fieldset>
          <legend className="text-sm font-medium text-dim">Mission pack</legend>
          <div className="mt-1 grid gap-2">
            {packs.map((pack) => (
              <Button
                key={pack.id}
                variant="outline"
                aria-pressed={view.settings.missionPackId === pack.id}
                className={`h-auto min-h-11 justify-start px-3 py-2 text-left text-sm font-medium ${
                  view.settings.missionPackId === pack.id ? CHOSEN : CHOOSABLE
                }`}
                onClick={() => configure({ missionPackId: pack.id, twistId: null })}
              >
                {pack.name}
              </Button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="sm:col-span-2">
        {view.clockFixed && view.settings.clockLimitMinutes ? (
          <div data-clock-fixed>
            <p className="text-sm font-medium text-dim">Chess clock</p>
            <p className="mt-1 font-semibold text-bone">{clockLimitLabel(view.settings.clockLimitMinutes)}</p>
            <p className="text-sm text-dim">The organizer set this chess clock.</p>
          </div>
        ) : (
          <ClockLimitChoice
            value={view.settings.clockLimitMinutes ?? null}
            none={{ name: 'No limit', detail: 'Times each turn' }}
            disabled={busy}
            onChange={(clockLimitMinutes) => configure({ clockLimitMinutes })}
          />
        )}
      </div>
      {/* A refereed game keeps the group it was set up for. */}
      {view.sealedEventToken || manual || view.referee ? null : (
        <GroupChoice view={view} send={send} disabled={busy} className="sm:col-span-2" />
      )}
    </div>
  )
}
