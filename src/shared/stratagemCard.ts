import { type Phase, PHASES } from '../core/battlePhases'
import type { Stratagem } from '../core/battleStratagems'
import type { VsDataStratagem } from './vsData'

/** `type` is what a card is labelled with. */
export type VsStratagemCard = Stratagem & { type: string | null }

const TURNS = { own: 'your-turn', opponent: 'opponent-turn', any: 'either' } as const
const TYPES = {
  'battle-tactic': 'Battle Tactic',
  'strategic-ploy': 'Strategic Ploy',
  'epic-deed': 'Epic Deed',
  wargear: 'Wargear',
} as const
/** VS Data's phase as a turn ends is the battle's end phase. */
const phaseOf = (phase: VsDataStratagem['phases'][number]): Phase => (phase === 'end-of-turn' ? 'end' : phase)

export function cardOf(stratagem: VsDataStratagem): VsStratagemCard {
  const phases = stratagem.phases.map(phaseOf)
  const timing: Stratagem = {
    key: stratagem.id,
    name: stratagem.name,
    cp: stratagem.cp,
    // The core rules' limit, which a Stratagem's typed facts leave out only when it says nothing
    // else.
    limit: stratagem.limit ?? 'phase',
    ...(phases.length < PHASES.length ? { phases } : {}),
    turn: TURNS[stratagem.turn],
    ...(stratagem.windows ? { windows: stratagem.windows.map(({ phase, turn }) => ({ phase: phaseOf(phase), turn: TURNS[turn] })) } : {}),
    ...(stratagem.excludedRounds?.length ? { excludedRounds: stratagem.excludedRounds } : {}),
  }
  const type = stratagem.type ? TYPES[stratagem.type] : stratagem.detachment === null ? 'Core Stratagem' : null
  return { ...timing, type }
}
