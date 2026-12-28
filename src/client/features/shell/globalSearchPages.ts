import type { GlobalSearchResult } from '../../functions'
import { PRODUCT_DOCS } from '../../../contracts/productDocs'
import { matchesSearch } from '../../text'

const pages: GlobalSearchResult[] = [
  { id: 'page:home', group: 'Pages', label: 'Home', detail: 'Praetorium home', href: '/' },
  { id: 'page:battles', group: 'Pages', label: 'Battles', detail: 'Your current and finished games', href: '/battles' },
  { id: 'page:rosters', group: 'Pages', label: 'Rosters', detail: 'Your saved rosters', href: '/rosters' },
  { id: 'page:new-roster', group: 'Pages', label: 'New roster', detail: 'Build a roster', href: '/rosters/new' },
  {
    id: 'page:friends',
    group: 'Pages',
    label: 'Friends & groups',
    detail: 'Who you play with, and your score together',
    href: '/friends',
  },
  { id: 'page:tournaments', group: 'Pages', label: 'Tournaments', detail: 'Events you run or play in', href: '/tournaments' },
  { id: 'page:factions', group: 'Pages', label: 'Factions', detail: 'Datasheets and detachment references', href: '/factions' },
  { id: 'page:missions', group: 'Pages', label: 'Missions', detail: 'Mission packs, scoring and deployments', href: '/missions' },
  { id: 'page:rules', group: 'Pages', label: 'Rules', detail: 'Core rules, missions and event rules', href: '/rules' },
  {
    id: 'page:docs',
    group: 'Pages',
    label: 'Docs',
    detail: 'Army lists, imports, combat comparisons and battle tracking',
    href: '/docs',
  },
  ...PRODUCT_DOCS.map<GlobalSearchResult>((doc) => ({
    id: `doc:${doc.slug}`,
    group: 'Pages',
    label: doc.title,
    detail: doc.description,
    href: `/docs/${doc.slug}`,
  })),
  { id: 'page:sign-in', group: 'Pages', label: 'Sign in', detail: 'Access your Praetorium account', href: '/sign-in' },
]

export function matchingPages(query: string) {
  return pages.filter((page) => matchesSearch(`${page.label} ${page.detail}`, query))
}
