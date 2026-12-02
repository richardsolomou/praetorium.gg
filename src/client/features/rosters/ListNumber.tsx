import { cn } from '@/lib/utils'

/** A list's place in its group, the way every comparison names it; the open list's in Field Green. */
export function ListNumber({ index, current = false, ghost = false }: { index: number; current?: boolean; ghost?: boolean }) {
  return <span className={cn('part-tag', ghost && 'part-tag-ghost', current && 'bg-parchment text-parchment-ink')}>{index + 1}</span>
}
