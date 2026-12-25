import { Fragment } from 'react'
import { TOURNAMENT_LIST_SOURCES } from '../../queries'

export function TournamentListSources() {
  return TOURNAMENT_LIST_SOURCES.map(({ name, url }, at) => (
    <Fragment key={name}>
      {at === TOURNAMENT_LIST_SOURCES.length - 1 ? ', and ' : at ? ', ' : null}
      <a href={url} target="_blank" rel="noreferrer" className="underline">
        {name}
      </a>
    </Fragment>
  ))
}
