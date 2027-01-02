import { ChevronRight, QrCode, Smartphone, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DeployStep } from '../../../../core/battleLimits'
import { battleSizeLabel, battleSizeText, battlePointsBudget, battleSizeOptionLabel, battleSizeTitle } from '../../../../core/battleFormat'
import { isPatrolList } from '../../../../core/combatPatrol'
import { isPracticeSeat } from '../../../../core/newBattle'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { clockLimitLabel } from '../../../components/ClockLimitChoice'
import { battleGroupsQuery, deploymentsQuery } from '../../../queries'
import { type Army, formatName, type Side, sideName, sideOf } from '../../../sides'
import { deploymentFor } from '../../../battleSummary'
import { formatList } from '../../../text'
import { GuideHelp } from '../../onboarding/GuideHelp'
import { armySummary } from './ArmySetup'
import { Ring, TickBox } from './chrome'
import { DealMissions } from './DealMissions'
import { awaitsRollOff, deployStepBegun, deployStepText, isDeployStep } from './deploySteps'
import type { SetupItem } from './setupItems'
import type { BattleSetup } from './useBattleSetup'

function Row({
  id,
  side,
  title,
  done,
  next = false,
  settled = false,
  quiet = false,
  expanded = false,
  onTick,
  value,
  detail,
  brings,
  action,
  onPress,
  className,
  children,
}: {
  id: string
  side?: number
  title: string
  done: boolean
  next?: boolean
  settled?: boolean
  /** Names only the part, so the next one alone explains itself. */
  quiet?: boolean
  /** Opens the part in place, its choices under its words. */
  expanded?: boolean
  onTick?: () => void
  value?: ReactNode
  detail?: ReactNode
  brings?: ReactNode
  /** The word at the row's end; without `onPress` the row only reads. */
  action?: string
  onPress?: () => void
  className?: string
  children?: ReactNode
}) {
  const words = settled ? (
    <span className="min-w-0 flex-1 truncate text-sm text-dim">
      <span className="sr-only">Done: </span>
      {title}
      {value ? (
        <>
          {' · '}
          <span className="text-bone">{value}</span>
        </>
      ) : null}
    </span>
  ) : (
    <span className="min-w-0 flex-1">
      <span className="sr-only">{done ? 'Done: ' : 'To do: '}</span>
      {done ? (
        <>
          <span className="block text-xs text-dim">{title}</span>
          <span className="block font-semibold break-words text-bone">{value}</span>
          {detail ? <span className="block text-xs text-dim">{detail}</span> : null}
        </>
      ) : (
        <>
          <span
            className={cn(
              'block text-bone',
              quiet ? 'text-sm' : 'font-semibold',
              quiet && !onPress && !onTick && 'text-dim',
              expanded && 'text-lg',
            )}
          >
            {title}
          </span>
          {brings && !quiet ? <span className="block text-xs text-pretty text-dim">{brings}</span> : null}
        </>
      )}
    </span>
  )
  const body = (
    <>
      {onTick ? null : <Ring done={done} next={next} />}
      {words}
      {onPress && action && !expanded ? (
        next ? (
          <span className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">{action}</span>
        ) : (
          <span className={cn('flex shrink-0 items-center gap-1 text-sm', settled ? 'text-dim' : 'text-info')}>
            <span className={settled ? 'sr-only' : undefined}>{action}</span>
            <ChevronRight className="size-4" aria-hidden />
          </span>
        )
      ) : null}
    </>
  )
  const row = cn(
    'flex w-full min-w-0 items-center gap-3 bleed-px-2 py-2 text-left',
    settled || quiet ? 'min-h-11' : 'min-h-15',
    // Beside a tick of its own, which takes the gutter on its side.
    onTick && 'pl-0',
  )
  return (
    <li
      data-setup-row={id}
      data-row-side={side}
      data-done={done}
      data-next={next || undefined}
      // Contained, or a settled row's single line would set the list's width.
      className={cn('border-b border-edge [contain:inline-size]', next && 'bg-raised', className)}
    >
      <div className="flex items-stretch">
        {onTick ? (
          <button
            type="button"
            aria-pressed={done}
            aria-label={`${title} done`}
            className="flex shrink-0 items-center pr-3 pl-[max(--spacing(2),var(--phone-bleed,0px))]"
            onClick={onTick}
          >
            <TickBox done={done} next={next} />
          </button>
        ) : null}
        {onPress && !expanded ? (
          <button type="button" className={cn(row, 'hover:bg-raised')} onClick={onPress}>
            {body}
          </button>
        ) : (
          <div className={row}>{body}</div>
        )}
      </div>
      {children || (expanded && onPress) ? (
        <div className="flex flex-wrap gap-2 bleed-px-2 pb-3 pl-[calc(max(--spacing(2),var(--phone-bleed,0px))+--spacing(8.5))]">
          {expanded && onPress ? (
            <Button className="h-11 min-w-fit flex-1" onClick={onPress}>
              {action}
            </Button>
          ) : null}
          {children}
        </div>
      ) : null}
    </li>
  )
}

