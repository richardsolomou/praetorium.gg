/**
 * Worded for a reader with no account, and built by the functions that write the page's own
 * metadata, so a chat's picture and title cannot describe two different things.
 */
/** The icon is an SVG data URL where the instance has one. */
export type PreviewFaction = { colour: string; icon: string | null }

export type PreviewCard =
  | { kind: 'site'; title: string; description: string }
  | {
      kind: 'battle'
      /** Setting up, Live or Finished, in the words every battle list uses. */
      stage: string
      /** The round and phase, or how the battle ended. */
      status: string | null
      /**
       * In side order; a score is absent while the table is still being set, and a colour while a
       * side is still empty.
       */
      sides: {
        score: number | null
        armies: { player: string; faction: string | null; colour: string | null; mark: PreviewFaction | null }[]
      }[]
      footer: string | null
    }
  | {
      kind: 'roster'
      name: string
      faction: string | null
      detachments: string | null
      points: string | null
      /** Null where its price isn't known. */
      spent: { points: number; limit: number } | null
      mark: PreviewFaction | null
    }
  /** `label` names what the card is for where it is not their profile, such as a friend invite. */
  | {
      kind: 'player'
      name: string
      /** Null where the reader may not see their results. */
      record: { won: number; lost: number; drawn: number } | null
      /** Their overall place on the leaderboard. */
      rank: { place: number; of: number } | null
      colour: string
      label?: string
    }
  | {
      kind: 'reference'
      label: 'Datasheet' | 'Detachment'
      name: string
      faction: string
      points: string | null
      mark: PreviewFaction | null
    }
  /**
   * `screen` is the app screen its phone shows; a page about a player's own group or event has
   * none, so no made-up scores sit beside its real name.
   */
  | { kind: 'page'; section: string; title: string; description: string; mark: PreviewFaction | null; screen: PreviewScreen | null }

/** Made-up screens, never a player's own. */
export type PreviewScreen = 'battle' | 'roster' | 'reference' | 'faction'

/** The size every unfurling client expects of a large card. */
export const PREVIEW_SIZE = { width: 1200, height: 630 } as const

/**
 * Part of every preview image's address, which chat apps and the CDN keep an image by, so bump it
 * whenever a card's look changes or players see the old picture for weeks.
 */
export const PREVIEW_VERSION = 3

/** How the instance introduces itself wherever a page has nothing more particular to say. */
export const SITE = {
  name: 'Praetorium',
  title: 'Warhammer 40,000 army builder and battle tracker',
  description:
    'Build and check Warhammer 40,000 army lists, then track your games with CP, stratagem checks, scoring and a replay of every turn.',
  /** Short enough to stand beside the general card's phone. */
  card: { title: 'Build your army. Track every battle.', description: 'Free Warhammer 40,000 army builder and battle tracker.' },
} as const
