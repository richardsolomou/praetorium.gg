import { admissionLabel, VisibilityIcon } from '../sealedEvents/EventAccess'
import { SectionHeading } from '../../components/SectionHeading'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { useDateFormatting, useMoment } from '../../dates'
import { groupArmiesQuery, groupsQuery, homeGroupsQuery, meQuery, type QueryData } from '../../queries'
import { HOME_GROUPS_SHOWN } from '../../../core/group'
import { SEALED_EVENT_CARD, SEALED_EVENT_ROWS } from '../sealedEvents/SealedEventActions'
import { GroupSettingsDialog } from './GroupSettingsDialog'
import { countLabel } from '../../text'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding } from '../onboarding/onboarding'
import { nameColour } from '../../playerName'
import { FactionMark } from '../../components/FactionMark'

type GroupSummary = QueryData<typeof groupsQuery>[number]

export function GroupIndex() {
  const { data: me } = useQuery(meQuery())
  const { data: groups = [] } = useQuery(groupsQuery())
  const [creating, setCreating] = useState(false)
  const mine = groups.filter((group) => group.ownMember)
  const publicGroups = groups.filter((group) => !group.ownMember)
  const accepted = mine.filter((group) => group.ownMember?.status === 'accepted').map((group) => group.token)
  // Each read takes a few groups at a time, as home asks for them, so a long list asks in batches.
  const summaries = useQueries({ queries: batches(accepted).map((tokens) => homeGroupsQuery(tokens)) })
  // Every other line, a public group or one the reader has only asked to join, still shows what its latest games played.
  const others = groups.filter((group) => group.ownMember?.status !== 'accepted' && group.battleCount).map((group) => group.token)
  const armies = useQueries({ queries: batches(others).map((tokens) => groupArmiesQuery(tokens)) })
  const standing = new Map<string, Standing>([
    ...armies.flatMap(({ data }) => data ?? []).map((line) => [line.token, { ...line, place: null, fixture: null }] as const),
    ...summaries.flatMap(({ data }) => data ?? []).map((summary) => [summary.token, summary] as const),
  ])
  return (
    <main className="w-full">
      <PageHeader
        title="Groups"
        description="Keep a running leaderboard of the games your group plays."
        actions={
          me ? (
            <Button
              data-onboarding="create-group"
              onClick={() => {
                advanceOnboarding('group', 'group-start', 'group-access')
                setCreating(true)
              }}
            >
              <Plus /> New group
            </Button>
          ) : null
        }
        help={me ? <GuideHelp task="group">Group guide</GuideHelp> : null}
      />
      <PageContent className="space-y-6">
        {mine.length ? <GroupShelf title="Your groups" groups={mine} standing={standing} /> : null}
        {publicGroups.length ? <GroupShelf title="Public groups" groups={publicGroups} standing={standing} /> : null}
        {!groups.length ? (
          <PageState
            headingLevel={2}
            title="No groups yet"
            explanation={me ? 'Start one and send the link to your group.' : 'Public groups show up here. Sign in to start one.'}
            icon={Users}
          />
        ) : null}
      </PageContent>
      <GroupSettingsDialog group={null} open={creating} onOpenChange={setCreating} />
    </main>
  )
}

const batches = (tokens: readonly string[]) =>
  Array.from({ length: Math.ceil(tokens.length / HOME_GROUPS_SHOWN) }, (_, index) =>
    tokens.slice(index * HOME_GROUPS_SHOWN, (index + 1) * HOME_GROUPS_SHOWN),
  )

/** What the groups read says about the reader in one of their groups; a group they aren't in carries its armies alone. */
type Standing = {
  /** Missing from a summary an earlier release answered and the browser kept. */
  armies?: readonly { slug: string; displayName: string; icon: string | null }[]
  place: { place: number; of: number } | null
  fixture: { round: number; opponent: string; deadline: number | null; overdue: boolean } | null
}

