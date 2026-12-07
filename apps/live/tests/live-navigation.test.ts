import { afterEach, describe, expect, it, vi } from 'vitest'
import { boundedNavigation, navigationDepth, recordNavigation } from '../src/live-navigation.js'

afterEach(() => { vi.unstubAllGlobals() })
function fixture() {
  const history = {
    state: { routerSentinel: 'preserved', oculyrLiveDepth: 0 } as Record<string, unknown>,
    length: 50,
    replaceState(state: Record<string, unknown>) { this.state = state },
  }
  vi.stubGlobal('window', { history })
  recordNavigation('POP')
  return history
}
describe('Live meaningful history', () => {
  it('counts app entries rather than earlier documents or forward history', () => {
    const history = fixture()
    expect(boundedNavigation().replace).toBe(false)
    recordNavigation('PUSH'); recordNavigation('PUSH'); recordNavigation('PUSH'); recordNavigation('PUSH')
    expect(navigationDepth()).toBe(4)
    expect(boundedNavigation().replace).toBe(true)
    history.state = { ...history.state, oculyrLiveDepth: 2 }
    recordNavigation('POP')
    expect(navigationDepth()).toBe(2)
    expect(boundedNavigation().replace).toBe(false)
    expect(history.state.routerSentinel).toBe('preserved')
  })
  it('replaces transient steps without increasing depth and rejects invalid retained metadata', () => {
    const history = fixture()
    recordNavigation('PUSH'); recordNavigation('REPLACE')
    expect(navigationDepth()).toBe(1)
    expect(boundedNavigation(true).replace).toBe(true)
    for (const value of [-1, 5, 1.5, '4', null]) {
      history.state = { ...history.state, oculyrLiveDepth: value }
      recordNavigation('POP')
      expect(navigationDepth()).toBe(0)
    }
    history.state = { ...history.state, oculyrLiveDepth: 3, oculyrLiveHistoryScope: 'earlier-document' }
    recordNavigation('POP')
    expect(navigationDepth()).toBe(0)
  })
})
