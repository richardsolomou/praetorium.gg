import { Link } from '@tanstack/react-router'
import { ChevronRight, ScrollText, Swords, Trophy, type LucideIcon } from 'lucide-react'
import { SectionHeading } from '../../components/SectionHeading'

const LIST = 'phone-bleed divide-y divide-edge border-b border-edge'
const ROW = 'flex min-h-16 min-w-0 items-center gap-3 bleed-px-2 py-2.5'

function Row({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  return (
    <>
      <Icon className="size-5 shrink-0 text-parchment" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-tight font-bold">{title}</span>
        <span className="mt-1 block text-xs text-dim">{detail}</span>
      </span>
    </>
  )
}

/** The lists of Battles and Rosters that hold only friends' own, which nothing else here leads to. */
export function FromFriends() {
  const link = `${ROW} transition-colors hover:bg-raised`
  const open = <ChevronRight className="-ml-1 size-4 shrink-0 text-faint" aria-hidden />
  return (
    <section className="mt-8">
      <SectionHeading title="From your friends" />
      <ul className={LIST}>
        <li>
          <Link to="/battles" search={{ view: 'friends' }} className={link}>
            <Row icon={Swords} title="Battles" detail="What your friends are playing and have played" />
            {open}
          </Link>
        </li>
        <li>
          <Link to="/rosters" search={{ view: 'friends' }} className={link}>
            <Row icon={ScrollText} title="Rosters" detail="Lists your friends have made public" />
            {open}
          </Link>
        </li>
      </ul>
    </section>
  )
}

/** What the page holds once the reader has somebody on it. */
export function NobodyYet() {
  return (
    <>
      <p className="mb-3 text-sm text-dim">No friends yet. Find someone by name, or send an invite link to someone new to Praetorium.</p>
      <ul className={`${LIST} border-t`}>
        <li className={ROW}>
          <Row icon={Swords} title="Your score against each friend" detail="Every battle you play together counts" />
        </li>
        <li className={ROW}>
          <Row icon={Trophy} title="Groups with their own leaderboard" detail="For friends who play together often" />
        </li>
        <li className={ROW}>
          <Row icon={ScrollText} title="Friends' battles and rosters" detail="See what they are playing and bringing" />
        </li>
      </ul>
    </>
  )
}
