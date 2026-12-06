import type { PreviewFaction } from '../contracts/linkPreview'
import { battleSizeText } from '../core/battle'
import type { BattleView } from '../core/battleView'
import { battleColours } from '../core/playerColours'
import { capitalised } from '../core/text'
import { battleOutcome } from './battleOutcome'
import { battleStage } from './battleStage'
import { clip, type LinkPreview } from './linkPreview'
import { sides } from './sides'

/**
 * A battle as its players, armies, stage and score, each player in the colour the battle page paints them.
 *
 * Read from the view the reader was given, so nothing `battleView` withholds from a
 * spectator can reach it, and only through the fields a spectator is shown: the
 * names, the score and where the battle has got to. `factionName` resolves a
 * catalogue army, and `factionMark` draws the faction it names for the picture; a pasted list has neither.
 */
export function battlePreview(
  view: BattleView,
  factionName: (catalogueId: string) => string | null,
  factionMark: (faction: { slug: string; displayName: string }) => PreviewFaction | null = () => null,
): LinkPreview {
  const table = sides(view)
  const stage = battleStage(view.status).name
  const status =
    view.status === 'playing'
      ? `Round ${view.round} · ${capitalised(view.phase)} phase`
      : view.status === 'finished'
        ? battleOutcome(table, view)
        : null
  const size = battleSizeText(view)
  const colours = battleColours(view.players)?.players
  const cardSides = table.map((side) => ({
    score: view.status === 'setup' ? null : side.total,
    armies: side.armies.map((army) => {
      const built = army.roster?.built
      // A battle on a retired rules version names the faction it froze, which the current index may no longer list.
      const frozen = army.roster?.frozenRules?.faction
      const faction = built ? (frozen?.displayName ?? factionName(built.catalogueId)) : null
      return {
        player: clip(army.playerName),
        faction,
        colour: colours?.get(army.playerId)?.text ?? null,
        mark: built && faction ? factionMark({ slug: frozen?.slug ?? built.catalogueId, displayName: faction }) : null,
      }
    }),
  }))
  const score = view.status === 'playing' ? cardSides.map((side) => side.score).join('–') : null
  return {
    title: cardSides
      .map((side) => side.armies.map((army) => (army.faction ? `${army.player} (${army.faction})` : army.player)).join(' & '))
      .join(' vs '),
    description: [stage, status, score, size].filter(Boolean).join(' · '),
    card: { kind: 'battle', stage, status, sides: cardSides, footer: size },
  }
}