function SettingRow({
  id,
  title,
  value,
  detail,
  action,
  onPress,
}: {
  id: string
  title: string
  value: ReactNode
  detail?: ReactNode
  action?: string
  onPress?: () => void
}) {
  const body = (
    <>
      <span className="shrink-0 text-sm text-dim">{title}</span>
      <span className="min-w-0 flex-1 text-right">
        <span className="block truncate text-sm font-medium text-bone">{value}</span>
        {detail ? <span className="block text-xs text-pretty text-dim">{detail}</span> : null}
      </span>
      {onPress ? (
        <span className="flex shrink-0 items-center text-info">
          <span className="sr-only">{action}</span>
          <ChevronRight className="size-4" aria-hidden />
        </span>
      ) : null}
    </>
  )
  const row = 'flex min-h-11 w-full items-center gap-3 bleed-px-2 py-1.5 text-left'
  return (
    <li data-setup-row={id} data-done className="border-b border-edge">
      {onPress ? (
        <button type="button" className={cn(row, 'hover:bg-raised')} onClick={onPress}>
          {body}
        </button>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  )
}

function armyTitle(setup: BattleSetup, army: Army, side: Side) {
  if (army.isViewer) return 'Your army'
  if (!setup.view.settings.teamBattle && !setup.view.refereeing && setup.table.some((candidate) => candidate.isViewer)) return 'Their army'
  // A seat the table plays is called by the army it brings, so its row names its place instead.
  if (army.automated && army.roster) return side.isViewer ? 'Ally’s army' : 'Opponent’s army'
  return `${army.playerName}’s army`
}

const STEP_TITLES: Record<DeployStep, string> = { reserves: 'Reserves', deploy: 'Deployment', moves: 'Pre-battle moves' }

/** Its side's players and armies are on their own cards on a wide screen, so only a phone's one list holds them. */
const ON_SIDE_CARD = 'lg:hidden'

function itemTitle(setup: BattleSetup, item: SetupItem) {
  const { table, view } = setup
  if (isDeployStep(item.kind)) return STEP_TITLES[item.kind]
  if (item.kind === 'place') {
    if (item.side === (table.find((side) => side.isViewer)?.index ?? 0) && !view.refereeing) return 'Ally'
    return setup.open[item.side!]! > 1 ? 'Opponents' : 'Opponent'
  }
  if (item.kind === 'army') {
    const side = sideOf(table, item.playerId)
    const army = side?.armies.find((candidate) => candidate.playerId === item.playerId)
    return army && side ? armyTitle(setup, army, side) : 'Their army'
  }
  return { missions: 'Missions', battlefield: 'Battlefield', attacker: 'Attacker and defender' }[item.kind]
}

/** Every way to fill an open place, each one press. */
function PlaceChoices({ setup }: { setup: BattleSetup }) {
  const invite = Boolean(setup.draft?.invite)
  const wide = 'h-11 min-w-fit flex-1'
  return (
    <>
      <Button variant={invite ? 'outline' : 'default'} className="h-11 w-full" disabled={setup.busy} onClick={setup.shareNow}>
        <QrCode /> {invite ? 'Show the link' : 'Share a link'}
      </Button>
      <Button variant="outline" className={wide} onClick={() => setup.openDialog('opponent-friend')}>
        <Users /> Friends
      </Button>
      {setup.view.players.length === 1 ? (
        <>
          <Button variant="outline" className={wide} disabled={setup.busy} onClick={setup.trackHere}>
            <Smartphone /> Track here
          </Button>
          <p className="w-full text-xs text-pretty text-dim">
            Track here to record {setup.view.settings.teamBattle ? 'every side' : 'both sides'} yourself. It stays off the leaderboard.
          </p>
        </>
      ) : null}
    </>
  )
}

function ItemRow({
  setup,
  item,
  focused = false,
}: {
  setup: BattleSetup
  item: SetupItem
  /** In the setup list, which holds every part at every width and opens only the next. */
  focused?: boolean
}) {
  const { table, view, draft } = setup
  const { data: deployments } = useQuery(deploymentsQuery())
  const next = setup.next?.id === item.id
  const expanded = focused && next
  const row = {
    id: item.id,
    title: itemTitle(setup, item),
    side: item.side,
    done: item.done,
    next,
    settled: focused && item.done,
    expanded,
    className: focused || item.side === undefined ? undefined : ON_SIDE_CARD,
  }
  // A part that waits on another says for what, and has nothing to press until then.
  const ask = (open: () => void, may = true) => (setup.readOnly || !may || (!item.done && item.waits) ? undefined : open)

  if (isDeployStep(item.kind)) {
    const step = item.kind
    const text = deployStepText(step, table, awaitsRollOff(view, table))
    return (
      <Row
        {...row}
        value={text}
        brings={item.waits ?? text}
        quiet={focused && !next && !deployStepBegun(step, table)}
        action={expanded ? `Open ${row.title.toLowerCase()}` : 'Open'}
        onTick={item.waits ? undefined : () => setup.tick(step, !item.done)}
        onPress={ask(() => setup.openDialog(step))}
      />
    )
  }
  if (item.kind === 'place') {
    const seated = table.find((side) => side.index === item.side)
    if (expanded && !setup.readOnly)
      return (
        <Row {...row} brings={draft?.invite ? 'Link shared. Waiting for them to join' : 'They join on their own phone'}>
          <PlaceChoices setup={setup} />
        </Row>
      )
    return (
      <Row
        {...row}
        value={seated && (seated.automated ? 'Tracked on this device' : sideName(seated))}
        brings={
          draft?.invite
            ? 'Link shared. Waiting for them to join'
            : view.settings.teamBattle
              ? 'Send a link. They bring their army when they join'
              : 'Friends, a group, a link, or this device'
        }
        quiet={focused && !next && !draft?.invite}
        action={item.done ? 'Change' : draft?.invite ? 'Open' : 'Add'}
        // Only its creator changes who a duel is against, and only through the places the battle opened with.
        onPress={ask(
          () => setup.openDialog('opponent'),
          setup.settingUp && Boolean(view.settings.places) && (!item.done || view.viewerId === view.creatorId),
        )}
      />
    )
  }
  if (item.kind === 'army') {
    const side = sideOf(table, item.playerId)
    const army = side?.armies.find((candidate) => candidate.playerId === item.playerId)
    if (!army || !side)
      return (
        <Row
          {...row}
          brings="Mission cards are dealt once both armies are in"
          quiet={focused}
          action="Choose"
          onPress={setup.readOnly || focused ? undefined : () => setup.openDialog('opponent')}
        />
      )
    const mine = setup.mayChoose(army)
    return (
      <Row
        {...row}
        value={army.roster?.name}
        detail={army.roster ? armySummary(setup, army) : undefined}
        brings={
          mine
            ? army.isViewer
              ? 'Tracks your units and Stratagems'
              : 'Mission cards are dealt once both armies are in'
            : view.sealedEventToken
              ? 'Sealed roster'
              : `${army.playerName} still chooses it`
        }
        // Another player's army has nothing to press, so its row still says who it waits on.
        quiet={focused && !next && mine}
        // What opens holds more than the list, which a sealed one never changes.
        action={item.done ? 'Open' : expanded ? 'Choose army' : 'Choose'}
        onPress={
          setup.readOnly
            ? undefined
            : army.roster
              ? () => setup.openDialog(`army-${army.playerId}`)
              : mine
                ? () => setup.chooseRoster(army.playerId)
                : undefined
        }
      >
        {!army.roster && (expanded || !focused) && setup.mayChooseFactionOnly(army) ? (
          <Button
            variant="outline"
            className={expanded ? 'h-11 min-w-fit flex-1' : undefined}
            size={expanded ? 'default' : 'sm'}
            onClick={() => setup.chooseFactionOnly(army.playerId)}
          >
            Pick faction only
          </Button>
        ) : null}
      </Row>
    )
  }
  if (item.kind === 'missions') {
    const primaries = table.map((side) => (setup.standing.sides[side.index]?.mission ?? side.mission)?.name)
    const named = primaries[0] === primaries[1] ? `${primaries[0]} for both` : primaries.join(' / ')
    const modes = new Set(setup.patrol ? [] : setup.standing.sides.map((side) => (side.secondaryMode === 'fixed' ? 'Fixed' : 'Tactical')))
    const value =
      setup.matched && primaries.every(Boolean)
        ? [[...modes].join(' / '), named].filter(Boolean).join(' · ')
        : 'None for these armies. Scored by hand'
    return (
      <Row
        {...row}
        value={value}
        brings={item.owed ?? item.waits ?? value}
        quiet={focused && !next && Boolean(item.waits)}
        action={item.done ? (setup.readOnly ? undefined : 'Change') : expanded ? 'Open missions' : 'Open'}
        onTick={focused && !item.owed && !item.waits ? () => setup.tickMissions(!item.done) : undefined}
        onPress={ask(() => setup.openDialog('missions'))}
      />
    )
  }
  if (item.kind === 'battlefield') {
    const fixed = view.battlefieldFixed
    return (
      <Row
        {...row}
        value={deploymentFor(view.deploymentId, deployments)?.name ?? 'Chosen'}
        brings={
          setup.battlefieldMoved
            ? 'This layout changed since it was chosen. Choose it again'
            : (item.waits ?? 'The terrain, deployment zones and objectives')
        }
        quiet={focused && !next && !setup.battlefieldMoved}
        action={fixed ? 'View' : item.done ? 'Change' : expanded ? 'Choose battlefield' : 'Choose'}
        onPress={ask(() => setup.openDialog('battlefield'))}
      />
    )
  }
  const attacker = sideOf(table, view.attackerId)
  return (
    <Row
      {...row}
      value={attacker ? `${sideName(attacker)} attacks` : null}
      brings={item.waits ?? 'Who deploys first'}
      quiet={focused && !next}
      action={item.done ? 'Change' : expanded ? 'Choose who defends' : 'Choose'}
      onPress={ask(() => setup.openDialog('attacker'))}
    />
  )
}

function sizeName({ view }: BattleSetup) {
  const { limit } = view.settings
  if (limit === null) return 'Set by the armies'
  if (view.settings.teamBattle || view.players.some((player) => isPatrolList(player.roster?.built))) return battleSizeText(view)!
  const budget = battlePointsBudget(view)
  return budget === null ? battleSizeOptionLabel({ name: battleSizeTitle(limit), limit }) : battleSizeLabel(limit, budget)
}

const placesFormat = (places: readonly number[]) => places.toSorted((left, right) => right - left).join('v')

function SettingsFold({ setup }: { setup: BattleSetup }) {
  const { settings } = setup.view
  const summary = [
    settings.places ? placesFormat(settings.places) : formatName(setup.table),
    settings.missionPackId === null ? 'Scored by hand' : setup.packName,
    settings.limit === null ? null : sizeName(setup),
    settings.clockLimitMinutes ? clockLimitLabel(settings.clockLimitMinutes) : null,
  ]
  return (
    <details data-setup-fold="settings" className="phone-bleed border-b border-edge">
      <summary className="flex min-h-15 cursor-pointer list-none items-center gap-3 bleed-px-2 py-2 hover:bg-raised [&::-webkit-details-marker]:hidden">
        <span className="grid size-5.5 shrink-0 place-items-center">
          <DisclosureChevron />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-bone">Battle settings</span>
          <span className="block text-xs text-pretty text-dim">{summary.filter(Boolean).join(' · ')}</span>
          {setup.sizeNote?.problem ? <span className="block text-xs text-pretty text-discarded">{setup.sizeNote.text}</span> : null}
        </span>
      </summary>
      <ul className="border-t border-edge [&>li:last-child]:border-b-0">
        <DefaultRows setup={setup} />
      </ul>
    </details>
  )
}

function DefaultRows({ setup }: { setup: BattleSetup }) {
  const { view, table, openCount } = setup
  const { data: groups } = useQuery(battleGroupsQuery(view.token))
  const { settings } = view
  const pack = setup.pack ?? setup.patrol
  const change = (dialog: string, may = true) =>
    setup.readOnly || !may ? {} : { action: 'Change', onPress: () => setup.openDialog(dialog) }
  const places = settings.places
  const format = places ? placesFormat(places) : formatName(table)
  // A refereed game keeps the group it was set up for, and only a battle with missions counts for one.
  const groupable =
    !view.sealedEventToken &&
    !view.referee &&
    !view.players.some(isPracticeSeat) &&
    settings.missionPackId !== null &&
    // Which groups every player shares is known once they are all at the table.
    Boolean(view.groupId || (!openCount && groups?.options.length))
  return (
    <>
      <SettingRow id="format" title="Format" value={format} {...change('format', Boolean(places) && !view.sealedEventToken)} />
      <SettingRow
        id="pack"
        title="Mission pack"
        value={settings.missionPackId === null ? 'None. Scored by hand' : setup.packName}
        {...change(
          'pack',
          setup.standing.maySetMissionPack && !(view.sealedEventToken && pack && (setup.references?.packs.length ?? 0) < 2),
        )}
      />
      <SettingRow
        id="size"
        title="Battle size"
        value={sizeName(setup)}
        detail={
          setup.sizeNote ? <span className={setup.sizeNote.problem ? 'text-discarded' : undefined}>{setup.sizeNote.text}</span> : undefined
        }
        {...change('size', !view.sealedEventToken)}
      />
      <SettingRow
        id="clock"
        title="Chess clock"
        value={settings.clockLimitMinutes ? clockLimitLabel(settings.clockLimitMinutes) : 'No limit'}
        {...change('clock', !(view.clockFixed && settings.clockLimitMinutes))}
      />
      {groupable ? (
        <SettingRow
          id="group"
          title="Group"
          value={groups?.current?.name ?? (view.groupId ? 'Loading…' : 'No group')}
          {...change('group', !groups?.locked)}
        />
      ) : null}
    </>
  )
}

/** Every part in the order the table fills it in. None moves once it is in, so the list reads as one path, open at the next part. */
export function SetupChecklist({ setup }: { setup: BattleSetup }) {
  // A reader with no seat sees both sides' cards at every width, so the list holds only what the table shares.
  const items = setup.readOnly ? setup.items.filter((item) => item.side === undefined) : setup.items
  return (
    <section data-onboarding="battle-setup-size" data-setup-checklist aria-labelledby="setup-checklist-title">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h2 id="setup-checklist-title" className="text-base font-semibold text-bone">
            {setup.readOnly ? 'Being set up' : 'Set up the battle'}
          </h2>
          {setup.readOnly ? null : (
            <GuideHelp task="battle" step="battle-setup-size">
              Battle setup guide
            </GuideHelp>
          )}
        </div>
        {setup.readOnly ? <span className="text-xs text-dim">{setup.left ? `${setup.left} left` : 'Nothing left'}</span> : null}
      </div>
      {setup.readOnly ? (
        <ul className="phone-bleed mt-1 border-t border-edge">
          {items.map((item) => (
            <ItemRow key={item.id} setup={setup} item={item} />
          ))}
          <DefaultRows setup={setup} />
        </ul>
      ) : (
        <>
          <ul className="phone-bleed mt-1 border-t border-edge">
            {items.map((item) => (
              <ItemRow key={item.id} setup={setup} item={item} focused />
            ))}
          </ul>
          <SettingsFold setup={setup} />
        </>
      )}
    </section>
  )
}

export function StillToSetUp({ setup }: { setup: BattleSetup }) {
  const { items, byHand } = setup
  const parts = items.filter((item) => item.kind !== 'missions')
  const missions = items.find((item) => item.kind === 'missions')
  const missing = parts.length
  const armies = parts.filter((item) => item.side !== undefined)
  const deals = missions && !setup.readOnly
  if (!items.length && !(byHand && setup.standing.missionPack === 'none' && setup.standing.maySetMissionPack && !setup.readOnly))
    return null
  return (
    <section data-still-to-set-up aria-labelledby="still-to-set-up-title" className="space-y-3">
      {deals ? <DealMissions setup={setup} item={missions} /> : null}
      {parts.length ? (
        <div className="phone-bleed rounded-lg border border-parchment/60 bg-parchment/5 max-sm:rounded-none max-sm:border-x-0">
          <div className="flex items-baseline justify-between gap-2 bleed-px-3 pt-2.5 pb-1">
            <h2 id="still-to-set-up-title" className="text-base font-semibold text-bone">
              Not fully set up
            </h2>
            <span className="text-sm font-semibold text-parchment">{missing} left</span>
          </div>
          <p className="bleed-px-3 pb-2 text-xs text-pretty text-dim">
            {byHand && armies.length
              ? `Scored by hand until both armies are in. Add ${missing > 1 ? 'the rest' : 'it'} any time, or never.`
              : `Add ${missing > 1 ? 'them' : 'it'} any time, or never.`}
            {/* On a wide screen the armies are on their own cards, so they are only named here. */}
            {armies.length ? (
              <span className="hidden lg:inline">
                {' '}
                Bring {formatList(armies.map((item) => armyLabel(setup, item)))} in from{' '}
                {armies.length > 1 ? 'the cards beside this' : 'the card beside this'}.
              </span>
            ) : null}
          </p>
          <ul
            className={cn(
              'border-t border-edge [--phone-bleed:var(--gutter)] [&>li:last-child]:border-b-0',
              armies.length === parts.length && ON_SIDE_CARD,
            )}
          >
            {parts.map((item) => (
              <ItemRow key={item.id} setup={setup} item={item} />
            ))}
          </ul>
        </div>
      ) : null}
      {byHand && setup.standing.missionPack === 'none' && setup.standing.maySetMissionPack && !setup.readOnly ? (
        <ul className="phone-bleed border-t border-edge">
          <Row id="pack" done title="Mission pack" value="None. Scored by hand" action="Change" onPress={() => setup.openDialog('pack')} />
        </ul>
      ) : null}
    </section>
  )
}

function armyLabel(setup: BattleSetup, item: SetupItem) {
  const side = sideOf(setup.table, item.playerId)
  const army = side?.armies.find((candidate) => candidate.playerId === item.playerId)
  if (!army || !side) return 'their army'
  const title = armyTitle(setup, army, side)
  return title.startsWith('Your') || title.startsWith('Their') ? title.toLowerCase() : title
}

export function NotSetUpLine({ setup, onOpen }: { setup: BattleSetup; onOpen: () => void }) {
  if (setup.settingUp || !setup.left) return null
  return (
    <button
      type="button"
      data-not-set-up
      className="phone-bleed flex min-h-11 items-center gap-2 border-y border-parchment/60 bg-parchment/5 bleed-px-3 text-left text-sm lg:hidden max-sm:w-[calc(100%+2*var(--phone-bleed))]"
      onClick={onOpen}
    >
      <span className="font-semibold text-bone">Not fully set up</span>
      <span className="ml-auto flex items-center gap-1 font-semibold text-parchment">
        {setup.left} left <ChevronRight className="size-4" aria-hidden />
      </span>
    </button>
  )
}
