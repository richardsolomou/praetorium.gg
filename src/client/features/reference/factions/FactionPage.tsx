import { useLightFirstPaint } from '../../shell/useLightFirstPaint'
import { tabRenderResearch } from '../../shell/tabRenderResearch'
import { withArticle } from '../../../text'
import { FactionReferenceLink } from '../../../components/FactionReferenceLink'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { favouriteDetachmentsFirst, useFavouriteDetachments } from '../../../favouriteDetachments'
import { factionQuery } from '../../../queries'
import { FavouriteDetachmentToggle } from './FavouriteDetachmentToggle'
import { FavouriteFactionToggle } from './FavouriteFactionToggle'
import { FactionMark } from '../../../components/FactionMark'
import { factionColour } from '../../../../core/factionColours'
import { dispositionTag } from '../../../components/rosterSetup'
import { RuleText } from '../../../components/RuleText'
import { DatasheetUnit, factionRulesOwner } from '../../../components/UnitFromVsData'
import { routeSlug } from '../../../../core/slug'
import { PageContent, PageHeader } from '../../../components/Page'
import { useDateFormatting } from '../../../dates'
import { StartRoster } from '../../rosters/ReferenceRosterActions'
import { SectionHeading } from '../../../components/SectionHeading'
import { BackLink } from '../BackLink'
import { FactionGames } from './FactionGames'
import { NextStep } from '../NextStep'
import { ContinueGuestDraft } from '../../rosters/ContinueGuestDraft'
import { DisclosureChevron } from '../../../components/DisclosureChevron'

/**
 * One figure of the faction's reference, a cell of the ruled strip under the header. On a phone the strip runs to the
 * screen's edges, so the outer side of the first and last cells takes the bleed to keep their text on the gutter.
 */
const STAT_LINK =
  'flex min-h-16 flex-col justify-between gap-1.5 px-2 py-2.5 transition-colors hover:bg-raised max-sm:first:pl-(--phone-bleed) max-sm:last:pr-(--phone-bleed) sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-3'