function GroupShelf({
  title,
  groups,
  standing,
}: {
  title: string
  groups: readonly GroupSummary[]
  /** The latest armies of each group, and the reader's place and league game due in each of theirs, by token. */
  standing?: ReadonlyMap<string, Standing>
}) {
  const { date } = useDateFormatting()
  const moment = useMoment()
  return (
    <section>
      <SectionHeading title={title} count={groups.length} />
      <div className={`phone-bleed ${SEALED_EVENT_ROWS}`}>
        {groups.map((group) => {
          const own = standing?.get(group.token)
          return (
            <article key={group.token} data-group={group.token} className={SEALED_EVENT_CARD}>
              <Link
                to="/groups/$token"
                params={{ token: group.token }}
                className="group relative flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-1.5 overflow-hidden bleed-px-2 py-3"
              >
                {/* The armies of the latest games, faint behind the line as roster and battle cards carry theirs, newest nearest the edge. */}
                {own?.armies?.length ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 right-[calc(--spacing(3)+max(--spacing(3),var(--phone-bleed,0px)))] flex -translate-y-1/2 flex-row-reverse gap-2 opacity-[0.05]"
                  >
                    {own.armies.map((army) => (
                      <FactionMark key={army.slug} faction={army} edition={null} className="size-20" />
                    ))}
                  </span>
                ) : null}
                <div className="relative min-w-0 flex-[1_1_18rem]">
                  <h3 className="truncate text-lg leading-tight group-hover:underline">{group.name}</h3>
                  <p className="mt-1 flex items-center gap-2 text-2xs text-dim">
                    <VisibilityIcon visibility={group.visibility} labelled />
                    <span className="truncate">{admissionLabel(group.admission)}</span>
                  </p>
                  {group.description ? (
                    <p className="mt-1 line-clamp-1 text-sm text-dim">{group.description}</p>
                  ) : (
                    <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-dim">
                      <PlayerAvatar name={group.ownerName} image={group.ownerImage} className="size-5 text-3xs" />
                      <span className="truncate">
                        Run by <span style={nameColour({ id: group.ownerId, colour: group.ownerColour })}>{group.ownerName}</span>
                      </span>
                    </p>
                  )}
                </div>
                <div className="relative flex min-w-0 shrink-0 items-baseline gap-x-3 gap-y-0.5 text-sm max-sm:w-full max-sm:flex-wrap sm:flex-col sm:items-end sm:gap-0.5 sm:text-right">
                  {/* A request still waiting is the one thing about the reader worth saying; otherwise, how lively the group is. */}
                  {group.ownMember?.status === 'pending' ? (
                    <span className="truncate font-semibold text-discarded">Request sent</span>
                  ) : own?.fixture ? (
                    <span className={`truncate font-semibold ${own.fixture.overdue ? 'text-destructive' : 'text-parchment'}`}>
                      Round {own.fixture.round} vs {own.fixture.opponent}
                      {own.fixture.deadline ? ` · ${own.fixture.overdue ? 'overdue' : 'due'} ${moment(own.fixture.deadline)}` : ''}
                    </span>
                  ) : (
                    <span className="truncate text-dim">
                      {group.lastBattleAt ? `Last game ${date(group.lastBattleAt)}` : 'No games yet'}
                    </span>
                  )}
                  <span className="shrink-0 text-2xs text-faint readout max-sm:ml-auto">
                    {own?.place ? (
                      <span className="font-semibold text-bone">
                        #{own.place.place} of {own.place.of} ·{' '}
                      </span>
                    ) : null}
                    {countLabel(group.memberCount, 'member')}
                    {/* A private group says how much it plays to its members alone, so not to a player still asking to join. */}
                    {group.battleCount === null ? null : ` · ${countLabel(group.battleCount, 'game')}`}
                  </span>
                </div>
              </Link>
            </article>
          )
        })}
      </div>
    </section>
  )
}
