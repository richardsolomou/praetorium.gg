/**
 * PROTOTYPE — throwaway. Not for main.
 *
 * Question: how should a player who plays both sides set the opponent's army as only a faction and a
 * detachment, so they can follow a local game against someone without the app, and how does setup flow after?
 *
 * Three entry points, switchable with `?variant=A|B|C` on the battle page and the floating bar:
 * - A: inside the list chooser for a place you play.
 * - B: its own way under Opponent, "They don't use Praetorium", which takes the place and asks for the army at once.
 * - C: on the opponent's card, a second button beside Choose army.
 *
 * Every variant opens the roster setup dialog for its faction and detachment pickers, then sends
 * `attach-army-only`: the server builds the army with no units in memory and fields it, saving no list.
 */
import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'
import type { BattleView } from '../../../../core/battleView'
import { isPracticeSeat } from '../../../../core/newBattle'
import { factionIndexQuery } from '../../../queries/references'
import { errorMessage } from '../../../queryClient'
import { EMPTY_SETUP } from '../../rosters/guestDraft'
import { RosterSetupDialog, type RosterSetup } from '../../rosters/RosterSetupDialog'
import type { RosterAttachment } from '../useCommand'

export const ARMY_ONLY_VARIANTS = ['A', 'B', 'C'] as const
export type ArmyOnlyVariant = (typeof ARMY_ONLY_VARIANTS)[number]
const NAMES: Record<ArmyOnlyVariant, string> = { A: 'In the list chooser', B: 'Its own way under Opponent', C: 'On the opponent’s card' }

const listeners = new Set<() => void>()
const readVariant = (): ArmyOnlyVariant => {
  if (typeof window === 'undefined') return 'A'
  const value = new URLSearchParams(window.location.search).get('variant')
  return ARMY_ONLY_VARIANTS.find((variant) => variant === value) ?? 'A'
}
const setVariant = (variant: ArmyOnlyVariant) => {
  const url = new URL(window.location.href)
  url.searchParams.set('variant', variant)
  window.history.replaceState(window.history.state, '', url)
  listeners.forEach((listener) => listener())
}

/** The variant on show, from the address, so it survives a reload and can be shared. */
export const useArmyOnlyVariant = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readVariant,
    () => 'A' as ArmyOnlyVariant,
  )

/** Which played army the dialog is open for: a player id, or `opponent` for the first played army with no list yet. */
const openListeners = new Set<() => void>()
let openFor: string | null = null
export const openArmyOnly = (playerId: string) => {
  openFor = playerId
  openListeners.forEach((listener) => listener())
}
const closeArmyOnly = () => {
  openFor = null
  openListeners.forEach((listener) => listener())
}
const useOpenFor = () =>
  useSyncExternalStore(
    (listener) => {
      openListeners.add(listener)
      return () => openListeners.delete(listener)
    },
    () => openFor,
    () => null,
  )

/** The setup dialog that saves a list with no units and fields it for one played army. */
export function ArmyOnlyDialog({
  view,
  attachRoster,
}: {
  view: BattleView
  attachRoster: (command: RosterAttachment) => Promise<boolean>
}) {
  const target = useOpenFor()
  const playerId =
    target === 'opponent'
      ? (view.players.find((player) => !player.isViewer && isPracticeSeat(player) && !player.roster)?.id ?? null)
      : target
  const { data } = useQuery({ ...factionIndexQuery(), enabled: target !== null })
  const field = useMutation({
    mutationFn: async (setup: RosterSetup) => {
      if (!playerId) throw new Error('No place you play is waiting for an army.')
      // Nothing is saved: the server builds the army from these and the battle's log keeps the only copy.
      const faction = data?.factions.find((entry) => entry.id === setup.catalogueId)
      const ok = await attachRoster({
        kind: 'attach-army-only',
        playerId,
        name: setup.name || faction?.displayName || 'Opponent',
        catalogueId: setup.catalogueId,
        detachmentIds: setup.detachmentIds,
        disposition: setup.disposition,
        limit: setup.limit,
      })
      if (!ok) throw new Error('The battle did not take that army.')
    },
    onSuccess: closeArmyOnly,
  })
  const limit = view.settings.limit ?? EMPTY_SETUP.limit
  return (
    <RosterSetupDialog
      key={`${target}-${limit}`}
      mode="create"
      open={target !== null && (target !== 'opponent' || playerId !== null)}
      onOpenChange={(open) => !open && closeArmyOnly()}
      factionOptions={data?.factions ?? []}
      value={{ ...EMPTY_SETUP, limit }}
      hasUnits={false}
      pending={field.isPending}
      saveError={field.error ? errorMessage(field.error) : undefined}
      onSave={(setup) => field.mutate(setup)}
    />
  )
}

/** The floating bar that flips between variants; dev builds only. */
export function ArmyOnlySwitcher() {
  const variant = useArmyOnlyVariant()
  if (import.meta.env.PROD) return null
  const at = ARMY_ONLY_VARIANTS.indexOf(variant)
  const go = (step: number) => setVariant(ARMY_ONLY_VARIANTS[(at + step + ARMY_ONLY_VARIANTS.length) % ARMY_ONLY_VARIANTS.length]!)
  return (
    <ArrowKeys onStep={go}>
      <div className="fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-full bg-fuchsia-600 px-2 py-1.5 text-sm font-semibold text-white shadow-lg">
        <button type="button" aria-label="Previous variant" className="rounded-full p-1 hover:bg-white/20" onClick={() => go(-1)}>
          <ChevronLeft className="size-4" />
        </button>
        <span>
          Prototype {variant} · {NAMES[variant]}
        </span>
        <button type="button" aria-label="Next variant" className="rounded-full p-1 hover:bg-white/20" onClick={() => go(1)}>
          <ChevronRight className="size-4" />
        </button>
      </div>
    </ArrowKeys>
  )
}

function ArrowKeys({ onStep, children }: { onStep: (step: number) => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable], [role="dialog"]')) return
      if (event.key === 'ArrowLeft') onStep(-1)
      if (event.key === 'ArrowRight') onStep(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onStep])
  return children
}