export function FactionPage({ catalogueId }: { catalogueId: string }) {
  const staging = useLightFirstPaint(tabRenderResearch('stage'))
  const { data: faction } = useQuery(factionQuery(catalogueId))
  const { date } = useDateFormatting()
  const { favourites } = useFavouriteDetachments()
  if (!faction) return null
  const reference = faction.references[0]
  const pageActions = (
    <div className="flex items-center gap-1">
      {faction.detachments.length || faction.withoutDetachments ? <StartRoster faction={faction} /> : null}
      <FavouriteFactionToggle catalogueId={faction.id} name={faction.displayName} />
    </div>
  )
  const detachments = favouriteDetachmentsFirst(
    faction.detachments.filter((detachment) => faction.referenceDetachmentIds.includes(detachment.id)),
    faction.id,
    favourites,
  )

  return (
    <main className="w-full">
      <PageHeader
        tint={factionColour(faction.slug, faction.displayName)}
        title={faction.displayName}
        media={<FactionMark faction={faction} size="lg" />}
        actions={pageActions}
      />
      <PageContent className="space-y-6">
        <BackLink to="/factions">Factions</BackLink>
        <ContinueGuestDraft surface="faction" />
        <section className="phone-bleed grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] divide-x divide-edge border-y border-edge">
          <FactionReferenceLink to="/factions/$catalogueId/datasheets" params={{ catalogueId: faction.slug }} className={STAT_LINK}>
            <span className="eyebrow">Datasheets</span>
            <span className="flex items-center gap-2">
              <span className="figure text-2xl leading-none text-bone sm:text-3xl">{reference?.datasheets ?? 0}</span>
              <ChevronRight className="size-4 text-faint" aria-hidden />
            </span>
          </FactionReferenceLink>
          <Link to="/rosters" search={{ view: 'discover', faction: faction.slug }} className={STAT_LINK}>
            <span className="eyebrow">Discover lists</span>
            <ChevronRight className="size-4 text-faint" aria-hidden />
          </Link>
          <Link to="/data-updates/$catalogueId" params={{ catalogueId: faction.slug }} search={{}} className={STAT_LINK}>
            <span className="eyebrow">Data updates</span>
            <ChevronRight className="size-4 text-faint" aria-hidden />
          </Link>
        </section>
        {faction.armyRules.length ? <FactionAbilities faction={faction} rules={faction.armyRules} /> : null}
        <section aria-label="Detachments">
          <SectionHeading title="Detachments" count={detachments.length} />
          {faction.withoutDetachments ? (
            <p className="py-2 text-sm text-dim">This army takes no detachment.</p>
          ) : !detachments.length ? (
            <p className="py-2 text-sm text-dim">No detachment rules are available for this faction.</p>
          ) : null}
          <div className="phone-bleed grid md:grid-cols-2 md:gap-x-6">
            {detachments.slice(0, staging ? 6 : Infinity).map((detachment) => {
              const content = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9375rem] font-bold text-bone">{detachment.name}</span>
                    {detachment.reference ? (
                      <span className="block text-2xs text-faint">
                        {[
                          [detachment.reference.stratagems, 'stratagems'],
                          [detachment.reference.enhancements, 'enhancements'],
                          [detachment.reference.upgrades, 'unit upgrades'],
                        ]
                          .flatMap(([count, label]) => (count ? [`${count} ${label}`] : []))
                          .join(' · ')}
                      </span>
                    ) : (
                      <span className="block text-2xs text-faint">Reference details unavailable</span>
                    )}
                    {detachment.reference?.dispositions.length || detachment.points !== null ? (
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {detachment.reference?.dispositions.map((disposition) => (
                          <span key={disposition} className={dispositionTag(disposition)}>
                            {disposition}
                          </span>
                        ))}
                        {detachment.points == null ? null : (
                          <span className="readout text-2xs font-semibold text-dim">{detachment.points} DP</span>
                        )}
                      </span>
                    ) : null}
                  </span>
                  {detachment.reference ? <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden /> : null}
                </>
              )
              return detachment.reference ? (
                <div
                  key={detachment.id}
                  className="flex items-center border-t border-edge pr-[max(--spacing(1),var(--phone-bleed,0px))] transition-colors hover:bg-raised"
                >
                  <FactionReferenceLink
                    to="/factions/$catalogueId/detachments/$detachmentId"
                    params={{ catalogueId: faction.slug, detachmentId: detachment.slug }}
                    className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2.5 pr-1 pl-[max(--spacing(2),var(--phone-bleed,0px))]"
                  >
                    {content}
                  </FactionReferenceLink>
                  <FavouriteDetachmentToggle catalogueId={faction.id} detachmentId={detachment.id} name={detachment.name} />
                </div>
              ) : (
                <div
                  key={detachment.id}
                  className="flex items-center gap-1 border-t border-edge py-2.5 pr-[max(--spacing(1),var(--phone-bleed,0px))] pl-[max(--spacing(2),var(--phone-bleed,0px))]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">{content}</div>
                  <FavouriteDetachmentToggle catalogueId={faction.id} detachmentId={detachment.id} name={detachment.name} />
                </div>
              )
            })}
          </div>
        </section>
        {staging ? null : <FactionGames faction={faction} />}
        {!staging && faction.edition ? (
          <details className="group phone-bleed border-y border-edge bleed-px-2 py-3">
            <summary className="rubric flex cursor-pointer items-center gap-2 hover:text-bone">
              <DisclosureChevron />
              Rules history
            </summary>
            <p className="mt-2 text-sm text-dim">
              These dates record status changes in Praetorium; publisher release and effective dates can differ.
            </p>
            <ol className="mt-3 runner gap-1.5 text-sm text-dim">
              {faction.edition.releases.map((release) => (
                <li key={release.at}>
                  <span className="readout font-semibold text-bone">{date(release.at)}</span> ·{' '}
                  {release.status === 'preview'
                    ? 'Preview recorded'
                    : release.status === 'released'
                      ? 'Release recorded'
                      : 'Archive recorded'}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
        {!staging && (faction.detachments.length || faction.withoutDetachments) ? (
          <NextStep
            title={`Build ${withArticle(faction.displayName)} list`}
            description="Your faction is already filled in."
            action={<StartRoster faction={faction} closing />}
          />
        ) : null}
      </PageContent>
    </main>
  )
}

/**
 * A faction's army rules, each read by the VS Data record it is (`vsDataId`), as a chapter plays its parent faction's;
 * a rule an older answer names no record for is read as the faction's own, the record its faction holds of the name.
 */
export function FactionAbilities({
  faction,
  rules,
}: {
  faction: { id: string; displayName: string }
  rules: readonly { name: string; description: string; vsDataId?: string }[]
}) {
  const owner = factionRulesOwner(faction.id, routeSlug(faction.displayName))
  return (
    <DatasheetUnit.Provider value={owner}>
      <section>
        <SectionHeading title="Faction abilities" />
        <div className="phone-bleed divide-y divide-edge border-y border-edge">
          {rules.map((rule) => (
            <details key={rule.name} className="group">
              <summary className="flex min-h-12 cursor-pointer items-center gap-2 bleed-px-2 py-2.5 hover:bg-raised">
                <DisclosureChevron />
                <h3 className="min-w-0 flex-1 text-base">{rule.name}</h3>
              </summary>
              <RuleText
                text={rule.description}
                name={rule.name}
                vsDataId={rule.vsDataId}
                catalogueId={faction.id}
                className="bleed-px-2 pb-3"
              />
            </details>
          ))}
        </div>
      </section>
    </DatasheetUnit.Provider>
  )
}
