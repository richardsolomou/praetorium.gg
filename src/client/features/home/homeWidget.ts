import { HOME_WIDGET_ITEMS, type HomeWidget } from '../../../contracts/homeWidget'
import type { Battle } from '../battles/battle'
import { eventFullName } from '../sealedEvents/sealedEvent'
import { capitalised, clipped } from '../../../core/text'
import { groupFixturesPath } from '../../../core/groupLeague'
import type { LeagueGameDue, RosterDue } from './HomeInProgress'

type Item = HomeWidget['items'][number]

const clip = (text: string) => clipped(text, 120)

/** The landing pageview then records that the widget brought the player back. */
function widgetPath(path: string, kind: Item['kind']) {
  const url = new URL(path, 'https://praetorium.gg')
  url.searchParams.append('utm_source', 'praetorium-app')
  url.searchParams.append('utm_medium', 'widget')
  url.searchParams.append('utm_campaign', kind)
  return `${url.pathname}${url.search}${url.hash}`
}

function opponents(battle: Battle, viewerId: string) {
  const seat = battle.playerIds.indexOf(viewerId)
  const side = battle.sides[seat]
  const names = battle.players.filter((_, index) => index !== seat && (side === undefined || battle.sides[index] !== side))
  return names.join(' & ') || 'your opponent'
}

/** In the order Home's In progress lists them; only the first few fit on a widget. */
export function homeWidget(
  viewerId: string,
  {
    games,
    leagueGames,
    rostersDue,
  }: {
    games: readonly Battle[]
    leagueGames: readonly LeagueGameDue[]
    rostersDue: readonly RosterDue[]
  },
  now: number,
): HomeWidget {
  const league = (game: LeagueGameDue): Item => ({
    kind: 'league',
    title: clip(`Group game against ${game.opponent}`),
    detail: clip(`${game.groupName} · Round ${game.round}`),
    path: groupFixturesPath(game.groupToken),
    due: game.deadline,
    urgent: game.overdue,
  })
  const items: Item[] = [
    ...games.map((battle): Item => ({
      kind: 'battle',
      title: clip(`Your game against ${opponents(battle, viewerId)}`),
      // The player's own list tells apart two games against the same opponent.
      detail: clip(
        [
          battle.armies[battle.playerIds.indexOf(viewerId)],
          battle.status === 'setup' ? 'Setting up' : `Round ${battle.round} · ${capitalised(battle.phase)}`,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      path: `/battles/${encodeURIComponent(battle.token)}`,
      due: null,
      urgent: false,
    })),
    ...leagueGames.filter((game) => game.overdue).map(league),
    ...rostersDue.map((sealedEvent): Item => ({
      kind: 'roster',
      title: clip(`${eventFullName(sealedEvent)} needs your roster`),
      detail: 'Seal your roster',
      // The group page itself, because the redirect from the game's address would drop the campaign tags.
      path: `/groups/${encodeURIComponent(sealedEvent.group.token)}?game=${encodeURIComponent(sealedEvent.token)}#game-${encodeURIComponent(sealedEvent.token)}`,
      due: null,
      urgent: true,
    })),
    ...leagueGames.filter((game) => !game.overdue).map(league),
  ]
  return {
    version: 1,
    updatedAt: now,
    items: items.slice(0, HOME_WIDGET_ITEMS).map((item) => ({ ...item, path: widgetPath(item.path, item.kind) })),
  }
}
