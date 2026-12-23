import { Component } from 'react'
import type { ReactNode } from 'react'
import { TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { LivePage } from './live-theme'
import { LiveLoading } from './LiveLoading'

export function ScreenLoading() {
  return <LivePage headerText="Loading" enableSystemBarInset={false}>
    <div className="live-copy compact-message">
      <LiveLoading label="Loading screen…" />
    </div>
  </LivePage>
}

export class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <LivePage headerText="Unavailable" enableSystemBarInset={false}>
      <div className="live-copy compact-message" role="alert">
        <TextView textStyle={TextStyle.BODY2}>
          This screen could not load. Reconnect and reload to start a fresh session.
        </TextView>
      </div>
    </LivePage>
  }
}
