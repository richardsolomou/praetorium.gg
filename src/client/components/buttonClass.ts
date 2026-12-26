import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Merges classes the way `Button` does, so a variant or className replaces the base class it conflicts with whatever
 * the stylesheet order.
 */
export function buttonClass(props?: Parameters<typeof buttonVariants>[0]) {
  return cn(buttonVariants(props))
}
