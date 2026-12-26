import { Link, type LinkComponentProps } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ShelfLink({ className, children, ...props }: LinkComponentProps & { children: ReactNode }) {
  return (
    <Link {...props} className={cn('inline-flex items-center gap-1 text-sm font-semibold text-bone/85 hover:text-parchment', className)}>
      {children} <ChevronRight className="size-3.5" />
    </Link>
  )
}
