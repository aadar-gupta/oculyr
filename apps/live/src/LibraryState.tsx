import { ButtonRail, ScrollView } from '@wearables-ui-toolkit/mrbd'
import type { ReactNode } from 'react'
import { LivePage } from './live-theme'

export function LibraryState({ title, children, actions }: { title: string; children: ReactNode; actions: ReactNode }) {
  return <LivePage headerText={title} enableSystemBarInset={false}>
    <div className="live-action-shell">
      <ScrollView insetForHeader ariaLabel={title} tabIndex={0}>
        <div className="library-copy">{children}</div>
      </ScrollView>
      <div className="live-action-dock"><ButtonRail>{actions}</ButtonRail></div>
    </div>
  </LivePage>
}
