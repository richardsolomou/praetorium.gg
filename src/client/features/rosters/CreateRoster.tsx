import { Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { advanceOnboarding } from '../onboarding/onboarding'

/**
 * The way to a new roster's page. `limit` starts the list at a size the reader is filtering by, such as the one a sealed
 * event asked for. `blocked` answers a visitor who already keeps their one list on this device.
 */
export function CreateRoster({ limit, blocked }: { limit?: number; blocked?: () => void }) {
  const face = (
    <>
      <Plus /> New roster
    </>
  )
  return blocked ? (
    <Button data-onboarding="create-roster" onClick={blocked}>
      {face}
    </Button>
  ) : (
    <Link
      to="/rosters/new"
      search={limit ? { limit } : {}}
      data-onboarding="create-roster"
      className={buttonClass()}
      onClick={() => advanceOnboarding('roster', 'roster-start', 'roster-faction')}
    >
      {face}
    </Link>
  )
}
