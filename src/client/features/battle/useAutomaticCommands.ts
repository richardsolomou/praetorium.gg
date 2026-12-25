import { useEffect, useMemo, useRef, useState } from 'react'
import { asSecondary } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { lostMissionCards, type Side } from '../../sides'
import { automaticAttemptsExhausted, claimAutomaticAttempt } from './automaticAttempts'
import { type GameReferences, primaryCards, secondaryCards } from './missionDeck'
import type { SendCommand } from './useCommand'

/** Deals a side its mission cards again where a battle under way lost them; `held` while no command may be sent. */
export function useMissionCardRepair(view: BattleView, table: Side[], references: GameReferences, held: boolean, send: SendCommand) {
  const attempts = useRef(new Map<string, number>())
  const primaryDeck = useMemo(() => primaryCards(references), [references])
  const secondaryDeck = useMemo(() => secondaryCards(references), [references])
  // Only a battle that has dealt its missions can lose them: before that `RecordPrep` records them, or the table asks for them.
  const side = view.status === 'playing' && !view.settings.manual ? table.find(lostMissionCards) : undefined
  const primary = side?.primaryCard ?? primaryDeck.find((card) => card.key === side?.mission?.id) ?? null
  useEffect(() => {
    if (held || !references || !secondaryDeck.length || !side || !primary) return
    if (!claimAutomaticAttempt(attempts.current, `${view.seq}:${side.captain.id}`)) return
    send({
      kind: 'set-prep',
      playerId: side.captain.id,
      stratagems: side.stratagems,
      secondaries: side.secondaryMode === 'fixed' ? side.secondaries.map(asSecondary) : [],
      secondaryDeck: secondaryDeck.map(asSecondary),
      primary,
      secondaryMode: side.secondaryMode,
    })
  }, [held, references, primary, side, secondaryDeck, send, view.seq])
}

/** Settles a turn that owes no scoring once it is `ready`, and says whether every attempt failed, so the table can retry. */
export function useEmptySettlement(view: BattleView, ready: boolean, held: boolean, send: SendCommand) {
  const attempts = useRef(new Map<string, number>())
  const key = `${view.seq}:${view.settlementRound ?? ''}:${view.settlementPlayerId ?? ''}`
  // Set once the last automatic attempt comes back unrecorded, so the retry offer follows a real failure.
  const [exhausted, setExhausted] = useState<string | null>(null)
  useEffect(() => {
    if (!ready || held || !claimAutomaticAttempt(attempts.current, key)) return
    // Either device may settle an empty turn, so this one's attempt holds only while the screen it was worked out from does.
    send(
      { kind: 'settle-opponent-turn' },
      {
        background: true,
        onlyAt: view.seq,
        complete: (appended) => {
          if (!appended && automaticAttemptsExhausted(attempts.current, key)) setExhausted(key)
        },
      },
    )
  }, [key, ready, held, send, view.seq])
  return ready && exhausted === key
}
