import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BookOpen, ScrollText, Swords } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { PageState } from '../../components/PageState'
import { homeRostersQuery } from '../../queries'
import { NewBattleButton } from './NewBattleButton'

/** For a player with no battle yet: a roster comes first, then a game. */
export function NoBattles() {
  const { data: rosters } = useQuery(homeRostersQuery())
  return rosters?.count === 0 ? (
    <PageState
      headingLevel={2}
      title="Battles start with a roster"
      explanation="Build one or import it, then track the game here."
      icon={ScrollText}
      action={
        <Link to="/rosters" className={buttonClass()}>
          <ScrollText /> Build a roster
        </Link>
      }
    />
  ) : (
    <PageState
      headingLevel={2}
      title="No battles yet"
      explanation="Praetorium adds your CP, checks stratagems and keeps a replay."
      icon={Swords}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <NewBattleButton source="battles" />
          <Link to="/battles/sample" className={buttonClass({ variant: 'outline' })}>
            <BookOpen /> See a sample
          </Link>
        </div>
      }
    />
  )
}
