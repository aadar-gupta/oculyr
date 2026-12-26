import { ButtonRail, ScrollView } from '@wearables-ui-toolkit/mrbd'
import { DisplaySizeContext, useLive } from './context'
import { useContext, type KeyboardEvent, type ReactNode } from 'react'
import { LivePage } from './live-theme'

export function LibraryState({ title, children, actions, welcome = false }: { welcome?: boolean; title: string; children: ReactNode; actions: ReactNode }) {
  const compact = useContext(DisplaySizeContext) < 500
  const { focusHeader } = useLive()
  // Static copy has no actions between the dock and the Tools menu.
  function moveToTools(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowUp' || event.defaultPrevented || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || document.hidden) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) focusHeader('settings')
  }
  return <LivePage headerText={title} enableSystemBarInset={false}>
    <div className={welcome ? 'live-action-shell welcome' : 'live-action-shell'}>
      {compact ? (
        <ScrollView insetForHeader={false} tabIndex={-1} ariaLabel={title}>
          <div className="library-copy">{children}</div>
        </ScrollView>
      ) : <div className="library-copy">{children}</div>}
      <div className="live-action-dock" onKeyDownCapture={moveToTools}>{welcome ? actions : <ButtonRail>{actions}</ButtonRail>}</div>
    </div>
  </LivePage>
}
