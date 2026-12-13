import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { ExternalLink } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Datasheet } from '../../../contracts/catalogue'
import { useNativeApp } from '../shell/useCompactChrome'

/**
 * On the web the full datasheet opens in a new tab and leaves the roster open in this one. The installed app has no
 * tabs: a new window would load a fresh page and forget the history that the tab bar uses to return to the roster, so
 * it opens the sheet over the roster, and going back returns to the roster and its open pane.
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
