import { Link } from '@tanstack/react-router'
import { SectionHeading } from '../../../components/SectionHeading'
import { OUTLINE_TAG } from '../../../components/rosterSetup'

type SecondaryCard = { key: string; slug: string; name: string; awards: readonly { mode?: string | null }[] }

export function SecondaryMissionList({ title, packId, cards }: { title: string; packId: string; cards: readonly SecondaryCard[] }) {
  return (
    <section>
      <SectionHeading title={title} count={cards.length} />
      <div className="phone-bleed border-t border-edge sm:columns-2 sm:gap-x-6">
        {cards.map((card) => (
          <Link
            key={card.key}
            to="/missions/$packId/secondaries/$cardId"
            params={{ packId, cardId: card.slug }}
            className="flex min-h-11 w-full break-inside-avoid items-center justify-between gap-2 border-b border-edge bleed-px-2 py-2 text-left transition-colors hover:bg-raised"
          >
            <span className="font-medium text-bone">{card.name}</span>
            {card.awards.some((award) => award.mode === 'fixed') ? (
              <span className={`${OUTLINE_TAG} border-edge text-dim`}>Fixed</span>
            ) : null}
          </Link>
        ))}
      </div>
    </section>
  )
}
