import { EyeOff, Globe, Link2 } from 'lucide-react'
import type { RosterVisibility } from '../../../core/savedRoster'

export const VISIBILITY_NAME: Record<RosterVisibility, string> = {
  private: 'Private',
  unlisted: 'Unlisted',
  public: 'Public',
}

export const VISIBILITY_REACH: Record<RosterVisibility, string> = {
  private: 'You and friends you lend it to. A battle still shows the list as it was fielded',
  unlisted: 'Anyone with the link',
  public: 'Listed on your profile and for anyone to find',
}

/** Who `visibility` lets open a list; Discover shows no Combat Patrol, so a public one is only on its owner's profile. */
export const visibilityReach = (visibility: RosterVisibility, patrol: boolean) =>
  patrol && visibility === 'public' ? 'Listed on your profile' : VISIBILITY_REACH[visibility]

export const visibilityDetail = (visibility: RosterVisibility, patrol: boolean) =>
  visibility === 'private'
    ? VISIBILITY_NAME[visibility]
    : `${VISIBILITY_NAME[visibility]} — ${visibilityReach(visibility, patrol).toLowerCase()}`

export const VISIBILITY_ICON = { private: EyeOff, unlisted: Link2, public: Globe } satisfies Record<RosterVisibility, unknown>
