import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { ExternalLink } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Datasheet } from '../../../contracts/catalogue'
import { useNativeApp } from '../shell/useCompactChrome'

/**
 * The installed app has no tabs, and a new window would lose the history its tab bar uses to return, so there the sheet
 * opens over the roster.
 */
export function FullDatasheetLink({ route }: { route: NonNullable<Datasheet['referenceRoute']> }) {
  const nativeApp = useNativeApp()
  const label = nativeApp ? 'Open full datasheet' : 'Open full datasheet in a new tab'
  return (
    <Tooltip>
      <TooltipTrigger
        closeOnClick={false}
        render={
          <FactionReferenceLink
            data-slot="full-datasheet-link"
            to="/factions/$catalogueId/datasheets/$entryId"
            params={{ catalogueId: route.catalogueId, entryId: route.slug }}
            {...(nativeApp ? { 'data-opens-above': '' } : { target: '_blank', rel: 'noreferrer' })}
            aria-label={label}
            className={buttonClass({ variant: 'ghost', size: 'icon-sm' })}
          />
        }
      >
        <ExternalLink />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function FullDatasheetLinkLoading() {
  return (
    <span data-slot="full-datasheet-link" aria-hidden className={`${buttonClass({ variant: 'ghost', size: 'icon-sm' })} text-faint`}>
      <ExternalLink />
    </span>
  )
}
